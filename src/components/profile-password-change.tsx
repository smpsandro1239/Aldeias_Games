"use client";

import { useCallback, useState } from "react";
import { Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api-client";
import { passwordSchema } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface PasswordErrors {
  atual?: string;
  nova?: string;
  confirmacao?: string;
}

export function ProfilePasswordChange() {
  const [open, setOpen] = useState(false);
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordAtual, setPasswordAtual] = useState("");
  const [novaPassword, setNovaPassword] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const resetForm = useCallback(() => {
    setPasswordAtual("");
    setNovaPassword("");
    setConfirmacao("");
    setErrors({});
    setShowPasswords(false);
  }, []);

  const closeForm = useCallback(() => {
    if (submitting) return;
    setOpen(false);
    resetForm();
  }, [resetForm, submitting]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: PasswordErrors = {};

    if (!passwordAtual) {
      nextErrors.atual = "A palavra-passe atual é obrigatória";
    }

    if (!novaPassword) {
      nextErrors.nova = "A nova palavra-passe é obrigatória";
    } else {
      const validation = passwordSchema.safeParse(novaPassword);
      if (!validation.success) {
        nextErrors.nova = validation.error.issues[0]?.message || "Palavra-passe inválida";
      } else if (novaPassword === passwordAtual) {
        nextErrors.nova = "A nova palavra-passe deve ser diferente da atual";
      }
    }

    if (!confirmacao || confirmacao !== novaPassword) {
      nextErrors.confirmacao = confirmacao
        ? "As palavras-passe não coincidem"
        : "Confirme a nova palavra-passe";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const response = await apiRequest("/api/users/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passwordAtual, novaPassword }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const message = data?.error || "Erro ao alterar palavra-passe";
        if (response.status === 400 && /atual/i.test(message)) {
          setErrors({ atual: message });
        } else {
          toast.error(message);
        }
        return;
      }

      toast.success(data?.message || "Palavra-passe alterada com sucesso");
      setOpen(false);
      resetForm();
    } catch {
      toast.error("Erro ao alterar palavra-passe");
    } finally {
      setSubmitting(false);
    }
  }, [passwordAtual, novaPassword, confirmacao, resetForm]);

  const inputType = showPasswords ? "text" : "password";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
            <KeyRound className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="font-medium text-foreground">Palavra-passe</p>
            <p className="text-xs text-muted-foreground">
              Altere a palavra-passe da sua conta
            </p>
          </div>
        </div>
        {!open && (
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
            Alterar palavra-passe
          </Button>
        )}
      </div>

      {open && (
        <form onSubmit={handleSubmit} noValidate className="space-y-4 rounded-xl border border-outline-variant/10 p-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowPasswords((prev) => !prev)}
              aria-pressed={showPasswords}
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              {showPasswords ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              {showPasswords ? "Ocultar palavras-passe" : "Mostrar palavras-passe"}
            </button>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="profile-current-password">Palavra-passe atual</Label>
            <Input
              id="profile-current-password"
              type={inputType}
              autoComplete="current-password"
              value={passwordAtual}
              onChange={(e) => {
                setPasswordAtual(e.target.value);
                if (errors.atual) setErrors((prev) => ({ ...prev, atual: undefined }));
              }}
              error={Boolean(errors.atual)}
              aria-describedby={errors.atual ? "profile-current-password-error" : undefined}
              disabled={submitting}
            />
            {errors.atual && (
              <p id="profile-current-password-error" role="alert" className="text-sm text-destructive">
                {errors.atual}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="profile-new-password">Nova palavra-passe</Label>
            <Input
              id="profile-new-password"
              type={inputType}
              autoComplete="new-password"
              value={novaPassword}
              onChange={(e) => {
                setNovaPassword(e.target.value);
                if (errors.nova) setErrors((prev) => ({ ...prev, nova: undefined }));
              }}
              error={Boolean(errors.nova)}
              aria-describedby={errors.nova ? "profile-new-password-error" : "profile-new-password-hint"}
              disabled={submitting}
            />
            <p id="profile-new-password-hint" className="text-xs text-muted-foreground">
              Mínimo 12 caracteres, com maiúscula, minúscula, número e símbolo.
            </p>
            {errors.nova && (
              <p id="profile-new-password-error" role="alert" className="text-sm text-destructive">
                {errors.nova}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="profile-confirm-password">Confirmar nova palavra-passe</Label>
            <Input
              id="profile-confirm-password"
              type={inputType}
              autoComplete="new-password"
              value={confirmacao}
              onChange={(e) => {
                setConfirmacao(e.target.value);
                if (errors.confirmacao) setErrors((prev) => ({ ...prev, confirmacao: undefined }));
              }}
              error={Boolean(errors.confirmacao)}
              aria-describedby={errors.confirmacao ? "profile-confirm-password-error" : undefined}
              disabled={submitting}
            />
            {errors.confirmacao && (
              <p id="profile-confirm-password-error" role="alert" className="text-sm text-destructive">
                {errors.confirmacao}
              </p>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Ao alterar a palavra-passe, as outras sessões ativas são terminadas.
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={closeForm} disabled={submitting} className="w-full sm:w-auto">
              Cancelar
            </Button>
            <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  A guardar...
                </>
              ) : (
                "Guardar palavra-passe"
              )}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
