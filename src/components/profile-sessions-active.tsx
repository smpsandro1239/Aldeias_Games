"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut, Smartphone, Monitor } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api-client";
import { formatRelativeLastUsed } from "@/lib/session-utils";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface SessaoAtiva {
  id: string;
  device: string;
  ip: string;
  createdAt: string;
  lastUsedAt: string | null;
  current: boolean;
}

export function ProfileSessionsActive() {
  const router = useRouter();
  const [sessions, setSessions] = useState<SessaoAtiva[]>([]);
  const [loading, setLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function fetchSessions() {
      try {
        const response = await apiRequest("/api/auth/sessions");
        if (!response.ok) return;
        const data = await response.json();
        if (Array.isArray(data)) {
          if (isMounted) setSessions(data);
        }
      } catch {
        // silencioso
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    void fetchSessions();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleRevoke = async (id: string) => {
    if (!window.confirm("Tem certeza que quer terminar esta sessão?")) return;

    setRevokingId(id);
    try {
      const response = await apiRequest(`/api/auth/sessions/${id}`, { method: "DELETE" });
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      if (!response.ok && response.status !== 204) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "Erro ao terminar sessão");
      }
      toast.success("Sessão terminada");
      setSessions((current) => current.filter((s) => s.id !== id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao terminar sessão");
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeAll = async () => {
    if (!window.confirm("Tem certeza que quer terminar todas as outras sessões?")) return;

    setRevokingAll(true);
    try {
      const response = await apiRequest("/api/auth/sessions", { method: "DELETE" });
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      if (!response.ok && response.status !== 204) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "Erro ao terminar sessões");
      }
      toast.success("Todas as outras sessões foram terminadas");
      setSessions((current) => current.filter((s) => s.current));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao terminar sessões");
    } finally {
      setRevokingAll(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-4">
        Nenhuma sessão ativa encontrada
      </p>
    );
  }

  const hasOtherSessions = sessions.some((s) => !s.current);

  return (
    <Card className="bg-surface-container/50 border-outline-variant/20">
      <CardContent className="p-4 space-y-3">
        <h3 className="font-semibold text-accent">Sessões ativas</h3>
        <div className="space-y-3">
          {sessions.map((session) => (
            <div
              key={session.id}
              className="flex items-start gap-3 border-b border-outline-variant/10 pb-3 last:border-b-0"
            >
              <div className="w-9 h-9 rounded-full bg-surface-container-low flex items-center justify-center flex-shrink-0">
                {/iPhone|iPad|Android/i.test(session.device) ? (
                  <Smartphone className="w-4 h-4 text-primary" />
                ) : (
                  <Monitor className="w-4 h-4 text-primary" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground flex items-center gap-2 flex-wrap">
                  {session.device}
                  {session.current && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-green-500/20 text-green-600 dark:text-green-400">
                      Esta sessão
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">IP: {session.ip}</p>
                <p className="text-xs text-muted-foreground">
                  Último uso:{" "}
                  {session.lastUsedAt && session.lastUsedAt !== "Nunca"
                    ? formatRelativeLastUsed(session.lastUsedAt)
                    : "Nunca"}
                </p>
              </div>
              {!session.current && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleRevoke(session.id)}
                  disabled={revokingId === session.id}
                >
                  {revokingId === session.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <LogOut className="w-3 h-3" />
                  )}
                  Terminar
                </Button>
              )}
            </div>
          ))}
        </div>

        {hasOtherSessions && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            onClick={handleRevokeAll}
            disabled={revokingAll}
          >
            {revokingAll ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <LogOut className="w-3 h-3" />
            )}
            Terminar todas as outras
          </Button>
        )}
      </CardContent>
    </Card>
  );
}