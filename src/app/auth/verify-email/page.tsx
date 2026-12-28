"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CheckCircle2, Mail, XCircle } from "lucide-react";

export default function VerifyEmailPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [tokenChecked, setTokenChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(false);
  const [requiresMfaLogin, setRequiresMfaLogin] = useState(false);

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

  const handleVerify = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(data?.error || "Não foi possível verificar o email");
        return;
      }

      setVerified(true);
      setRequiresMfaLogin(Boolean(data?.requiresMfaLogin));
    } catch {
      setError("Erro ao verificar o email");
    } finally {
      setLoading(false);
    }
  };

  if (verified) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
        <Card className="max-w-md w-full bg-surface-container/50 border-outline-variant/20">
          <CardContent className="p-6 text-center space-y-4">
            <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto" />
            <h1 className="font-serif text-xl font-bold text-accent">Email verificado com sucesso</h1>
            <p className="text-sm text-muted-foreground">
              {requiresMfaLogin
                ? "O seu email foi confirmado. Inicie sessão para concluir a validação de dois fatores."
                : "O seu email foi confirmado. Já pode utilizar a sua conta normalmente."}
            </p>
            <Button onClick={() => router.push("/")} className="w-full">
              {requiresMfaLogin ? "Iniciar sessão" : "Continuar"}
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
            <h1 className="font-serif text-xl font-bold text-accent">Verificar email</h1>
          </div>

          {!tokenChecked ? (
            <p className="text-sm text-muted-foreground">A verificar o link de confirmação...</p>
          ) : !token ? (
            <p className="text-sm text-muted-foreground">
              O link de verificação é inválido ou está incompleto.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Confirme o pedido para verificar o endereço de email da sua conta.
              </p>
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                >
                  <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <Button onClick={handleVerify} disabled={loading} className="w-full">
                {loading ? "A verificar..." : "Verificar email"}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
