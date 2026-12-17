"use client";

import { DashboardShell } from "@/components/dashboard-shell";
import { ConfigGlobalCard } from "@/components/sponsors/admin/ConfigGlobalCard";
import { ToggleAldeiaTable } from "@/components/sponsors/admin/ToggleAldeiaTable";
import { PatrociniosTable } from "@/components/sponsors/admin/PatrociniosTable";
import { MarkerPagoModal } from "@/components/sponsors/admin/MarkerPagoModal";
import { HistoricoFeesCard } from "@/components/sponsors/admin/HistoricoFeesCard";
import { useSponsorAdminData } from "@/hooks/use-sponsor-admin";
import { BarChart3, ChevronLeft } from "lucide-react";

export default function SuperAdminPatrociniosPage() {
  const { data, loading, error } = useSponsorAdminData();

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

  const { configuracao, aldeias, patrocinios, totals } = data;

  return (
    <DashboardShell allowedRoles={["super_admin"]} redirectPath="/superadmindashboard" panelName="Patrocínios Globais">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-6">
          <ConfigGlobalCard config={configuracao} onConfigChange={() => {}} />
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

          <PatrociniosTable patrocinios={patrocinios} onToggle={(id: string) => {}} />
          <MarkerPagoModal
            patrocinios={patrocinios}
            onMarcarPago={(id: string, _data: any) => {}}
            onClose={() => {}}
          />
        </div>
      </div>
    </DashboardShell>
  );
}
