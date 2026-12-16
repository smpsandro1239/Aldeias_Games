"use client";

import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DollarSign, TrendingUp, Wallet, Percent, Target } from "lucide-react";
import { VendedorStats } from "../types";

type PedidoLevantamento = {
  id: string;
  valorCents: number;
  createdAt: string;
  user: { id: string; nome: string; email: string; aldeiaId: string | null };
};

interface ComissoesTabProps {
  vendedoresStats: VendedorStats[];
  setSelectedUser: (user: any) => void;
  setUserModalOpen: (open: boolean) => void;
}

function formatCurrency(value: number) {
  return value.toLocaleString("pt-PT", { style: "currency", currency: "EUR" });
}

export function ComissoesTab({
  vendedoresStats,
  setSelectedUser,
  setUserModalOpen,
}: ComissoesTabProps) {
  const [pedidos, setPedidos] = useState<PedidoLevantamento[]>([]);
  const [referencias, setReferencias] = useState<Record<string, string>>({});
  const [metodos, setMetodos] = useState<Record<string, string>>({});
  const [aProcessar, setAProcessar] = useState<string | null>(null);

  const carregarPedidos = useCallback(async () => {
    const response = await apiRequest('/api/comissoes/levantamento');
    if (!response.ok) return;
    const result = await response.json();
    setPedidos(Array.isArray(result.data) ? result.data : []);
  }, []);

  useEffect(() => { void Promise.resolve().then(() => carregarPedidos()); }, [carregarPedidos]);

  const confirmarLevantamento = async (pedido: PedidoLevantamento) => {
    const referenciaPagamento = referencias[pedido.id]?.trim() ?? '';
    if (referenciaPagamento.length < 4) return;
    setAProcessar(pedido.id);
    try {
      const response = await apiRequest('/api/comissoes/levantamento', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payoutId: pedido.id, referenciaPagamento, metodoPagamento: metodos[pedido.id] ?? 'transferencia' }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Não foi possível confirmar o pagamento');
      setPedidos((current) => current.filter((item) => item.id !== pedido.id));
      await carregarPedidos();
    } catch (error) {
      console.error('Erro ao confirmar levantamento de comissão:', error);
    } finally {
      setAProcessar(null);
    }
  };

  const totalComissoesGanhas = vendedoresStats.reduce((sum, vs: any) => sum + (vs.comissaoGanhas || 0), 0);
  const totalJaPago = vendedoresStats.reduce((sum, vs: any) => sum + (vs.jaPago || 0), 0);
  const totalSaldoAberto = vendedoresStats.reduce((sum, vs: any) => sum + (vs.comissaoDisponivel || 0), 0);
  const totalPendente = vendedoresStats.reduce((sum, vs: any) => sum + (vs.comissaoPendente || 0), 0);
  const totalAnulado = vendedoresStats.reduce((sum, vs: any) => sum + (vs.comissaoAnulada || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-semibold">
          Comissões & Desempenho
        </h2>
      </div>

      {vendedoresStats.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-green-500/10">
                <TrendingUp className="h-5 w-5 text-green-500" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Comissões reconhecidas</p>
                <p className="text-lg font-bold">{formatCurrency(totalComissoesGanhas)}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-500/10">
                <Wallet className="h-5 w-5 text-blue-500" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Já levantadas</p>
                <p className="text-lg font-bold">{formatCurrency(totalJaPago)}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-500/10">
                <DollarSign className="h-5 w-5 text-amber-500" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Disponíveis para levantamento</p>
                <p className="text-lg font-bold">{formatCurrency(totalSaldoAberto)}</p>
              </div>
            </CardContent>
          </Card>
          <Card><CardContent className="p-4 flex items-center gap-3"><div className="p-2 rounded-lg bg-amber-500/10"><Wallet className="h-5 w-5 text-amber-500" /></div><div><p className="text-xs text-muted-foreground">Pendentes até ao resultado</p><p className="text-lg font-bold">{formatCurrency(totalPendente)}</p></div></CardContent></Card>
          <Card><CardContent className="p-4 flex items-center gap-3"><div className="p-2 rounded-lg bg-red-500/10"><DollarSign className="h-5 w-5 text-red-500" /></div><div><p className="text-xs text-muted-foreground">Anuladas</p><p className="text-lg font-bold">{formatCurrency(totalAnulado)}</p></div></CardContent></Card>
        </div>
      )}

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between"><h3 className="font-semibold">Pedidos de levantamento</h3><Badge variant="secondary">{pedidos.length} pendentes</Badge></div>
          {pedidos.length === 0 ? <p className="text-sm text-muted-foreground">Não existem pedidos de levantamento pendentes.</p> : pedidos.map((pedido) => (
            <div key={pedido.id} className="grid gap-2 rounded-lg border p-3 md:grid-cols-[1fr_1fr_150px_auto] md:items-center">
              <div><p className="font-medium">{pedido.user.nome}</p><p className="text-xs text-muted-foreground">{pedido.user.email}</p><p className="text-xs text-muted-foreground">{new Date(pedido.createdAt).toLocaleString('pt-PT')}</p></div>
              <div className="font-semibold">{formatCurrency(Math.abs(pedido.valorCents) / 100)}</div>
              <div className="flex flex-col gap-1"><input aria-label={`Referência de pagamento ${pedido.id}`} className="h-9 rounded-md border bg-background px-2 text-sm" placeholder="Referência comprovativa" value={referencias[pedido.id] ?? ''} onChange={(event) => setReferencias((current) => ({ ...current, [pedido.id]: event.target.value }))} /><select aria-label={`Método de pagamento ${pedido.id}`} className="h-9 rounded-md border bg-background px-2 text-sm" value={metodos[pedido.id] ?? 'transferencia'} onChange={(event) => setMetodos((current) => ({ ...current, [pedido.id]: event.target.value }))}><option value="transferencia">Transferência</option><option value="dinheiro">Dinheiro</option><option value="mbway">MB WAY</option></select></div>
              <Button size="sm" disabled={aProcessar === pedido.id || (referencias[pedido.id] ?? '').trim().length < 4} onClick={() => void confirmarLevantamento(pedido)}>{aProcessar === pedido.id ? 'A confirmar…' : 'Confirmar pagamento'}</Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {vendedoresStats.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-16">
            <div className="rounded-full bg-primary/10 p-4 mb-4">
              <DollarSign className="h-12 w-12 text-primary" />
            </div>
            <h3 className="text-xl font-semibold mb-2">Sem vendedores</h3>
            <p className="text-muted-foreground text-center max-w-sm">
              Adicione vendedores à sua organização para ver as estatísticas de
              desempenho e comissões.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {vendedoresStats.map((vs) => {
            const v = vs as any;
            return (
              <Card key={vs.id} className="hover:bg-accent/5 transition-colors cursor-pointer">
                <CardContent className="p-4">
                  <div
                    onClick={() => {
                      setSelectedUser({ ...vs, role: 'vendedor' });
                      setUserModalOpen(true);
                    }}
                  >
                    <div className="flex flex-wrap gap-2 items-center mb-3">
                      <h3 className="font-semibold text-lg">{vs.nome}</h3>
                      <Badge variant="outline" className="gap-1">
                        <Percent className="h-3 w-3" />
                        {v.comissaoPercentual || 5}%
                      </Badge>
                      <Badge variant="secondary">{v.totalVendas || 0} vendas</Badge>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      <div>
                        <p className="text-muted-foreground text-xs">Volume Total</p>
                        <p className="font-medium">{formatCurrency(v.volumeTotal || 0)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">Comissão Ganha</p>
                        <p className="font-medium text-green-600 dark:text-green-400">{formatCurrency(v.comissaoGanhas || 0)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">Já Pago</p>
                        <p className="font-medium">{formatCurrency(v.jaPago || 0)}</p>
                      </div>
                      <div><p className="text-muted-foreground text-xs">Pendente</p><p className="font-medium">{formatCurrency(v.comissaoPendente || 0)}</p></div>
                      <div><p className="text-muted-foreground text-xs">Disponível</p><p className="font-medium text-amber-600 dark:text-amber-400">{formatCurrency(v.comissaoDisponivel || 0)}</p></div>
                      <div><p className="text-muted-foreground text-xs">Levantada</p><p className="font-medium">{formatCurrency(v.jaPago || 0)}</p></div>
                      <div><p className="text-muted-foreground text-xs">Anulada</p><p className="font-medium text-red-600">{formatCurrency(v.comissaoAnulada || 0)}</p></div>
                    </div>
                    {v.metaVendas > 0 && (
                      <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                        <Target className="h-3 w-3" />
                        <span>Meta: {formatCurrency(v.metaVendas)}</span>
                        <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden max-w-[200px]">
                          <div
                            className="h-full bg-primary rounded-full"
                            style={{ width: `${Math.min(100, ((v.volumeTotal || 0) / v.metaVendas) * 100)}%` }}
                          />
                        </div>
                        <span>{Math.round(((v.volumeTotal || 0) / v.metaVendas) * 100)}%</span>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
