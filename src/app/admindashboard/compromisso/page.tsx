"use client";

import { Suspense } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { CompromissoDiagnostico } from "@/features/admin/compromisso-diagnostico";

const AdminCompromissoPage = () => {
  return (
    <DashboardShell allowedRoles={["super_admin", "aldeia_admin"]} redirectPath="/" panelName="Compromisso do Sorteio">
      <Suspense fallback={null}>
        <CompromissoDiagnostico />
      </Suspense>
    </DashboardShell>
  );
};

export default AdminCompromissoPage;
