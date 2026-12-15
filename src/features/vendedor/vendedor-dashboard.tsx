"use client";
import { apiRequest } from '@/lib/api-client';
import { useState, useEffect, useCallback } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";
import { useRouter, useSearchParams } from "next/navigation";
import { PedidosCarregamentoInline } from "./pedidos-inline";
import { VerificarHashModal } from "@/components/verificar-hash-modal";
import { VendedorCashbox } from "./vendedor-cashbox";
import { ProvaJogoModal } from "@/components/modals/prova-jogo-modal";
import { VendedorHeader } from "./vendedor-header";
import { VendedorStatGrid } from "./vendedor-stat-grid";
import { VendedorQuickActions } from "./vendedor-quick-actions";
import { VendedorOverviewTab } from "./vendedor-overview-tab";
import { VendedorAngariacaoTab } from "./vendedor-angariacao-tab";
import { VendedorHistoricoTab } from "./vendedor-historico-tab";
import { VendedorTabMenu } from "./vendedor-tab-menu";
import { VendedorAtividade } from "./vendedor-atividade";
import { VendedorEntregaDialog } from "./vendedor-entrega-dialog";
import { POSView } from "./pos-view";
import type { VendedorStats, SaldoAngariado } from "./vendedor-types";

interface VendedorDashboardProps {
  token: string;
  operatorId: string;
}

interface Jogo {
  id: string;
  nome: string;
  tipo: string;
  preco: number;
  stockAtual: number;
  estado: string;
}

export function VendedorDashboard({ token, operatorId }: VendedorDashboardProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [stats, setStats] = useState<VendedorStats | null>(null);
  const [jogos, setJogos] = useState<Jogo[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(() => searchParams.get("tab") || "overview");
  const [pedidosPendentesCount, setPedidosPendentesCount] = useState(0);
  const [saldoAngariado, setSaldoAngariado] = useState<SaldoAngariado>({
    totalAngariado: 0,
    totalEntregue: 0,
    totalSolicitado: 0,
    saldoAEntregar: 0,
    historicoPedidos: [],
    historicoEntregas: []
  });
  const [entregaModalOpen, setEntregaModalOpen] = useState(false);
  const [verificarHashOpen, setVerificarHashOpen] = useState(false);
  const [depositoExternoOpen, setDepositoExternoOpen] = useState(false);
  const [provaModalOpen, setProvaModalOpen] = useState(false);
  const [provaParticipacaoId, setProvaParticipacaoId] = useState<string | null>(null);

  const fetchData = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted) return;
    setLoading(true);

    try {
      const statsRes = await apiRequest("/api/dashboard/vendedor", { signal });
      if (signal?.aborted) return;
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        if (!signal?.aborted) setStats(statsData.data);
      }

      const jogosRes = await apiRequest("/api/jogos?ativos=true", { signal });
      if (signal?.aborted) return;
      if (jogosRes.ok) {
        const jogosData = await jogosRes.json();
        if (!signal?.aborted) setJogos(jogosData.data);
      }

      const pedidosRes = await apiRequest("/api/pedidos-carregamento?estado=pendente", { signal });
      if (signal?.aborted) return;
      if (pedidosRes.ok) {
        const pedidosData = await pedidosRes.json();
        if (!signal?.aborted) setPedidosPendentesCount(pedidosData.data?.length || 0);
      }

      const saldoRes = await apiRequest("/api/vendedor/saldo-angariado", { signal });
      if (signal?.aborted) return;
      if (saldoRes.ok) {
        const saldoData = await saldoRes.json();
        if (!signal?.aborted) setSaldoAngariado(saldoData.data || {
          totalAngariado: 0,
          totalEntregue: 0,
          totalSolicitado: 0,
          saldoAEntregar: 0
        });
      }
    } catch {
      if (!signal?.aborted) toast.error("Erro ao carregar dados");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => fetchData(controller.signal));
    return () => controller.abort();
  }, [fetchData, operatorId]);

  const handlePOSSell = useCallback(async (sale: {
    jogoId: string;
    quantidade: number;
    metodoPagamento: string;
    numeros?: number[];
    dadosCliente?: { nome: string; telefone?: string; email?: string };
  }, idempotencyKey?: string) => {
    const numeros = Array.isArray(sale.numeros) ? sale.numeros : undefined;
    const payload = {
      jogoId: sale.jogoId,
      quantidade: sale.quantidade,
      metodoPagamento: sale.metodoPagamento,
      dadosCliente: sale.dadosCliente ? {
        nome: sale.dadosCliente.nome,
        telefone: sale.dadosCliente.telefone || "",
        email: sale.dadosCliente.email || undefined,
      } : undefined,
      dadosParticipacao: numeros?.length ? { numeros } : {},
      ...(numeros?.length ? { numerosSelecionados: numeros } : {}),
    };

    try {
      const response = await apiRequest("/api/participacoes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
          ...(operatorId ? { "X-POS-Operator-Id": operatorId } : {}),
        },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = result.error || "Não foi possível registar a venda.";
        if (response.status >= 500) throw new Error(message);
        return { success: false, error: message };
      }
      if (result?.success !== true || !result?.participacao) {
        return {
          success: false,
          error: "O servidor não confirmou a participação. A venda não será apresentada como concluída.",
        };
      }
      await fetchData();
      return { success: true, data: result };
    } catch (error) {
      throw error instanceof Error ? error : new Error("Falha de comunicação ao registar a venda.");
    }
  }, [fetchData]);

  const handleSolicitarLevantamentoComissao = async () => {
    try {
      const response = await apiRequest('/api/comissoes/levantamento', {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(data.error || 'Não foi possível solicitar o levantamento das comissões');
        return;
      }
      toast.success('Pedido de levantamento enviado. Aguarda confirmação do administrador.');
      await fetchData();
    } catch {
      toast.error('Erro ao solicitar o levantamento das comissões');
    }
  };

  const handleSolicitarEntrega = async (valor: number) => {
    if (!valor || valor <= 0) {
      toast.error("Insira um valor válido");
      return;
    }
    if (valor > saldoAngariado.saldoAEntregar) {
      toast.error(`Valor máximo: €${saldoAngariado.saldoAEntregar.toFixed(2)}`);
      return;
    }

    try {
      const res = await apiRequest("/api/vendedor/entrega-saldo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          valor,
          observacoes: "Solicitação via dashboard"
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success("Solicitação de entrega enviada ao administrador!");
        setEntregaModalOpen(false);
        fetchData();
      } else {
        toast.error(data.error || "Erro ao solicitar entrega");
      }
    } catch (error) {
      console.error("Erro:", error);
      toast.error("Erro ao solicitar entrega");
    }
  };

  if (loading) {
    return <VendedorLoadingSkeleton />;
  }

  const openDepositar = () => {
    setActiveTab("cofre");
    setTimeout(() => setDepositoExternoOpen(true), 100);
  };

  return (
    <div className="min-h-screen bg-background">
      <VendedorHeader />

      <div className="max-w-7xl mx-auto px-4 py-6 space-y-8">
        <VendedorStatGrid stats={stats} onNavigate={setActiveTab} />

        <VendedorQuickActions
          pedidosPendentesCount={pedidosPendentesCount}
          onGeral={() => setActiveTab("overview")}
          onPOS={() => setActiveTab("pos")}
          onJogos={() => router.push("/jogos")}
          onPedidos={() => setActiveTab("pedidos")}
          onAngariacao={() => setActiveTab("angariacao")}
          onCaixa={() => setActiveTab("cofre")}
          onHistorico={() => setActiveTab("historico")}
          onVerificar={() => setVerificarHashOpen(true)}
          onDepositar={openDepositar}
          onPedirSaldo={() => setActiveTab("pedidos")}
        />

        <div>
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsContent value="pos" className="space-y-4">
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm text-muted-foreground">
                O POS permite registar vendas de Rifa, Raspadinha e Euromilhões. Os jogos Poio da Vaca exigem selecção de coordenadas e continuam no respectivo ecrã de jogo.
              </div>
              <POSView
                jogos={jogos.filter((jogo) => ["rifa", "raspadinha", "euromilhoes"].includes(jogo.tipo))}
                onSell={handlePOSSell}
                operatorId={operatorId}
              />
            </TabsContent>
            <TabsContent value="overview" className="space-y-6">
              <VendedorOverviewTab saldoAngariado={saldoAngariado} stats={stats} onSolicitarLevantamento={handleSolicitarLevantamentoComissao} />
            </TabsContent>

            <TabsContent value="pedidos" className="space-y-4">
              <PedidosCarregamentoInline token={token} />
            </TabsContent>

            <TabsContent value="angariacao" className="space-y-4">
              <VendedorAngariacaoTab
                saldoAngariado={saldoAngariado}
                onSolicitarEntrega={() => setEntregaModalOpen(true)}
              />
            </TabsContent>

            <TabsContent value="cofre" className="space-y-4">
              <VendedorCashbox
                token={token}
                externalDepositOpen={depositoExternoOpen}
                onExternalDepositOpenChange={setDepositoExternoOpen}
              />
            </TabsContent>

            <TabsContent value="historico" className="space-y-4">
              <VendedorHistoricoTab
                vendas={stats?.ultimasVendas || []}
                onVerProva={(id) => { setProvaParticipacaoId(id); setProvaModalOpen(true); }}
              />
            </TabsContent>

            <VendedorTabMenu
              pedidosPendentesCount={pedidosPendentesCount}
              onJogos={() => router.push("/jogos")}
              onVerificar={() => setVerificarHashOpen(true)}
              onDepositar={openDepositar}
              onPedirSaldo={() => setActiveTab("pedidos")}
            />
          </Tabs>
        </div>

        {stats?.ultimasVendas && stats.ultimasVendas.length > 0 && (
          <VendedorAtividade
            vendas={stats.ultimasVendas}
            onVerTudo={() => setActiveTab("historico")}
          />
        )}
      </div>

      <VendedorEntregaDialog
        open={entregaModalOpen}
        onOpenChange={setEntregaModalOpen}
        saldoDisponivel={saldoAngariado.saldoAEntregar}
        onSubmit={handleSolicitarEntrega}
      />

      <VerificarHashModal
        open={verificarHashOpen}
        onOpenChange={setVerificarHashOpen}
      />

      <ProvaJogoModal
        open={provaModalOpen}
        onOpenChange={setProvaModalOpen}
        participacaoId={provaParticipacaoId || undefined}
      />
    </div>
  );
}

export function VendedorLoadingSkeleton() {
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 py-6 space-y-8">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-8 w-48 bg-surface-container rounded animate-pulse" />
            <div className="h-4 w-64 bg-surface-container-low rounded animate-pulse" />
          </div>
          <div className="h-9 w-9 bg-surface-container rounded-full animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-surface-container rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-surface-container rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    </div>
  );
}