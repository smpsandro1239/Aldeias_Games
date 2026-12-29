"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CheckCircle2, Mail, XCircle } from "lucide-react";

export default function ConfirmarEmailPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [tokenChecked, setTokenChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successEmail, setSuccessEmail] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active || typeof window === "undefined") return;
      const urlToken = new URLSearchParams(window.location.search).get("token");
      if (urlToken) setToken(urlToken);
      setTokenChecked(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleConfirm = async () => {
    setLoading(true);
    setError("");
    setNeedsLogin(false);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const csrfMatch = document.cookie.match(/(?:^|;\s*)csrf-token=([^;]+)/);
      if (csrfMatch) {
        headers["x-csrf-token"] = decodeURIComponent(csrfMatch[1]);
      }
      const response = await fetch("/api/users/email/confirm", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ token }),
      });
      const data = await response.json().catch(() => null);

      if (response.status === 401) {
        setNeedsLogin(true);
        setError("Inicie sessão na sua conta e volte a abrir o link de confirmação.");
        return;
      }

      if (!response.ok) {
        setError(data?.error || "Não foi possível confirmar a alteração de email");
        return;
      }

      setSuccessEmail(data?.email || "");
      try {
        const stored = localStorage.getItem("user");
        if (stored) {
          const user = JSON.parse(stored);
          localStorage.setItem(
            "user",
            JSON.stringify({
              ...user,
              email: data?.email || user.email,
              emailVerificado: false,
            })
          );
        }
      } catch {
        // Cache local inválida — o perfil recarrega os dados do servidor.
      }
    } catch {
      setError("Erro ao confirmar a alteração de email");
    } finally {
      setLoading(false);
    }
  };

  if (successEmail) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
        <Card className="max-w-md w-full bg-surface-container/50 border-outline-variant/20">
          <CardContent className="p-6 text-center space-y-4">
            <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto" />
            <h1 className="font-serif text-xl font-bold text-accent">Email alterado com sucesso</h1>
            <p className="text-sm text-muted-foreground">
              O email da sua conta foi alterado para <strong>{successEmail}</strong>.
            </p>
            <p className="text-xs text-muted-foreground">
              Por segurança, o novo endereço precisa de ser verificado e as sessões de renovação
              anteriores foram terminadas.
            </p>
            <Button onClick={() => router.push("/perfil")} className="w-full">
              Ir para o meu perfil
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
      <Card className="max-w-md w-full bg-surface-container/50 border-outline-variant/20">
        <CardContent className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
              <Mail className="w-5 h-5 text-primary" />
            </div>
            <h1 className="font-serif text-xl font-bold text-accent">Confirmar alteração de email</h1>
          </div>

          {!tokenChecked ? (
            <p className="text-sm text-muted-foreground">A verificar o link de confirmação...</p>
          ) : !token ? (
            <p className="text-sm text-muted-foreground">
              O link de confirmação é inválido ou está incompleto.
            </p>
          ) : needsLogin ? (
            <div className="space-y-3">
              <p className="text-sm text-destructive" role="alert">{error}</p>
              <p className="text-xs text-muted-foreground">
                Depois de iniciar sessão, volte a abrir o link do email para concluir a alteração.
              </p>
              <Button onClick={() => router.push("/")} className="w-full">
                Iniciar sessão
              </Button>
            </div>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Para concluir a alteração do email da sua conta, confirme o pedido abaixo. O link
                expira 30 minutos após o pedido.
              </p>
              {error && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                  <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <Button onClick={handleConfirm} disabled={loading} className="w-full">
                {loading ? "A confirmar..." : "Confirmar novo email"}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
