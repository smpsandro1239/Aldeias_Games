"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useGamePage } from "@/hooks/useGamePage";
import { apiRequest } from '@/lib/api-client';
import { toast } from "sonner";
import type { JogoRifa, RifaConfig } from "./rifa-types";
import { DEFAULT_CONFIG } from "./rifa-types";
import { RIFA_MAX_NUMEROS_POR_PARTICIPACAO, RIFA_RANDOM_OPTIONS } from "@/lib/game-constants";

interface NumeroInfoData {
  numero: number;
  jogoNome: string;
  participacoes: Array<{
    id: string;
    nomeCliente: string;
    telefoneCliente: string | null;
    vendedor: string | null;
    data: string;
    valorPago: number;
    metodoPagamento: string;
    estadoPagamento: string;
    ganhador: boolean;
    premioEntregue: boolean;
    hash: string | null;
  }>;
  totalParticipacoes: number;
}

export function useRifaGame(gamePage: ReturnType<typeof useGamePage<JogoRifa>>) {
  const {
    jogo, setJogo, loading, setLoading, jogoId,
    userRole, isAdmin, isNonRegularUser,
    participante, setParticipante, userOriginalData,
    setPaymentModalOpen, setParticipacaoCriada, setParticipacaoConfirmada,
    refreshBalance,
    processarPagamento: baseProcessarPagamento,
    setPlayerDataConfirmOpen, playerDataModified,
  } = gamePage;
  const participationIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const [config, setConfig] = useState<RifaConfig>(DEFAULT_CONFIG);
  const [numerosSelecionados, setNumerosSelecionados] = useState<number[]>([]);
  const [blocoSelecionado, setBlocoSelecionado] = useState(1);
  const [numeroSorte, setNumeroSorte] = useState<string>("");
  const [numerosOcupados, setNumerosOcupados] = useState<number[]>([]);
  const [numerosJogados, setNumerosJogados] = useState<number[]>([]);
  const [provaModalOpen, setProvaModalOpen] = useState(false);
  const [numeroInfoOpen, setNumeroInfoOpen] = useState(false);
  const [numeroInfoData, setNumeroInfoData] = useState<NumeroInfoData | null>(null);
  const [numeroInfoLoading, setNumeroInfoLoading] = useState(false);

  const randomOptions = [...RIFA_RANDOM_OPTIONS];

  const fetchNumerosOcupados = useCallback(async () => {
    if (!jogo?.id) return;
    try {
      const userStr = localStorage.getItem("user");
      const userId = userStr ? JSON.parse(userStr).id : null;
      const headers: Record<string, string> = {};
      if (userId) headers["x-user-id"] = userId;

      const response = await fetch(`/api/jogos/${jogo.id}/numeros-ocupados`, { headers });
      if (!response.ok) return;

      const data = await response.json();
      if (data.numerosOcupados) {
        setNumerosOcupados([...new Set((data.numerosOcupados as number[]).map((n: number) => Number(n)))]);
        setNumerosJogados(
          data.numerosDoUtilizador
            ? [...new Set((data.numerosDoUtilizador as number[]).map((n: number) => Number(n)))]
            : []
        );
      }
    } catch (error) {
      console.error("Erro ao buscar números ocupados:", error);
    }
  }, [jogo]);

  const fetchJogo = useCallback(async () => {
    if (!jogoId) return;
    try {
      const res = await fetch(`/api/jogos/${jogoId}`);
      if (res.ok) {
        const data = await res.json();
        const jogoData = data.data;
        if (jogoData) {
          setJogo(jogoData as JogoRifa);

          let configData: Record<string, unknown> = {};
          if (jogoData.configuracao) {
            configData =
              typeof jogoData.configuracao === "string"
                ? JSON.parse(jogoData.configuracao)
                : jogoData.configuracao;
          }
          const blocos = (configData.numeroBlocos as number) || 1;
          const nInicial = (configData.numeroInicial as number) || 1;
          const nFinal = (configData.numeroFinal as number) || 1000;
          setConfig({
            numeroInicial: nInicial,
            numeroFinal: nFinal,
            dataSorteio: configData.dataSorteio as string | undefined,
            horaSorteio: configData.horaSorteio as string | undefined,
            localSorteio: configData.localSorteio as string | undefined,
            numeroBlocos: blocos,
            permitirStripe: (configData.permitirStripe as boolean) || false,
            valorPremios: (configData.valorPremios as number) || null,
          });

        }
      }
    } catch (error) {
      console.error("Erro ao carregar jogo:", error);
      toast.error("Erro ao carregar o jogo");
    } finally {
      setLoading(false);
    }
  }, [jogoId, setJogo, setLoading]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return fetchJogo();
      return undefined;
    });
    return () => { active = false; };
  }, [fetchJogo]);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active && jogo?.id) return fetchNumerosOcupados();
      return undefined;
    });
    return () => { active = false; };
  }, [jogo, fetchNumerosOcupados]);

  const numerosDisponiveis = useMemo(() => {
    if (!jogo || !config.numeroInicial || !config.numeroFinal || !config.numeroBlocos) return [];
    const numsPerBlock = Math.ceil((config.numeroFinal - config.numeroInicial + 1) / config.numeroBlocos);
    const nums: number[] = [];
    const start = config.numeroInicial + (blocoSelecionado - 1) * numsPerBlock;
    const end = Math.min(start + numsPerBlock - 1, config.numeroFinal);
    for (let i = start; i <= end; i++) nums.push(i);
    return nums;
  }, [blocoSelecionado, jogo, config]);

  const fetchNumeroInfo = useCallback(
    async (num: number) => {
      if (!jogo?.id) return;
      setNumeroInfoLoading(true);
      setNumeroInfoData(null);
      setNumeroInfoOpen(true);
      try {
        const res = await fetch(`/api/jogos/${jogo.id}/numeros/${num}`);
        if (res.ok) {
          const data = await res.json();
          setNumeroInfoData(data as NumeroInfoData);
        } else {
          const err = await res.json().catch(() => null);
          setNumeroInfoData(null);
          setNumeroInfoOpen(false);
          toast.error(err?.error || "Erro ao carregar informação do número");
        }
      } catch (error) {
        console.error("Erro ao carregar informação do número:", error);
        setNumeroInfoData(null);
        setNumeroInfoOpen(false);
        toast.error("Erro ao carregar informação do número");
      } finally {
        setNumeroInfoLoading(false);
      }
    },
    [jogo]
  );

  const toggleNumero = (num: number) => {
    if (numerosSelecionados.includes(num)) {
      setNumerosSelecionados(numerosSelecionados.filter((n) => n !== num));
    } else if (numerosOcupados.includes(num)) {
      if (!jogo?.id) return;
      try {
        const userStr = localStorage.getItem("user");
        const userId = userStr ? JSON.parse(userStr).id : null;
        if (userId) {
          fetchNumeroInfo(num);
        } else {
          toast.info("Inicie sessão para ver quem jogou este número.");
        }
      } catch {
        toast.info("Inicie sessão para ver quem jogou este número.");
      }
    } else if (numerosSelecionados.length < RIFA_MAX_NUMEROS_POR_PARTICIPACAO) {
      setNumerosSelecionados([...numerosSelecionados, num]);
    } else {
      toast.warning(`Máximo de ${RIFA_MAX_NUMEROS_POR_PARTICIPACAO} números por participação`);
    }
  };

  const selectRandomNumbers = (count: number) => {
    const available = numerosDisponiveis.filter(
      (n) => !numerosSelecionados.includes(n) && !numerosOcupados.includes(n)
    );
    if (available.length === 0) { toast.warning("Não há números disponíveis"); return; }
    const shuffled = available.sort(() => Math.random() - 0.5);
    const selected = shuffled.slice(0, Math.min(count, RIFA_MAX_NUMEROS_POR_PARTICIPACAO - numerosSelecionados.length));
    if (selected.length < count) toast.warning(`Apenas ${selected.length} disponível(is)`);
    setNumerosSelecionados([...numerosSelecionados, ...selected]);
  };

  const handleParticipar = () => {
    if (!participante.nome.trim()) { toast.error("Insira o seu nome!"); return; }
    if (numerosSelecionados.length === 0) { toast.error("Selecione pelo menos um número!"); return; }
    if (isNonRegularUser && !playerDataModified) {
      setPlayerDataConfirmOpen(true);
    } else {
      setPaymentModalOpen(true);
    }
  };

  const criarParticipacao = async (metodo: "dinheiro" | "saldo" | "mbway" | "stripe", options?: { deferConfirmation?: boolean }) => {
    if (!jogo) return;
    const payload: Record<string, unknown> = {
      jogoId: jogo.id,
      dadosParticipacao: { numeros: numerosSelecionados },
      quantidade: numerosSelecionados.length,
      metodoPagamento: metodo,
    };
    if (participante.nome && (participante.telefone || participante.email)) {
      payload.dadosCliente = {
        nome: participante.nome,
        telefone: participante.telefone || undefined,
        email: participante.email || undefined,
      };
    }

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
        const p = data.participacao || data.data;
        const primeira = Array.isArray(p) ? p[0] : p;
        const dadosPart = (() => {
          try {
            return typeof primeira?.dadosParticipacao === "string"
              ? JSON.parse(primeira.dadosParticipacao)
              : (primeira?.dadosParticipacao || {});
          } catch {
            return {};
          }
        })();
        const novos = numerosSelecionados.filter((n) => !numerosOcupados.includes(n));
        if (novos.length > 0) {
          setNumerosOcupados((prev) => [...new Set([...prev, ...novos])]);
          setNumerosJogados((prev) => [...new Set([...prev, ...novos])]);
        }
        setNumeroSorte(dadosPart?.numero?.toString().padStart(5, "0") || numerosSelecionados[0].toString().padStart(5, "0"));
        setParticipacaoCriada(primeira);
        await fetchNumerosOcupados();
        await fetchJogo();

        if (!options?.deferConfirmation) {
          setPaymentModalOpen(false);
          setParticipacaoConfirmada(true);
          const hash = primeira?.hashParticipacao || primeira?.hashRaspe || data.data?.hashParticipacao || data.data?.hashRaspe;
          if (participante.notificacao === "whatsapp" && participante.telefone) {
            const tel = participante.telefone.replace(/\D/g, "");
            const msg = encodeURIComponent(
              `🎉 Participação Confirmada!\n\nRifa: ${jogo.nome}\nNúmeros: ${numerosSelecionados.join(", ")}\n\nCódigo: ${hash ? hash.substring(0, 16) + "..." : "Consulte o seu perfil"}\n\nObrigado por apoiar!`
            );
            window.open(`https://wa.me/351${tel}?text=${msg}`, "_blank");
          } else if (participante.notificacao === "email" && participante.email) {
            const subject = encodeURIComponent(`Confirmação - ${jogo.nome}`);
            const body = encodeURIComponent(`Números: ${numerosSelecionados.join(", ")}\nCódigo: ${hash || "Consulte o seu perfil"}`);
            window.open(`mailto:${participante.email}?subject=${subject}&body=${body}`);
          }
          toast.success("Participação confirmada!");
        }
        refreshBalance();
        if (options?.deferConfirmation && metodo === "stripe") {
          return {
            participacao: primeira,
            participacoes: Array.isArray(p) ? p : [p],
            paymentOperationId: data.paymentOperationId,
          };
        }
        return primeira;
      } else {
        const err = await response.json().catch(() => null);
        toast.error(err?.error || "Erro ao participar");
      }
    } catch (error) {
      console.error("Erro ao participar:", error);
      toast.error("Erro ao participar");
    }
  };

  const processarPagamento = async (metodo: "dinheiro" | "saldo" | "mbway" | "stripe" | "transferencia") => {
    if (!jogo) return;
    if (metodo === "mbway" && numerosSelecionados.length !== 1) {
      toast.error("Para pagar por MB WAY, selecione apenas um número de cada vez.");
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
          toast.error("Não foi possível reservar os números para pagamento Stripe.");
          return;
        }
        const response = await apiRequest("/api/pagamentos/stripe", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": globalThis.crypto.randomUUID() },
          body: JSON.stringify({
            valor: jogo.preco * reservation.participacoes.length,
            descricao: `Rifa - ${jogo.nome}`,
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
        console.error("Erro no checkout Stripe da Rifa:", error);
        toast.error("Erro ao iniciar pagamento Stripe.");
      }
      return;
    }
    await baseProcessarPagamento(metodo, criarParticipacao);
  };

  const handlePlayAgain = () => {
    participationIdempotencyRef.current = null;
    setParticipacaoConfirmada(false);
    setNumerosSelecionados([]);
    fetchNumerosOcupados();
  };

  const precoNumero = jogo?.preco || 5;

  return {
    config,
    numerosSelecionados, setNumerosSelecionados,
    numerosDisponiveis,
    blocoSelecionado, setBlocoSelecionado,
    numerosOcupados, numerosJogados,
    provaModalOpen, setProvaModalOpen,
    numeroInfoOpen, setNumeroInfoOpen,
    numeroInfoData, numeroInfoLoading,
    fetchNumerosOcupados, fetchNumeroInfo,
    toggleNumero, selectRandomNumbers,
    handleParticipar, processarPagamento,
    precoNumero, randomOptions, handlePlayAgain,
  };
}
