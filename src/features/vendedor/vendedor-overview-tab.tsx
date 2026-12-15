"use client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Wallet, Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { VendedorStats } from "./vendedor-types";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { SaldoAngariado } from "./vendedor-types";

export function VendedorOverviewTab({ saldoAngariado, stats, onSolicitarLevantamento }: { saldoAngariado: SaldoAngariado; stats: VendedorStats | null; onSolicitarLevantamento: () => void }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <Card className="bg-card border-outline-variant/10">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">Total Angariado</p>
            <p className="text-2xl font-black text-foreground">{formatCurrency(saldoAngariado.totalAngariado)}</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-outline-variant/10">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">Total Entregue</p>
            <p className="text-2xl font-black text-foreground">{formatCurrency(saldoAngariado.totalEntregue)}</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-outline-variant/10">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">Solicitado</p>
            <p className="text-2xl font-black text-foreground">{formatCurrency(saldoAngariado.totalSolicitado)}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="bg-card border-outline-variant/10">
        <CardContent className="p-4 space-y-4">
          <div className="flex items-center gap-2"><Coins className="h-5 w-5 text-primary" /><h3 className="font-semibold">As minhas comissões</h3></div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div><p className="text-xs text-muted-foreground">Pendentes</p><p className="text-lg font-bold">{formatCurrency(stats?.comissaoPendente ?? 0)}</p></div>
            <div><p className="text-xs text-muted-foreground">Disponíveis</p><p className="text-lg font-bold text-emerald-600">{formatCurrency(stats?.comissaoDisponivel ?? 0)}</p></div>
            <div><p className="text-xs text-muted-foreground">A aguardar pagamento</p><p className="text-lg font-bold">{formatCurrency(stats?.levantamentoPendente ?? 0)}</p></div>
            <div><p className="text-xs text-muted-foreground">Levantadas</p><p className="text-lg font-bold">{formatCurrency(stats?.comissaoLevantada ?? 0)}</p></div>
            <div><p className="text-xs text-muted-foreground">Anuladas</p><p className="text-lg font-bold text-destructive">{formatCurrency(stats?.comissaoAnulada ?? 0)}</p></div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">As comissões só ficam disponíveis depois do resultado final do jogo. O pedido não equivale a pagamento confirmado.</p>
            <Button onClick={onSolicitarLevantamento} disabled={!stats || stats.comissaoDisponivel <= 0}>Solicitar levantamento disponível</Button>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card border-outline-variant/10">
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-medium text-muted-foreground">Histórico de Entregas</h3>
          </div>
          {saldoAngariado.historicoEntregas?.length === 0 ? (
            <div className="text-center py-6 text-muted-foreground">
              <Wallet className="w-10 h-10 mx-auto mb-2 opacity-50" />
              <p className="text-sm">Nenhuma entrega registada</p>
            </div>
          ) : (
            <div className="space-y-2">
              {(saldoAngariado.historicoEntregas || []).slice(0, 5).map((entrega) => (
                <div
                  key={entrega.id}
                  className="flex items-center justify-between py-1.5 border-b border-outline-variant/5 last:border-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-accent">{formatCurrency(entrega.valor)}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(entrega.dataSolicitacao)}
                      {entrega.admin && ` — ${entrega.admin.nome}`}
                    </p>
                  </div>
                  <Badge
                    className={
                      entrega.estado === 'concluido' ? 'bg-emerald-500/20 text-emerald-700' :
                      entrega.estado === 'confirmado' ? 'bg-blue-500/20 text-blue-700' :
                      entrega.estado === 'cancelado' ? 'bg-red-500/20 text-red-700' :
                      'bg-amber-500/20 text-amber-700'
                    }
                  >
                    {entrega.estado}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}