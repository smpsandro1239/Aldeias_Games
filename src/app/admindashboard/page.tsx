"use client";

import dynamic from "next/dynamic";
import { LayoutHeader } from "@/components/layout-header";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { LoaderScreen } from "@/components/loader-screen";
import { useAuth } from "@/hooks/use-auth";

// Constants
const ALLOWED_ROLES = ["aldeia_admin"];
const REDIRECT_PATH = "/clientedashboard";
const PANEL_NAME = "AdminDashboard";
const LOADING_MESSAGE = "A carregar";

const AdminDashboard = dynamic(
  () => import("@/features/admin/AdminDashboard").then((mod) => mod.default),
  { ssr: false }
);

export default function AdminDashboardPage() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <LoaderScreen message={LOADING_MESSAGE} />;
  }

  if (!isAuthenticated || !user) {
    return <LoaderScreen message="Autenticando..." />;
  }

  return (
    <RoleGuard
      allowedRoles={ALLOWED_ROLES}
      redirectPath={REDIRECT_PATH}
      panelName={PANEL_NAME}
    >
      <LayoutHeader>
        <AdminDashboard
          aldeiaId={user.aldeiaId}
          userRole={user.role}
          aldeia={user.aldeia}
        />
      </LayoutHeader>
    </RoleGuard>
  );
}
