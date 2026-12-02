"use client";

import { useAuth } from "@/hooks/use-auth";
import dynamic from "next/dynamic";
import { LayoutHeader } from "@/components/layout-header";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { useAuth } from "@/hooks/use-auth";

const VendedorDashboard = dynamic(
  () => import("@/features/vendedor/vendedor-dashboard").then((mod) => mod.VendedorDashboard),
  { ssr: false }
);

export default function VendedorDashboardPage() {
  const { token } = useAuth();

  return (
    <RoleGuard allowedRoles={["vendedor", "aldeia_admin"]} redirectPath="/" panelName="Vendedor">
      <LayoutHeader>
        <VendedorDashboard token={token || ""} />
      </LayoutHeader>
    </RoleGuard>
  );
}
