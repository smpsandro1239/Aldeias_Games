"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api-client";

export interface User {
  id: string;
  email: string;
  nome: string;
  telefone?: string | null;
  role: "super_admin" | "aldeia_admin" | "vendedor" | "user";
  aldeiaId?: string;
  aldeia?: {
    id: string;
    nome: string;
    slug: string;
    tipoOrganizacao: string;
  };
  notificacoesEmail: boolean;
  onboardingCompleted?: boolean;
}

interface LoginCredentials {
  email: string;
  password: string;
}

interface RegisterData {
  nome: string;
  email: string;
  password: string;
  telefone?: string;
  role?: "user" | "vendedor" | "aldeia_admin";
  tipoOrganizacao?: "aldeia" | "escola" | "associacao_pais" | "clube";
}

interface AuthState {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({
    user: null,
    token: null,
    isLoading: true,
    isAuthenticated: false,
  });

  useEffect(() => {
    const initAuth = async () => {
      try {
        // localStorage é apenas cache visual; a sessão só é considerada válida
        // depois de confirmação do cookie HttpOnly no servidor.
        let response = await fetch("/api/auth/session", { cache: "no-store" });
        let data = await response.json().catch(() => ({}));

        if (!response.ok) {
          response = await fetch("/api/auth/refresh", {
            method: "POST",
            cache: "no-store",
          });
          data = await response.json().catch(() => ({}));
        }

        if (!response.ok || !data.user) {
          throw new Error("Sessão inválida ou expirada");
        }

        localStorage.setItem("user", JSON.stringify(data.user));
        setState({
          user: data.user,
          token: null,
          isLoading: false,
          isAuthenticated: true,
        });
      } catch {
        localStorage.removeItem("user");
        setState({
          user: null,
          token: null,
          isLoading: false,
          isAuthenticated: false,
        });
      }
    };

    initAuth();
  }, []);

  const login = useCallback(async (credentials: LoginCredentials & { totpCode?: string }) => {
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Erro ao fazer login");
      }

      // Desafio MFA: não persistir utilizador nem considerar sessão iniciada.
      if (data.requiresMfa) {
        return { success: false, requiresMfa: true, stage: data.stage, error: data.message };
      }

      // Compatibilidade temporária com respostas de versões anteriores.
      if (data.requiresTwoFactor) {
        return { success: false, requiresTwoFactor: true, error: data.message || "Código 2FA necessário" };
      }

      // Armazenar apenas dados do utilizador (não o token — httpOnly cookie já é suficiente)
      localStorage.setItem("user", JSON.stringify(data.user));

      setState({
        user: data.user,
        token: null,
        isLoading: false,
        isAuthenticated: true,
      });

      toast.success(`Bem-vindo, ${data.user.nome}!`);
      return { success: true, data };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro ao fazer login";
      toast.error(message);
      return { success: false, error: message };
    }
  }, []);

  const register = useCallback(async (data: RegisterData) => {
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const responseData = await response.json();

      if (!response.ok) {
        const err = new Error(responseData.error || "Erro ao registar");
        if (responseData.fieldErrors) {
          (err as any).fieldErrors = responseData.fieldErrors;
        }
        throw err;
      }

      // Armazenar apenas dados do utilizador (não o token — httpOnly cookie já é suficiente)
      localStorage.setItem("user", JSON.stringify(responseData.user));

      setState({
        user: responseData.user,
        token: null,
        isLoading: false,
        isAuthenticated: true,
      });

      toast.success("Registo bem-sucedido!");
      return { success: true, data: responseData };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro ao registar";
      const fieldErrors = error instanceof Error ? (error as any).fieldErrors : undefined;
      if (!fieldErrors) toast.error(message);
      return { success: false, error: message, fieldErrors };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } catch {
    }

    localStorage.removeItem("user");

    setState({
      user: null,
      token: null,
      isLoading: false,
      isAuthenticated: false,
    });

    toast.success("Sessão terminada");
  }, []);

  const updateUser = useCallback(async (userData: Partial<User>) => {
    // Persistir campos de perfil na BD (nome, telefone, onboardingCompleted,
    // notificações) — sem isto o onboarding repetia a cada login.
    const persistable: Record<string, unknown> = {};
    if (userData.nome !== undefined) persistable.nome = userData.nome;
    if (userData.telefone !== undefined) persistable.telefone = userData.telefone;
    if (userData.onboardingCompleted !== undefined) persistable.onboardingCompleted = userData.onboardingCompleted;
    if (userData.notificacoesEmail !== undefined) persistable.notificacoesEmail = userData.notificacoesEmail;

    if (Object.keys(persistable).length > 0) {
      const response = await apiRequest("/api/users/perfil", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(persistable),
      });
      if (!response.ok) {
        throw new Error("Erro ao guardar informações do perfil");
      }
    }

    setState((prev) => {
      if (!prev.user) return prev;

      const updatedUser = { ...prev.user, ...userData };
      localStorage.setItem("user", JSON.stringify(updatedUser));

      return {
        ...prev,
        user: updatedUser,
      };
    });
  }, []);

  // Token é gerenciado exclusivamente pelo httpOnly cookie (set pelo server).
  // Não é necessário enviar Authorization header — o browser envia o cookie automaticamente.
  const getAuthHeaders = useCallback(() => {
    return {};
  }, []);

  const isSuperAdmin = state.user?.role === "super_admin";
  const isAldeiaAdmin = state.user?.role === "aldeia_admin";
  const isVendedor = state.user?.role === "vendedor";
  const isUser = state.user?.role === "user";
  const isAdmin = isSuperAdmin || isAldeiaAdmin;

  return {
    ...state,
    login,
    register,
    logout,
    updateUser,
    getAuthHeaders,
    isSuperAdmin,
    isAldeiaAdmin,
    isVendedor,
    isUser,
    isAdmin,
  };
}
