"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useGamePage } from "@/hooks/useGamePage";
import { apiRequest } from '@/lib/api-client';
import { toast } from "sonner";
import type { JogoEuromilhoes, Grelha } from "./euromilhoes-types";
import { MAX_NUMEROS, TOTAL_NUMEROS } from "./euromilhoes-types";

export function useEuromilhoesGame(gamePage: ReturnType<typeof useGamePage<JogoEuromilhoes>>) {
  const {
    jogo, setJogo, loading, setLoading, jogoId,
    userRole, isNonRegularUser,
    participante, setParticipante,
    setPaymentModalOpen,
    setConfirmacaoModalOpen,
    setParticipacaoCriada, setParticipacaoConfirmada,
    refreshBalance,
    setPlayerDataConfirmOpen, playerDataModified,
  } = gamePage;
  const participationIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const [grelha, setGrelha] = useState<Grelha | null>(null);
  const [numerosSelecionados, setNumerosSelecionados] = useState<number[]>([]);
  const [submetendo, setSubmetendo] = useState(false);
  const [provaModalOpen, setProvaModalOpen] = useState(false);

  const maxNumeros =
    typeof jogo?.configuracao?.maxNumeros === "number" && (jogo.configuracao.maxNumeros as number) > 0
      ? Math.min(jogo.configuracao.maxNumeros as number, MAX_NUMEROS)
      : MAX_NUMEROS;

  const numerosOcupados = useMemo(() => {
    if (!grelha) return [];
    try {
      const ocupados = JSON.parse(grelha.numerosOcupados || "[]");
      return Array.isArray(ocupados) ? ocupados.map(Number) : [];
    } catch {
      return [];
    }
  }, [grelha?.numerosOcupados]);

  const fetchData = useCallback(async () => {
    if (!jogoId) return;
    try {
      const res = await fetch(`/api/jogos/${jogoId}`);
      if (res.ok) {
        const data = await res.json();
        const jogoData = data.data;
        if (jogoData) {
          setJogo(jogoData as JogoEuromilhoes);
          const grelhasRes = await fetch(`/api/euromilhoes/grelhas/publico?jogoId=${jogoData.id}`);
          const grelhasData = await grelhasRes.json();
          let openId: string | null = null;
          if (grelhasData.success && grelhasData.data) {
            const allGrelhas: Grelha[] = grelhasData.data;
            const open = allGrelhas.find((g) => g.estado === "aberta");
            openId = open?.id || null;
            setGrelha(open || allGrelhas[0] || null);
          }
          try {
            const ocupRes = await fetch(
              `/api/jogos/${jogoData.id}/numeros-ocupados${openId ? `?grelhaId=${openId}` : ""}`
            );
            if (ocupRes.ok) {
              const ocupData = await ocupRes.json();
              if (Array.isArray(ocupData.numerosOcupados)) {
                setGrelha((current) => current
                  ? { ...current, numerosOcupados: JSON.stringify(ocupData.numerosOcupados.map(Number)) }
                  : current);
              }
            }
          } catch {}
        }
      }
    } catch (error) {
      console.error("Erro ao carregar jogo:", error);
      toast.error("Erro ao carregar o jogo");
    } finally { setLoading(false); }
  }, [jogoId, setJogo, setLoading]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return fetchData();
      return undefined;
    });
    return () => { active = false; };
  }, [fetchData]);

  const toggleNumero = useCallback((num: number) => {
    if (numerosOcupados.includes(num)) { toast.warning("Número já adquirido."); return; }
    if (numerosSelecionados.includes(num)) {
      setNumerosSelecionados((prev) => prev.filter((n) => n !== num));
    } else if (numerosSelecionados.length < maxNumeros) {
      setNumerosSelecionados((prev) => [...prev, num].sort((a, b) => a - b));
    } else {
      toast.warning(`Máximo de ${maxNumeros} números.`);
    }
  }, [numerosSelecionados, numerosOcupados, maxNumeros]);

  const selectRandomNumbers = useCallback((count: number) => {
    const available = Array.from({ length: TOTAL_NUMEROS }, (_, i) => i + 1).filter(
      (n) => !numerosSelecionados.includes(n) && !numerosOcupados.includes(n)
    );
    if (available.length === 0) { toast.warning("Sem números disponíveis"); return; }
    const shuffled = available.sort(() => Math.random() - 0.5);
    const selected = shuffled.slice(0, Math.min(count, maxNumeros - numerosSelecionados.length));
    setNumerosSelecionados([...numerosSelecionados, ...selected]);
  }, [numerosSelecionados, numerosOcupados, maxNumeros]);

  const handleParticipar = () => {
    if (!participante.nome.trim()) { toast.error("Insira o seu nome."); return; }
    if (!participante.telefone.trim() && !participante.email.trim()) { toast.error("Insira telefone ou email."); return; }
    if (numerosSelecionados.length < 1) { toast.error("Selecione pelo menos 1 número."); return; }
    if (isNonRegularUser && !playerDataModified) {
      setPlayerDataConfirmOpen(true);
    } else {
      setPaymentModalOpen(true);
    }
  };

  const criarParticipacao = async (metodo: string, options?: { deferConfirmation?: boolean }) => {
    if (!jogo) return;
    setSubmetendo(true);
    const payload: Record<string, unknown> = {
      jogoId: jogo.id,
      dadosParticipacao: { numeros: numerosSelecionados },
      quantidade: numerosSelecionados.length,
      metodoPagamento: metodo,
      dadosCliente: { nome: participante.nome, telefone: participante.telefone || undefined, email: participante.email || undefined },
    };
    if (grelha) payload.grelhaId = grelha.id;

    try {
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
        setGrelha((current) => current
          ? { ...current, numerosOcupados: JSON.stringify([...new Set([...numerosOcupados, ...numerosSelecionados])]) }
          : current);
        const participacao = Array.isArray(data.participacao)
          ? data.participacao[0]
          : data.participacao || data.data || data;
        setParticipacaoCriada(participacao);
        refreshBalance();
        try {
          const grelhasRes = await fetch(`/api/euromilhoes/grelhas/publico?jogoId=${jogo.id}`);
          const grelhasData = await grelhasRes.json();
          if (grelhasData.success && grelhasData.data) {
            const open = grelhasData.data.find((g: Grelha) => g.estado === "aberta");
            if (open) setGrelha(open);
          }
        } catch {}

        if (!options?.deferConfirmation) {
          setConfirmacaoModalOpen(true);
          setPaymentModalOpen(false);
          setParticipacaoConfirmada(true);
          toast.success("Participação confirmada!");
        }
        if (options?.deferConfirmation && metodo === "stripe") {
          const participacoes = Array.isArray(data.participacao)
            ? data.participacao
            : [data.participacao || data.data || participacao];
          return {
            participacao,
            participacoes,
            paymentOperationId: data.paymentOperationId,
          };
        }
        return participacao;
      } else {
        const err = await response.json().catch(() => null);
        toast.error(err?.error || "Erro ao participar.");
      }
    } catch (error) {
      console.error("Erro ao participar:", error);
      toast.error("Erro ao processar participação.");
    } finally { setSubmetendo(false); }
  };

  const processarPagamento = async (metodo: "dinheiro" | "saldo" | "mbway" | "stripe" | "transferencia") => {
    if (!jogo) return;

    if (metodo === "mbway") {
      if (!participante.telefone) { toast.error("Telefone obrigatório para MB WAY."); return; }
      if (numerosSelecionados.length !== 1) {
        toast.error("Para pagar por MB WAY, selecione apenas um número de cada vez.");
        return;
      }

      const created = await criarParticipacao("mbway", { deferConfirmation: true });
      const participacao = Array.isArray(created) ? created[0] : created;
      if (!participacao?.id || typeof participacao.valorPago !== "number") {
        toast.error("Não foi possível preparar a participação para MB WAY.");
        return;
      }

      try {
        const response = await apiRequest("/api/pagamentos/mbway", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": globalThis.crypto.randomUUID() },
          body: JSON.stringify({
            participacaoId: participacao.id,
            telefone: participante.telefone,
            valor: participacao.valorPago,
            descricao: `Euromilhões - ${jogo.nome}`,
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          toast.error(data.error || "Erro ao iniciar pagamento MB WAY.");
          return;
        }

        setParticipacaoCriada({ ...participacao, estadoPagamento: "processando" });
        setConfirmacaoModalOpen(true);
        setPaymentModalOpen(false);
        setParticipacaoConfirmada(true);
        if (data.data?.reconciliationRequired) {
          toast.warning("O pedido MB WAY ficou pendente para reconciliação. Não repita o pagamento.");
        } else {
          toast.success("Notificação MB WAY enviada. Confirme no seu telemóvel.");
        }
      } catch (error) {
        console.error("Erro ao iniciar MB WAY:", error);
        toast.error("Erro ao iniciar pagamento MB WAY.");
      }
      return;
    }

    if (metodo === "stripe") {
      if (numerosSelecionados.length === 0) {
        toast.error("Seleccione pelo menos um número.");
        return;
      }
      try {
        const reservation = await criarParticipacao("stripe", { deferConfirmation: true }) as {
          paymentOperationId?: string;
          participacoes?: Array<{ id: string }>;
        } | null;
        if (!reservation?.paymentOperationId || !reservation.participacoes?.length) {
          toast.error("Não foi possível reservar a grelha para pagamento Stripe.");
          return;
        }
        const response = await apiRequest("/api/pagamentos/stripe", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": globalThis.crypto.randomUUID() },
          body: JSON.stringify({
            valor: (jogo.preco || 0) * reservation.participacoes.length,
            descricao: `Euromilhões - ${jogo.nome}`,
            metadata: { jogoId: jogo.id, paymentOperationId: reservation.paymentOperationId },
          }),
        });
        const data = await response.json();
        if (!response.ok || !data.data?.url) {
          toast.error(data.error || "Não foi possível iniciar o pagamento Stripe.");
          return;
        }
        window.location.href = data.data.url;
      } catch (error) {
        console.error("Erro no checkout Stripe do Euromilhões:", error);
        toast.error("Erro ao iniciar pagamento Stripe.");
      }
      return;
    }

    await criarParticipacao(metodo);
  };

  const handlePlayAgain = () => {
    participationIdempotencyRef.current = null;
    setParticipacaoConfirmada(false);
    setNumerosSelecionados([]);
    fetchData();
  };

  const totalPago = (jogo?.preco || 0) * numerosSelecionados.length;

  return {
    grelha,
    numerosSelecionados, setNumerosSelecionados,
    numerosOcupados,
    submetendo,
    provaModalOpen, setProvaModalOpen,
    toggleNumero, selectRandomNumbers,
    handleParticipar, processarPagamento,
    handlePlayAgain,
    totalPago,
  };
}
