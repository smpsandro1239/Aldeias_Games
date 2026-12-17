"use client";

import { useState } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { ConfigGlobalCard } from "@/components/sponsors/admin/ConfigGlobalCard";
import { ToggleAldeiaTable } from "@/components/sponsors/admin/ToggleAldeiaTable";
import { PatrociniosTable } from "@/components/sponsors/admin/PatrociniosTable";
import { MarkerPagoModal } from "@/components/sponsors/admin/MarkerPagoModal";
import { HistoricoFeesCard } from "@/components/sponsors/admin/HistoricoFeesCard";
import { useSponsorAdminData } from "@/hooks/use-sponsor-admin";
import { BarChart3, ChevronLeft } from "lucide-react";
import { toast } from "sonner";

export default function SuperAdminPatrociniosPage() {
  const { data, loading, error, refetch } = useSponsorAdminData();
  const [selectedPatrocinioId, setSelectedPatrocinioId] = useState<string | null>(null);
  const [configLoading, setConfigLoading] = useState(false);

  const handleConfigChange = async (partial: { feePercentagem?: number; feeMinimoCents?: number }) => {
    try {
      setConfigLoading(true);
      const res = await fetch("/api/superadmin/configuracao", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(partial),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || "Erro ao atualizar configuração");
      }
      await refetch();
      setConfigLoading(false);
      toast.success("Configuração atualizada");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar configuração");
    } finally {
      setConfigLoading(false);
    }
  };

  const handleTogglePatrocinio = async (id: string, enabled: boolean) => {
    try {
      const res = await fetch(`/api/superadmin/aldeias/${id}/toggle-patrocinio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || "Erro ao alterar patrocínio");
      }
      await refetch();
      toast.success("Patrocínio da aldeia atualizado");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar patrocínio");
    }
  };

  const handleMarcarPago = async (id: string, dados: { referencia: string; dataPagamento: string }) => {
    try {
      const res = await fetch(`/api/superadmin/patrocinios/${id}/marcar-pago`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dados),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || "Erro ao marcar fee como paga");
      }
      await refetch();
      toast.success("Fee marcada como paga");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao marcar fee como paga");
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-muted-foreground">Carregando patrocínios...</div>;
  }

  if (error) {
    return (
      <div className="p-8 text-center text-destructive">
        {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="text-center p-8">
          <p className="text-destructive mb-4">Patrocínios globais não carregados.</p>
          <button onClick={() => window.location.pathname = "/superadmindashboard"} className="px-4 py-2 bg-primary text-primary-foreground rounded">
            Voltar ao início
          </button>
        </div>
      </div>
    );
  }

  const { configuracao, aldeias, patrocinios } = data;

  return (
    <DashboardShell allowedRoles={["super_admin"]} redirectPath="/superadmindashboard" panelName="Patrocínios Globais">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-6">
          <ConfigGlobalCard config={configuracao} onConfigChange={handleConfigChange} />
          <ToggleAldeiaTable aldeias={aldeias} setExpandedAldeias={() => {}} />
          <HistoricoFeesCard patrocinadores={patrocinios} />
        </div>
        <div className="lg:col-span-8 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-serif font-bold text-accent mb-3 flex items-center gap-2">
              <BarChart3 className="h-5 w-5" /> Patrocínios Globais
            </h2>
            <button className="flex items-center gap-2 text-sm hover:text-primary transition-colors">
              Voltar
              <ChevronLeft className="h-3.5 w-3.5 ml-1" />
            </button>
          </div>

          <PatrociniosTable
            patrocinios={patrocinios}
            onToggle={(id: string) => setSelectedPatrocinioId(id)}
          />
          <MarkerPagoModal
            patrocinios={patrocinios}
            open={selectedPatrocinioId !== null}
            selectedPatrocinioId={selectedPatrocinioId}
            onMarcarPago={handleMarcarPago}
            onOpenChange={() => setSelectedPatrocinioId(null)}
          />
        </div>
      </div>
    </DashboardShell>
  );
}