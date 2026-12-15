"use client";

import { useState, useMemo, useCallback, useRef } from "react";
import { toast } from "sonner";
import { useAuth } from "./use-auth";
import { apiRequest } from "@/lib/api-client";
import { useWallet } from "@/components/providers/wallet-provider";
import { focusParticipacaoField, showParticipacaoError } from "@/lib/api-error-display";

interface ParticipanteForm {
  nome: string;
  telefone: string;
  email: string;
  notificacao: "whatsapp" | "email" | "nenhum";
}

interface UseGameParticipationOptions {
  jogoId: string | undefined;
  buildDadosParticipacao: () => Record<string, unknown>;
  calcularCustoTotal: () => number;
  buildExtraPayload?: () => Record<string, unknown>;
  onSuccess?: (data: any) => void;
  gameNome?: string;
}

export function useGameParticipation({
  jogoId,
  buildDadosParticipacao,
  calcularCustoTotal,
  buildExtraPayload,
  onSuccess,
  gameNome,
}: UseGameParticipationOptions) {
  const { user } = useAuth();
  const participationIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const mbwayPaymentIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const stripePaymentIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const { saldo, refreshBalance } = useWallet();
  const [participanteState, setParticipante] = useState<ParticipanteForm>({
    nome: "",
    telefone: "",
    email: "",
    notificacao: "whatsapp",
  });
  const participante = useMemo(() => ({
    ...participanteState,
    nome: participanteState.nome || user?.nome || "",
    telefone: participanteState.telefone || user?.telefone || "",
    email: participanteState.email || user?.email || "",
  }), [participanteState, user?.nome, user?.telefone, user?.email]);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [confirmacaoModalOpen, setConfirmacaoModalOpen] = useState(false);
  const [participacaoCriada, setParticipacaoCriada] = useState<any>(null);
  const [participacaoConfirmada, setParticipacaoConfirmada] = useState(false);
  const [processingPayment, setProcessingPayment] = useState(false);

  const isAdmin = user?.role === "super_admin" || user?.role === "aldeia_admin";
  const canUseDinheiro = ["vendedor", "aldeia_admin", "super_admin"].includes(user?.role || "");

  const sendNotification = useCallback(
    (jogoNome: string, participation = participacaoCriada) => {
      if (participante.notificacao === "whatsapp" && participante.telefone) {
        const telLimpo = participante.telefone.replace(/\D/g, "");
        const hash = participation?.hashParticipacao || participation?.hashRaspe;
        const msg = encodeURIComponent(
          `Olá! Participou no sorteio "${jogoNome}".` +
            (hash ? `\nHash: ${hash}` : "") +
            `\nBotta de sorte! 🍀`
        );
        window.open(`https://wa.me/351${telLimpo}?text=${msg}`, "_blank");
      } else if (participante.notificacao === "email" && participante.email) {
        const subject = encodeURIComponent(`Participação - ${jogoNome}`);
        const body = encodeURIComponent(
          `Participou no sorteio "${jogoNome}".` +
            `\nBotta de sorte! 🍀`
        );
        window.open(`mailto:${participante.email}?subject=${subject}&body=${body}`, "_blank");
      }
    },
    [participante, participacaoCriada]
  );

  const criarParticipacao = useCallback(
    async (metodo: string, options?: { deferConfirmation?: boolean }) => {
      if (!jogoId) return;

      setProcessingPayment(true);
      try {
        const payload: Record<string, unknown> = {
          jogoId,
          dadosParticipacao: buildDadosParticipacao(),
          quantidade: 1,
          metodoPagamento: metodo,
          dadosCliente: {
            nome: participante.nome,
            telefone: participante.telefone || undefined,
            email: participante.email || undefined,
          },
        };

        if (buildExtraPayload) {
          Object.assign(payload, buildExtraPayload());
        }

        const fingerprint = JSON.stringify(payload);
        if (participationIdempotencyRef.current?.fingerprint !== fingerprint) {
          participationIdempotencyRef.current = {
            fingerprint,
            key: globalThis.crypto.randomUUID(),
          };
        }
        const response = await apiRequest("/api/participacoes", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": participationIdempotencyRef.current!.key,
          },
          body: JSON.stringify(payload),
        });

        if (response.ok) {
          const data = await response.json();
          if (!options?.deferConfirmation) participationIdempotencyRef.current = null;
          const responseData = data.data || data;
          const created = responseData.participacao || responseData;
          setParticipacaoCriada(created);
          refreshBalance();

          if (!options?.deferConfirmation) {
            setConfirmacaoModalOpen(true);
            setPaymentModalOpen(false);
            sendNotification(gameNome || "Jogo", created);
            if (onSuccess) onSuccess(data);
          }
          if (options?.deferConfirmation && metodo === "stripe") {
            const participacoes = Array.isArray(responseData.participacao)
              ? responseData.participacao
              : [responseData.participacao || created];
            return {
              participacao: participacoes[0],
              participacoes,
              paymentOperationId: responseData.paymentOperationId,
            };
          }
          return created;
        } else {
          const errorData = await response.json().catch(() => null);
          showParticipacaoError(errorData, {
            role: user?.role,
            jogoId,
            fallback: "Erro ao participar",
          });
          return null;
        }
      } catch (error) {
        console.error("Erro ao participar:", error);
        toast.error("Erro ao participar");
      } finally {
        setProcessingPayment(false);
      }
    },
    [jogoId, buildDadosParticipacao, buildExtraPayload, participante, refreshBalance, onSuccess, gameNome, sendNotification, user?.role]
  );

  const processarPagamento = useCallback(
    async (metodo: "dinheiro" | "saldo" | "mbway" | "stripe" | "transferencia") => {
      if (!jogoId) return;

      if (metodo === "dinheiro" && !canUseDinheiro) {
        toast.error("Apenas vendedores e administradores podem pagar em dinheiro");
        return;
      }

      if (metodo === "saldo" && saldo < calcularCustoTotal()) {
        toast.error("Saldo insuficiente");
        return;
      }

      if (metodo === "mbway" && !participante.telefone) {
        toast.error("Telefone obrigatório para MBWay");
        focusParticipacaoField("telefone");
        return;
      }

      try {
        setProcessingPayment(true);

        if (metodo === "mbway") {
          // Criar primeiro a participação pendente para que a cobrança externa
          // fique associada a um registo interno antes do callback do fornecedor.
          const created = await criarParticipacao("mbway", { deferConfirmation: true });
          const participacao = Array.isArray(created) ? created[0] : created?.participacao || created;
          if (!participacao?.id) {
            throw new Error("Não foi possível criar a participação pendente para MB WAY");
          }

          const mbwayFingerprint = `${participacao.id}:${participante.telefone}:${calcularCustoTotal()}`;
          if (mbwayPaymentIdempotencyRef.current?.fingerprint !== mbwayFingerprint) {
            mbwayPaymentIdempotencyRef.current = {
              fingerprint: mbwayFingerprint,
              key: globalThis.crypto.randomUUID(),
            };
          }
          const mbRes = await fetch("/api/pagamentos/mbway", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": mbwayPaymentIdempotencyRef.current!.key,
            },
            body: JSON.stringify({
              participacaoId: participacao.id,
              telefone: participante.telefone,
              valor: calcularCustoTotal(),
              descricao: `Participação - ${gameNome || "Jogo"}`,
            }),
          });
          const mbData = await mbRes.json();
          if (!mbRes.ok) {
            if ([400, 409, 503].includes(mbRes.status)) {
              participationIdempotencyRef.current = null;
              mbwayPaymentIdempotencyRef.current = null;
            }
            throw new Error(mbData.error || "Erro ao iniciar pagamento MBWay");
          }

          participationIdempotencyRef.current = null;
          mbwayPaymentIdempotencyRef.current = null;
          const pendingParticipation = { ...(participacao as Record<string, unknown>), estadoPagamento: "processando" };
          if (mbData.data?.reconciliationRequired) {
            toast.warning("O pedido MB WAY ficou pendente para reconciliação. Não repita o pagamento.");
          } else {
            toast.success("Notificação MB WAY enviada! Aceite no seu telemóvel.");
          }
          setParticipacaoCriada(pendingParticipation);
          setConfirmacaoModalOpen(true);
          setPaymentModalOpen(false);
          if (onSuccess) onSuccess({ participacao: pendingParticipation, pagamento: mbData });
        } else if (metodo === "stripe") {
          const reservation = await criarParticipacao("stripe", { deferConfirmation: true }) as {
            paymentOperationId?: string;
            participacao?: { id?: string };
            participacoes?: Array<{ id: string }>;
          } | null;
          if (!reservation?.paymentOperationId || !reservation.participacoes?.length) {
            throw new Error("Não foi possível reservar as participações para Stripe");
          }
          const stripeFingerprint = reservation.paymentOperationId;
          if (stripePaymentIdempotencyRef.current?.fingerprint !== stripeFingerprint) {
            stripePaymentIdempotencyRef.current = {
              fingerprint: stripeFingerprint,
              key: globalThis.crypto.randomUUID(),
            };
          }
          const stRes = await fetch("/api/pagamentos/stripe", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": stripePaymentIdempotencyRef.current!.key,
            },
            body: JSON.stringify({
              valor: calcularCustoTotal(),
              descricao: `Participação - ${gameNome || "Jogo"}`,
              metadata: {
                jogoId: jogoId || "",
                paymentOperationId: reservation.paymentOperationId,
              },
            }),
          });
          const stData = await stRes.json();
          if (!stRes.ok) throw new Error(stData.error || "Erro ao criar sessão de pagamento");
          if (stData.data?.url) {
            participationIdempotencyRef.current = null;
            stripePaymentIdempotencyRef.current = null;
            window.location.href = stData.data.url;
            return;
          }
          throw new Error("O Stripe não devolveu um endereço de checkout válido.");
        } else {
          await criarParticipacao(metodo);
        }
      } catch (error) {
        console.error("Erro no pagamento:", error);
        toast.error(error instanceof Error ? error.message : "Erro ao processar pagamento");
      } finally {
        setProcessingPayment(false);
      }
    },
    [jogoId, canUseDinheiro, saldo, calcularCustoTotal, participante, criarParticipacao, gameNome, sendNotification, onSuccess]
  );

  const handleParticipar = useCallback(
    (validations?: { hasSelection?: boolean; minSelection?: number; customError?: string }) => {
      if (!participante.nome.trim()) {
        toast.error("Nome é obrigatório");
        focusParticipacaoField("nome");
        return;
      }
      if (validations?.hasSelection === false) {
        toast.error(validations.customError || "Selecione pelo menos uma opção");
        return;
      }
      if (validations?.minSelection && validations.minSelection > 0) {
        // Caller should handle min selection check externally
      }
      setPaymentModalOpen(true);
    },
    [participante.nome]
  );

  return {
    saldo,
    participante,
    setParticipante,
    paymentModalOpen,
    setPaymentModalOpen,
    confirmacaoModalOpen,
    setConfirmacaoModalOpen,
    participacaoCriada,
    setParticipacaoCriada,
    participacaoConfirmada,
    setParticipacaoConfirmada,
    processingPayment,
    user,
    isAdmin,
    canUseDinheiro,
    refreshBalance,
    fetchSaldo: refreshBalance,
    processarPagamento,
    criarParticipacao,
    handleParticipar,
    sendNotification,
  };
}
