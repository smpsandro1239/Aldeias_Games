"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import { apiRequest } from '@/lib/api-client';
import { focusParticipacaoField, showParticipacaoError } from "@/lib/api-error-display";
import type { Jogo, Aposta, Dimensoes, JogadorForm, ApostaConfirmada } from "./poio-types";
import { calcularRentabilidade, getRentabilidadeStatus } from "./poio-types";
import { normalizePoioConfig, squareIdToCoord, coordToSquareId, Coordenada } from "@/lib/poio-utils";
import { POIO_RANDOM_OPTIONS } from "@/lib/game-constants";
import { getPrecoEfetivo } from "@/lib/game-pricing";

function parseCoordenadas(participacao: any): Coordenada[] {
  try {
    const dados = typeof participacao.dadosParticipacao === 'string'
      ? JSON.parse(participacao.dadosParticipacao)
      : participacao.dadosParticipacao;
    const coords = Array.isArray(dados?.coordenadas) ? dados.coordenadas : [];
    return coords
      .map((c: any) => (typeof c?.letra === 'string' && typeof c?.numero === 'number'
        ? { letra: c.letra, numero: c.numero }
        : typeof c?.x === 'number' && typeof c?.y === 'number'
        ? { letra: String.fromCharCode(64 + c.x), numero: c.y }
        : null))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readPoioStoredUser() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function usePoioGame(
  jogo: Jogo | null,
  jogoId: string | null,
  userRole: string | null,
  isAdmin: boolean,
  isNonRegularUser: boolean,
  userOriginalData: { nome: string; telefone: string; email: string },
  playerDataConfirmOpen: boolean,
  setPlayerDataConfirmOpen: (open: boolean) => void,
  playerDataModified: boolean,
  setPlayerDataModified: (modified: boolean) => void,
  refreshBalance: () => void,
  setJogo: (data: Jogo) => void,
) {
  const participationIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const [loading, setLoading] = useState(Boolean(jogoId));
  const [selectedSquares, setSelectedSquares] = useState<number[]>([]);
  const [apostas, setApostas] = useState<Aposta[]>([]);
  const [betModalOpen, setBetModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [participacaoCriada, setParticipacaoCriada] = useState<any>(null);
  const [pagamentoPendente, setPagamentoPendente] = useState<any>(null);
  const [jogadorForm, setJogadorForm] = useState<JogadorForm>(() => {
    const stored = readPoioStoredUser();
    return {
      nome: stored?.nome || "",
      telefone: stored?.telefone || "",
      email: stored?.email || "",
      notificacao: "whatsapp",
    };
  });
  const [vendedorId] = useState<string | null>(() => readPoioStoredUser()?.id || null);
  const [userAldeiaId] = useState<string | null>(() => readPoioStoredUser()?.aldeiaId || null);
  const [userNome] = useState<string | null>(() => readPoioStoredUser()?.nome || null);
  const [apostaConfirmada, setApostaConfirmada] = useState<ApostaConfirmada | null>(null);
  const [numerosOcupados, setNumerosOcupados] = useState<number[]>([]);

  const isVendedor = userRole === "vendedor";

  const apostasParaLista = isVendedor
    ? apostas.filter(a => a.vendedorId === vendedorId)
    : isAdmin
    ? apostas
    : userNome
    ? apostas.filter(a => a.jogadorNome === userNome)
    : [];

  const randomOptions = [...POIO_RANDOM_OPTIONS];
  const custoPorQuadrado = jogo ? getPrecoEfetivo(jogo) : 0;
  const valorMercado = jogo?.valorMercadoVaca || jogo?.valorPremioVaca || jogo?.custoPremioDinheiro || 1000;
  const valorCompra = jogo?.valorCompraVaca || 800;

  const dimensoes: Dimensoes = jogo?.dimensoesCampo
    ? JSON.parse(jogo.dimensoesCampo)
    : { x: 10, y: 10, total: 100 };

  const totalCells = dimensoes.x * dimensoes.y;

  const cells = Array.from({ length: totalCells }, (_, i) => {
    const row = Math.floor(i / dimensoes.x);
    const col = i % dimensoes.x;
    return {
      id: i + 1, x: col + 1, y: row + 1,
      label: `${col + 1}-${row + 1}`,
      display: `X${col + 1}Y${row + 1}`
    };
  });

  const cfgPoio = jogo
    ? normalizePoioConfig(jogo.configuracao, jogo.dimensoesCampo)
    : null;

  const rentabilidade = calcularRentabilidade(custoPorQuadrado, valorMercado, valorCompra, totalCells);
  const statusRentabilidade = getRentabilidadeStatus(rentabilidade);

  const fetchJogo = useCallback(async () => {
    if (!jogoId) return;
    try {
      const res = await fetch(`/api/jogos/${jogoId}`);
      if (res.ok) {
        const data = await res.json();
        if (data.data) setJogo(data.data);
      }
    } catch (error) {
      console.error("Erro ao carregar jogo:", error);
    } finally { setLoading(false); }
  }, [jogoId, setJogo]);

  const fetchOcupados = useCallback(async () => {
    if (!jogoId) return;
    try {
      const res = await fetch(`/api/jogos/${jogoId}/numeros-ocupados`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.numerosOcupados)) setNumerosOcupados(data.numerosOcupados);
      }
    } catch (error) {
      console.error("Erro ao carregar números ocupados:", error);
    }
  }, [jogoId]);

  const fetchParticipacoes = useCallback(async () => {
    if (!jogoId) return;
    try {
      const res = await fetch(`/api/participacoes?jogoId=${jogoId}&limit=200`);
      if (res.ok) {
        const data = await res.json();
        const lista = data.data || data.participacoes || [];
        const cfg = jogo
          ? normalizePoioConfig(jogo.configuracao, jogo.dimensoesCampo)
          : null;
        const convertidas: Aposta[] = lista.map((p: any) => {
          const ids = cfg
            ? parseCoordenadas(p).map(c => coordToSquareId(c, cfg)).filter((id): id is number => id !== null)
            : [];
          return {
            id: p.id,
            jogoId: p.jogoId,
            numeros: ids,
            jogadorNome: p.nomeCliente || p.user?.nome || null,
            jogadorTelefone: p.telefoneCliente || null,
            jogadorEmail: p.emailCliente || null,
            vendedorId: p.vendedorId || null,
            createdAt: p.createdAt,
            pago: p.estadoPagamento === 'concluido',
          };
        });
        setApostas(convertidas);
      }
    } catch (error) {
      console.error("Erro ao carregar participações:", error);
    }
  }, [jogoId, jogo]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      await Promise.all([fetchOcupados(), fetchParticipacoes()]);
    });
    return () => { active = false; };
  }, [fetchOcupados, fetchParticipacoes]);

  const handleSquareClick = (id: number) => {
    if (numerosOcupados.includes(id)) {
      toast.error("Este quadrado já foi escolhido por outro jogador!");
      return;
    }
    setSelectedSquares(prev => {
      if (prev.includes(id)) return prev.filter(s => s !== id);
      return [...prev, id];
    });
  };

  const handleRandomPlay = (count: number) => {
    const available = cells.filter(c => !selectedSquares.includes(c.id) && !numerosOcupados.includes(c.id));
    if (available.length < count) {
      toast.error(`Apenas ${available.length} quadrado${available.length !== 1 ? 's' : ''} disponível${available.length !== 1 ? 's' : ''}!`);
      return;
    }
    const shuffled = available.sort(() => Math.random() - 0.5);
    const selected = shuffled.slice(0, count).map(c => c.id);
    setSelectedSquares(prev => [...prev, ...selected]);
    toast.success(`${count} quadrado${count > 1 ? 's' : ''} selecionado${count > 1 ? 's' : ''}!`);
  };

  const handleClearSelection = () => setSelectedSquares([]);

  const handleBet = () => {
    if (selectedSquares.length === 0) {
      toast.error("Selecione pelo menos um quadrado!");
      return;
    }
    const numerosIndisponiveis = selectedSquares.filter(n => numerosOcupados.includes(n));
    if (numerosIndisponiveis.length > 0) {
      toast.error("Alguns quadrados selecionados já foram escolhidos por outro jogador!");
      return;
    }
    if (isNonRegularUser && !playerDataModified) {
      setPlayerDataConfirmOpen(true);
    } else {
      setBetModalOpen(true);
    }
  };

  const handlePlayerConfirmOwnData = () => {
    setPlayerDataConfirmOpen(false);
    setPlayerDataModified(false);
    setBetModalOpen(true);
  };

  const handlePlayerConfirmNewData = (data: { nome: string; telefone: string; email: string }) => {
    setJogadorForm(prev => ({ ...prev, nome: data.nome, telefone: data.telefone, email: data.email }));
    setPlayerDataModified(true);
    setPlayerDataConfirmOpen(false);
    setBetModalOpen(true);
  };

  const handleSubmitBet = () => {
    if (!jogadorForm.nome.trim()) {
      toast.error("Por favor, insira o nome do jogador!");
      focusParticipacaoField("nome");
      return;
    }
    if (!vendedorId && !jogadorForm.telefone.trim() && !jogadorForm.email.trim()) {
      toast.error("Por favor, insira um telemóvel ou email do jogador!");
      focusParticipacaoField("telefone");
      return;
    }
    if (!jogo) {
      toast.error("Erro: Jogo não encontrado!");
      return;
    }
    const custoTotal = selectedSquares.length * custoPorQuadrado;
    setPagamentoPendente({
      jogoId: jogo.id,
      numeros: selectedSquares,
      jogador: { nome: jogadorForm.nome, telefone: jogadorForm.telefone || undefined, email: jogadorForm.email || undefined },
      vendedorId: vendedorId || undefined,
      custoTotal,
    });
    setBetModalOpen(false);
    setPaymentModalOpen(true);
  };

  const processarPagamento = async (metodo: "dinheiro" | "mbway" | "stripe" | "saldo" | "transferencia") => {
    if (!jogo || !pagamentoPendente) return;
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const canUseDinheiro = ['vendedor', 'aldeia_admin', 'super_admin'].includes(user.role);
    if (metodo === "dinheiro" && !canUseDinheiro) {
      toast.error("Apenas vendedores e administradores podem pagar em dinheiro");
      return;
    }
    if (metodo === "mbway") {
      if (!jogadorForm.telefone) { toast.error("Telefone obrigatório para MB WAY"); return; }
      if (pagamentoPendente.numeros.length !== 1) {
        toast.error("Para pagar por MB WAY, selecione apenas um quadrado de cada vez.");
        return;
      }
    }
    if (metodo === "stripe") {
      try {
        const reservation = await criarParticipacao("stripe", { deferConfirmation: true }) as {
          paymentOperationId?: string;
          participacoes?: Array<{ id: string; valorPago: number }>;
        } | null;
        if (!reservation?.paymentOperationId || !reservation.participacoes?.length) {
          toast.error("Não foi possível reservar as coordenadas para pagamento Stripe.");
          return;
        }
        const amount = reservation.participacoes.reduce((sum, p) => sum + p.valorPago, 0);
        const response = await apiRequest("/api/pagamentos/stripe", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": globalThis.crypto.randomUUID() },
          body: JSON.stringify({
            valor: amount,
            descricao: "Aposta Poio da Vaca",
            metadata: { jogoId: jogo.id, paymentOperationId: reservation.paymentOperationId },
          }),
        });
        const data = await response.json();
        if (!response.ok || !data.data?.url) {
          toast.error(data.error || "Não foi possível iniciar o pagamento Stripe.");
          return;
        }
        window.location.assign(data.data.url);
      } catch (error) {
        console.error("Erro no checkout Stripe do Poio da Vaca:", error);
        toast.error("Erro ao iniciar pagamento Stripe.");
      }
      return;
    }
    await criarParticipacao(metodo, metodo === "mbway" ? { deferConfirmation: true } : undefined);
  };

  const criarParticipacao = async (metodoPagamento: string, options?: { deferConfirmation?: boolean }) => {
    if (!pagamentoPendente || !jogo) return;
    if (!cfgPoio) { toast.error("Configuração do campo inválida"); return; }
    const coordenadas = pagamentoPendente.numeros.map((id: number) => squareIdToCoord(id, cfgPoio));
    try {
      const payload = {
        jogoId: jogo.id,
        dadosParticipacao: { coordenadas },
        quantidade: coordenadas.length,
        metodoPagamento,
        dadosCliente: {
          nome: jogadorForm.nome,
          telefone: jogadorForm.telefone || undefined,
          email: jogadorForm.email || undefined,
        },
      };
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
        const criadas = Array.isArray(data.participacao)
          ? data.participacao
          : data.participacao
          ? [data.participacao]
          : data.data
          ? (Array.isArray(data.data) ? data.data : [data.data])
          : [];
        if (criadas.length === 0) {
          toast.error("Erro ao registar a participação.");
          return;
        }

        if (metodoPagamento === "mbway") {
          const participacao = criadas[0];
          const mbwayResponse = await apiRequest("/api/pagamentos/mbway", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Idempotency-Key": globalThis.crypto.randomUUID() },
            body: JSON.stringify({
              participacaoId: participacao.id,
              telefone: jogadorForm.telefone,
              valor: participacao.valorPago,
              descricao: "Aposta Poio da Vaca",
            }),
          });
          const mbwayData = await mbwayResponse.json();
          if (!mbwayResponse.ok) {
            if ([400, 409, 503].includes(mbwayResponse.status)) participationIdempotencyRef.current = null;
            toast.error(mbwayData.error || "Erro ao iniciar pagamento MB WAY");
            return;
          }
          participationIdempotencyRef.current = null;
          if (mbwayData.data?.reconciliationRequired) {
            toast.warning("O pedido MB WAY ficou pendente para reconciliação. Não repita o pagamento.");
          } else {
            toast.success("Notificação MB WAY enviada. Confirme no seu telemóvel.");
          }
        }

        setNumerosOcupados(prev => [...new Set([...prev, ...pagamentoPendente.numeros])]);
        setParticipacaoCriada(criadas[0]);
        if (options?.deferConfirmation && metodoPagamento === "stripe") {
          return {
            participacao: criadas[0],
            participacoes: criadas,
            paymentOperationId: data.paymentOperationId,
          };
        }
        setPaymentModalOpen(false);
        fetchParticipacoes();
        const labels = pagamentoPendente.numeros.map((id: number) => cells[id - 1]?.display || `N${id}`).join(", ");
        const pago = metodoPagamento === 'dinheiro' || metodoPagamento === 'saldo';
        if (jogadorForm.notificacao === "whatsapp" && jogadorForm.telefone) {
          const telLimpo = jogadorForm.telefone.replace(/\D/g, "");
          const msg = encodeURIComponent(`Aposta registada!\n\nJogo: Poio da Vaca\nNúmeros: ${labels}\nPagamento: ${pago ? "Confirmado" : "Pendente"}\nObrigado por participar!`);
          window.open(`https://wa.me/351${telLimpo}?text=${msg}`, "_blank");
        } else if (jogadorForm.notificacao === "email" && jogadorForm.email) {
          const subject = encodeURIComponent("Aposta Registada - Poio da Vaca");
          const body = encodeURIComponent(`Aposta registada!\n\nJogo: Poio da Vaca\nNúmeros: ${labels}\nPagamento: ${pago ? "Confirmado" : "Pendente"}\n\nObrigado por participar!\n\nAldeias Games`);
          window.open(`mailto:${jogadorForm.email}?subject=${subject}&body=${body}`);
        }
        toast.success(`Aposta registada${pago ? " e paga" : ""} para ${jogadorForm.nome}!`);
        setApostaConfirmada({ id: criadas[0].id, numeros: pagamentoPendente.numeros, labels, pago, nome: jogadorForm.nome });
        setSelectedSquares([]);
        setJogadorForm({ nome: "", telefone: "", email: "", notificacao: "whatsapp" });
        setPagamentoPendente(null);
        refreshBalance();
      } else {
        const errorData = await response.json().catch(() => null);
        showParticipacaoError(errorData, {
          role: userRole,
          jogoId,
          fallback: "Erro ao registar aposta.",
        });
      }
    } catch (error) {
      console.error("Erro ao submeter aposta:", error);
      toast.error("Erro ao registar aposta.");
    }
  };

  return {
    loading, setLoading,
    selectedSquares, apostas, betModalOpen, setBetModalOpen,
    paymentModalOpen, setPaymentModalOpen,
    participacaoCriada, pagamentoPendente,
    jogadorForm, setJogadorForm,
    vendedorId, userAldeiaId, userNome,
    apostaConfirmada, setApostaConfirmada,
    dimensoes, cells, totalCells,
    numerosOcupados, apostasParaLista,
    custoPorQuadrado, valorMercado, valorCompra,
    rentabilidade, statusRentabilidade,
    randomOptions, isVendedor,
    fetchJogo, fetchOcupados, fetchParticipacoes,
    handleSquareClick, handleRandomPlay,
    handleClearSelection, handleBet,
    handleSubmitBet, processarPagamento,
    criarParticipacao,
    handlePlayerConfirmOwnData, handlePlayerConfirmNewData,
  };
}
