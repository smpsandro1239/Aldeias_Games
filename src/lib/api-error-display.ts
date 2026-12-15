"use client";

import { toast } from "sonner";

export interface ApiFieldError {
  path: string;
  campo: string;
  mensagem: string;
  inputId: string | null;
}

const FIELD_MAP: Record<string, { campo: string; inputId: string | null }> = {
  "dadosCliente.nome": { campo: "Nome", inputId: "participacao-nome" },
  "dadosCliente.telefone": { campo: "Telefone/Telemóvel", inputId: "participacao-telefone" },
  "dadosCliente.email": { campo: "Email", inputId: "participacao-email" },
  nome: { campo: "Nome", inputId: "participacao-nome" },
  telefone: { campo: "Telefone/Telemóvel", inputId: "participacao-telefone" },
  email: { campo: "Email", inputId: "participacao-email" },
  quantidade: { campo: "Quantidade", inputId: null },
  metodoPagamento: { campo: "Método de pagamento", inputId: null },
  dadosParticipacao: { campo: "Seleção do jogo", inputId: null },
  numerosSelecionados: { campo: "Números selecionados", inputId: null },
  grelhaId: { campo: "Grelha", inputId: null },
  jogoId: { campo: "Jogo", inputId: null },
};

const PARTICIPATION_FIELD_IDS: Record<string, string> = {
  nome: "participacao-nome",
  telefone: "participacao-telefone",
  email: "participacao-email",
};

export const PRIVILEGED_ROLES = ["super_admin", "aldeia_admin"];

function describePath(path: string): { campo: string; inputId: string | null } {
  if (FIELD_MAP[path]) return FIELD_MAP[path];
  const segments = path.split(".").filter(Boolean);
  for (let i = segments.length - 1; i >= 1; i--) {
    const prefix = segments.slice(0, i).join(".");
    if (FIELD_MAP[prefix]) return FIELD_MAP[prefix];
  }
  const last = segments[segments.length - 1];
  if (last && FIELD_MAP[last]) return FIELD_MAP[last];
  return { campo: path || "Dados", inputId: null };
}

interface RawIssue {
  path?: unknown;
  message?: unknown;
  mensagem?: unknown;
}

function normalizeIssues(raw: unknown): Array<{ path: string; mensagem: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ path: string; mensagem: string }> = [];
  for (const item of raw as RawIssue[]) {
    if (!item || typeof item !== "object") continue;
    const path = Array.isArray(item.path)
      ? item.path.map((p) => String(p)).join(".")
      : typeof item.path === "string"
        ? item.path
        : "";
    const mensagem =
      typeof item.mensagem === "string"
        ? item.mensagem
        : typeof item.message === "string"
          ? item.message
          : "";
    if (path || mensagem) out.push({ path, mensagem });
  }
  return out;
}

export function extractFieldErrors(errorData: unknown): ApiFieldError[] {
  if (!errorData || typeof errorData !== "object") return [];
  const data = errorData as Record<string, unknown>;
  const issues = normalizeIssues(data.fieldErrors).length
    ? normalizeIssues(data.fieldErrors)
    : normalizeIssues(data.details);
  return issues.map((issue) => {
    const { campo, inputId } = describePath(issue.path);
    return { path: issue.path, campo, mensagem: issue.mensagem, inputId };
  });
}

export function focusInputById(id: string | null): boolean {
  if (!id || typeof document === "undefined") return false;
  try {
    const el = document.getElementById(id);
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el.getClientRects().length === 0) return false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
    return true;
  } catch {
    return false;
  }
}

export function focusParticipacaoField(field: "nome" | "telefone" | "email"): boolean {
  return focusInputById(PARTICIPATION_FIELD_IDS[field] ?? null);
}

export interface ShowParticipacaoErrorOptions {
  role?: string | null;
  jogoId?: string | null;
  fallback?: string;
}

export function showParticipacaoError(
  errorData: unknown,
  options: ShowParticipacaoErrorOptions = {},
): void {
  const fallback = options.fallback || "Erro ao participar";
  const data =
    errorData && typeof errorData === "object"
      ? (errorData as Record<string, unknown>)
      : null;

  const genericMessage =
    typeof data?.error === "string" && data.error ? data.error : fallback;

  if (data?.code === "PRE_COMMIT_REQUIRED") {
    const jogoId =
      (typeof data.jogoId === "string" && data.jogoId) || options.jogoId || null;
    const canManage = !!options.role && PRIVILEGED_ROLES.includes(options.role);
    toast.error(genericMessage, {
      description: canManage
        ? "Pode diagnosticar e resolver o compromisso deste jogo no painel de administração."
        : undefined,
      duration: 10000,
      action:
        canManage && jogoId
          ? {
              label: "Diagnosticar e resolver",
              onClick: () => {
                window.location.href = `/admindashboard/compromisso?jogoId=${encodeURIComponent(jogoId)}`;
              },
            }
          : undefined,
    });
    return;
  }

  const fields = extractFieldErrors(data);
  if (fields.length > 0) {
    const description = fields
      .map((f) => (f.mensagem ? `${f.campo}: ${f.mensagem}` : f.campo))
      .join(" · ");
    toast.error("Verifique os dados assinalados", {
      description,
      duration: 10000,
    });
    const firstFocusable = fields.find((f) => f.inputId);
    if (firstFocusable) focusInputById(firstFocusable.inputId);
    return;
  }

  toast.error(genericMessage);
}
