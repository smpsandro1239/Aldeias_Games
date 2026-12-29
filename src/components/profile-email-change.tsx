"use client";

import { useCallback, useState } from "react";
import { CheckCircle2, Loader2, Mail } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface EmailChangeErrors {
  passwordAtual?: string;
  novoEmail?: string;
  confirmacao?: string;
}

interface ProfileEmailChangeProps {
  emailAtual: string;
}

export function ProfileEmailChange({ emailAtual }: ProfileEmailChangeProps) {
  const [open, setOpen] = useState(false);
  const [passwordAtual, setPasswordAtual] = useState("");
  const [novoEmail, setNovoEmail] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [errors, setErrors] = useState<EmailChangeErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const resetForm = useCallback(() => {
    setPasswordAtual("");
    setNovoEmail("");
    setConfirmacao("");
    setErrors({});
  }, []);

  const closeForm = useCallback(() => {
    if (submitting) return;
    setOpen(false);
    resetForm();
  }, [resetForm, submitting]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: EmailChangeErrors = {};
    const normalizedEmail = novoEmail.trim().toLowerCase();

    if (!passwordAtual) {
      nextErrors.passwordAtual = "A palavra-passe atual é obrigatória";
    }

    if (!normalizedEmail) {
      nextErrors.novoEmail = "O novo email é obrigatório";
    } else if (!EMAIL_REGEX.test(normalizedEmail)) {
      nextErrors.novoEmail = "Email inválido";
    } else if (normalizedEmail === emailAtual.trim().toLowerCase()) {
      nextErrors.novoEmail = "O novo email deve ser diferente do email atual";
    }

    if (!confirmacao.trim()) {
      nextErrors.confirmacao = "Confirme o novo email";
    } else if (confirmacao.trim().toLowerCase() !== normalizedEmail) {
      nextErrors.confirmacao = "Os emails não coincidem";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    setSuccessMessage("");
    try {
      const response = await apiRequest("/api/users/email/change-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novoEmail: normalizedEmail, passwordAtual }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const message = data?.error || "Erro ao solicitar alteração de email";
        if (response.status === 400 && /palavra-passe atual|password atual/i.test(message)) {
          setErrors({ passwordAtual: message });
        } else if (response.status === 400 || response.status === 409) {
          setErrors({ novoEmail: message });
        } else if (response.status === 503) {
          toast.error(message);
        } else {
          toast.error(message);
        }
        return;
      }

      setSuccessMessage(
        data?.message ||
          "Foi enviado um email de confirmação para o novo endereço. O link expira em 30 minutos."
      );
      setOpen(false);
      resetForm();
    } catch {
      toast.error("Erro ao solicitar alteração de email");
    } finally {
      setSubmitting(false);
    }
  }, [emailAtual, passwordAtual, novoEmail, confirmacao, resetForm]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
            <Mail className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="font-medium text-foreground">Alterar email</p>
            <p className="text-xs text-muted-foreground">
              Alteração em dois passos com confirmação no novo endereço
            </p>
          </div>
        </div>
        {!open && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSuccessMessage("");
              setOpen(true);
            }}
          >
            Alterar email
          </Button>
        )}
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-green-600/30 bg-green-500/10 p-3 text-sm text-green-700 dark:text-green-400"
        >
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <div>
            <p>{successMessage}</p>
            <p className="text-xs mt-1 opacity-80">
              O email só é alterado depois de clicar no link de confirmação enviado para o novo endereço.
            </p>
          </div>
        </div>
      )}

      {open && (
        <form onSubmit={handleSubmit} noValidate className="space-y-4 rounded-xl border border-outline-variant/10 p-4">
          <div className="grid gap-2">
            <Label htmlFor="profile-email-current-password">Palavra-passe atual</Label>
            <Input
              id="profile-email-current-password"
              type="password"
              autoComplete="current-password"
              value={passwordAtual}
              onChange={(e) => {
                setPasswordAtual(e.target.value);
                if (errors.passwordAtual) setErrors((prev) => ({ ...prev, passwordAtual: undefined }));
              }}
              error={Boolean(errors.passwordAtual)}
              aria-describedby={errors.passwordAtual ? "profile-email-current-password-error" : undefined}
              disabled={submitting}
            />
            {errors.passwordAtual && (
              <p id="profile-email-current-password-error" role="alert" className="text-sm text-destructive">
                {errors.passwordAtual}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="profile-new-email">Novo email</Label>
            <Input
              id="profile-new-email"
              type="email"
              autoComplete="email"
              value={novoEmail}
              onChange={(e) => {
                setNovoEmail(e.target.value);
                if (errors.novoEmail) setErrors((prev) => ({ ...prev, novoEmail: undefined }));
              }}
              error={Boolean(errors.novoEmail)}
              aria-describedby={errors.novoEmail ? "profile-new-email-error" : undefined}
              disabled={submitting}
            />
            {errors.novoEmail && (
              <p id="profile-new-email-error" role="alert" className="text-sm text-destructive">
                {errors.novoEmail}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="profile-confirm-email">Confirmar novo email</Label>
            <Input
              id="profile-confirm-email"
              type="email"
              autoComplete="email"
              value={confirmacao}
              onChange={(e) => {
                setConfirmacao(e.target.value);
                if (errors.confirmacao) setErrors((prev) => ({ ...prev, confirmacao: undefined }));
              }}
              error={Boolean(errors.confirmacao)}
              aria-describedby={errors.confirmacao ? "profile-confirm-email-error" : undefined}
              disabled={submitting}
            />
            {errors.confirmacao && (
              <p id="profile-confirm-email-error" role="alert" className="text-sm text-destructive">
                {errors.confirmacao}
              </p>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Enviaremos um link de confirmação para o novo endereço (válido durante 30 minutos) e uma
            notificação para o email atual.
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={closeForm} disabled={submitting} className="w-full sm:w-auto">
              Cancelar
            </Button>
            <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  A enviar...
                </>
              ) : (
                "Enviar email de confirmação"
              )}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
