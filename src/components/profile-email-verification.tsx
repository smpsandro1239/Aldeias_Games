"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, MailWarning } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

interface ProfileEmailVerificationProps {
  emailVerificado?: boolean;
}

export function ProfileEmailVerification({ emailVerificado }: ProfileEmailVerificationProps) {
  const [sending, setSending] = useState(false);

  const handleResend = async () => {
    setSending(true);
    try {
      const response = await apiRequest("/api/auth/resend-verification", { method: "POST" });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        toast.error(data?.error || "Erro ao reenviar email de verificação");
        return;
      }
      toast.success("Email de verificação enviado");
    } catch {
      toast.error("Erro ao reenviar email de verificação");
    } finally {
      setSending(false);
    }
  };

  if (emailVerificado === true) {
    return (
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-green-500/10 flex items-center justify-center">
          <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
        </div>
        <div>
          <p className="font-medium text-foreground">Email verificado</p>
          <p className="text-xs text-muted-foreground">O endereço de email da conta está confirmado</p>
        </div>
      </div>
    );
  }

  if (emailVerificado === false) {
    return (
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-amber-500/10 flex items-center justify-center">
            <MailWarning className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          </div>
          <div>
            <p className="font-medium text-foreground">Email não verificado</p>
            <p className="text-xs text-muted-foreground">
              Reenvie o email de verificação para confirmar o endereço
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={handleResend} disabled={sending}>
          {sending ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              A enviar...
            </>
          ) : (
            "Reenviar"
          )}
        </Button>
      </div>
    );
  }

  return null;
}
