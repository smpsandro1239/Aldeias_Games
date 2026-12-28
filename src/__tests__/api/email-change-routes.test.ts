// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import crypto from "crypto";

type TokenRecord = {
  id: string;
  userId: string;
  novoEmail: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
};

const h = vi.hoisted(() => {
  const state = {
    user: {
      id: "user-1",
      nome: "Ana Teste",
      email: "atual@teste.pt",
      password: "hashed-current-password",
    },
    tokenRecord: null as TokenRecord | null,
    conflict: false,
    claimCount: 1,
  };

  const tx = {
    emailChangeToken: {
      deleteMany: vi.fn(async () => ({ count: 1 })),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "ect-1",
        ...data,
      })),
      updateMany: vi.fn(async () => ({ count: state.claimCount })),
    },
    user: {
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...state.user,
        ...data,
      })),
    },
    refreshToken: {
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    $queryRaw: vi.fn(async () => (state.conflict ? [{ id: "other-user" }] : [])),
  };

  const prisma = {
    user: {
      findUnique: vi.fn(async () => state.user),
    },
    emailChangeToken: {
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) =>
        state.tokenRecord && state.tokenRecord.tokenHash === where.tokenHash
          ? state.tokenRecord
          : null
      ),
      delete: vi.fn(async () => ({})),
    },
    $queryRaw: vi.fn(async () => (state.conflict ? [{ id: "other-user" }] : [])),
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };

  return { state, tx, prisma };
});

vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: vi.fn(),
  verifyPassword: vi.fn(),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(),
  createRateLimitResponse: vi.fn((resetTime: number) =>
    new Response(
      JSON.stringify({ error: "Demasiadas tentativas. Tente novamente mais tarde." }),
      {
        status: 429,
        headers: {
          "content-type": "application/json",
          "X-RateLimit-Reset": String(Math.ceil(resetTime / 1000)),
        },
      }
    )
  ),
  rateLimitConfigs: {
    emailChange: { maxRequests: 3, windowMs: 60 * 60 * 1000 },
    emailChangeConfirm: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
  },
}));
vi.mock("@/lib/audit", () => ({
  logCRUD: vi.fn(),
  getClientIP: vi.fn(() => "127.0.0.1"),
}));

import { getFullUserFromRequest, verifyPassword } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { checkRateLimit } from "@/lib/rate-limit";
import { logCRUD } from "@/lib/audit";
import { POST as changeRequestPOST } from "@/app/api/users/email/change-request/route";
import { POST as confirmPOST } from "@/app/api/users/email/confirm/route";

const RAW_TOKEN = "a".repeat(64);
const TOKEN_HASH = crypto.createHash("sha256").update(RAW_TOKEN).digest("hex");

function setTokenRecord(overrides: Partial<TokenRecord> = {}) {
  h.state.tokenRecord = {
    id: "ect-1",
    userId: "user-1",
    novoEmail: "novo@teste.pt",
    tokenHash: TOKEN_HASH,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    usedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function req(path: string, body?: unknown, rawBody?: string) {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "vitest" },
    body: rawBody ?? JSON.stringify(body ?? {}),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.state.user = {
    id: "user-1",
    nome: "Ana Teste",
    email: "atual@teste.pt",
    password: "hashed-current-password",
  };
  h.state.tokenRecord = null;
  h.state.conflict = false;
  h.state.claimCount = 1;

  vi.mocked(getFullUserFromRequest).mockResolvedValue({
    id: "user-1",
    email: "atual@teste.pt",
    role: "user",
  } as never);
  vi.mocked(verifyPassword).mockResolvedValue(true);
  vi.mocked(sendEmail).mockResolvedValue(true);
  vi.mocked(checkRateLimit).mockResolvedValue({
    allowed: true,
    remaining: 2,
    resetTime: Date.now() + 60_000,
  });
});

describe("POST /api/users/email/change-request", () => {
  it("sem autenticação → 401", async () => {
    vi.mocked(getFullUserFromRequest).mockResolvedValueOnce(null);

    const res = await changeRequestPOST(
      req("/api/users/email/change-request", {
        novoEmail: "novo@exemplo.pt",
        passwordAtual: "Password!123",
      })
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
    expect(checkRateLimit).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("rate limit por utilizador → 429 sem criar token", async () => {
    vi.mocked(checkRateLimit).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetTime: Date.now() + 30_000,
    });

    const res = await changeRequestPOST(
      req("/api/users/email/change-request", {
        novoEmail: "novo@exemplo.pt",
        passwordAtual: "Password!123",
      })
    );

    expect(res.status).toBe(429);
    expect(checkRateLimit).toHaveBeenCalledWith(
      "email-change:user-1",
      expect.objectContaining({ maxRequests: 3 })
    );
    expect(h.prisma.user.findUnique).not.toHaveBeenCalled();
    expect(h.tx.emailChangeToken.create).not.toHaveBeenCalled();
  });

  it("JSON inválido → 400", async () => {
    const res = await changeRequestPOST(
      req("/api/users/email/change-request", undefined, "{")
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Pedido inválido" });
  });

  it("email inválido → 400", async () => {
    const res = await changeRequestPOST(
      req("/api/users/email/change-request", {
        novoEmail: "nao-e-um-email",
        passwordAtual: "Password!123",
      })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Email inválido" });
    expect(verifyPassword).not.toHaveBeenCalled();
  });

  it("password atual em falta → 400", async () => {
    const res = await changeRequestPOST(
      req("/api/users/email/change-request", { novoEmail: "novo@exemplo.pt" })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Password atual é obrigatória" });
  });

  it("password atual errada → 400 sem criar token", async () => {
    vi.mocked(verifyPassword).mockResolvedValueOnce(false);

    const res = await changeRequestPOST(
      req("/api/users/email/change-request", {
        novoEmail: "novo@exemplo.pt",
        passwordAtual: "Errada!123",
      })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Password atual está incorreta" });
    expect(h.tx.emailChangeToken.create).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("novo email igual ao atual (case-insensitive) → 400", async () => {
    const res = await changeRequestPOST(
      req("/api/users/email/change-request", {
        novoEmail: "ATUAL@teste.pt",
        passwordAtual: "Password!123",
      })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "O novo email deve ser diferente do email atual",
    });
    expect(h.prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("email já em uso (pesquisa case-insensitive) → 409 e email normalizado", async () => {
    h.state.conflict = true;

    const res = await changeRequestPOST(
      req("/api/users/email/change-request", {
        novoEmail: "  Novo@Exemplo.PT ",
        passwordAtual: "Password!123",
      })
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Este email já está em uso" });
    expect(h.prisma.$queryRaw.mock.calls[0][1]).toBe("novo@exemplo.pt");
    expect(h.tx.emailChangeToken.create).not.toHaveBeenCalled();
  });

  it("sucesso: guarda apenas hash, expira em 30min, invalida anteriores e envia 2 emails", async () => {
    const before = Date.now();
    const res = await changeRequestPOST(
      req("/api/users/email/change-request", {
        novoEmail: "  Novo@Exemplo.PT ",
        passwordAtual: "Password!123",
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, message: expect.any(String) });
    expect(body.token).toBeUndefined();

    expect(h.tx.emailChangeToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1", usedAt: null },
    });

    const created = h.tx.emailChangeToken.create.mock.calls[0][0].data as {
      userId: string;
      novoEmail: string;
      tokenHash: string;
      expiresAt: Date;
    };
    expect(created.userId).toBe("user-1");
    expect(created.novoEmail).toBe("novo@exemplo.pt");
    expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(created.expiresAt.getTime() - before).toBeGreaterThanOrEqual(30 * 60 * 1000 - 1000);
    expect(created.expiresAt.getTime() - before).toBeLessThanOrEqual(30 * 60 * 1000 + 5000);

    expect(sendEmail).toHaveBeenCalledTimes(2);
    const first = vi.mocked(sendEmail).mock.calls[0][0];
    const second = vi.mocked(sendEmail).mock.calls[1][0];
    expect(first.to).toBe("novo@exemplo.pt");
    expect(second.to).toBe("atual@teste.pt");

    const linkMatch = first.html.match(/token=([a-f0-9]+)/);
    expect(linkMatch).not.toBeNull();
    const rawToken = linkMatch![1];
    expect(rawToken).not.toBe(created.tokenHash);
    expect(crypto.createHash("sha256").update(rawToken).digest("hex")).toBe(
      created.tokenHash
    );

    expect(logCRUD).toHaveBeenCalledWith(
      "user-1",
      "email_change_requested",
      "user",
      "user-1",
      { novoEmail: "novo@exemplo.pt" },
      "127.0.0.1",
      "vitest"
    );
  });

  it("falha ao enviar email de confirmação → 503 e remove token", async () => {
    vi.mocked(sendEmail).mockResolvedValueOnce(false);

    const res = await changeRequestPOST(
      req("/api/users/email/change-request", {
        novoEmail: "novo@exemplo.pt",
        passwordAtual: "Password!123",
      })
    );

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: "Não foi possível enviar o email de confirmação. Tente novamente mais tarde.",
    });
    expect(h.prisma.emailChangeToken.delete).toHaveBeenCalledWith({
      where: { id: "ect-1" },
    });
    expect(logCRUD).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/users/email/confirm", () => {
  it("sem autenticação → 401", async () => {
    vi.mocked(getFullUserFromRequest).mockResolvedValueOnce(null);
    setTokenRecord();

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rate limit por utilizador → 429", async () => {
    setTokenRecord();
    vi.mocked(checkRateLimit).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetTime: Date.now() + 30_000,
    });

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(429);
    expect(checkRateLimit).toHaveBeenCalledWith(
      "email-change-confirm:user-1",
      expect.objectContaining({ maxRequests: 10 })
    );
    expect(h.prisma.emailChangeToken.findUnique).not.toHaveBeenCalled();
  });

  it("JSON inválido → 400", async () => {
    const res = await confirmPOST(req("/api/users/email/confirm", undefined, "{"));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Pedido inválido" });
  });

  it("token em falta → 400", async () => {
    const res = await confirmPOST(req("/api/users/email/confirm", {}));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Token é obrigatório" });
    expect(h.prisma.emailChangeToken.findUnique).not.toHaveBeenCalled();
  });

  it("token desconhecido → 400", async () => {
    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Token inválido" });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("token de outro utilizador → 403", async () => {
    setTokenRecord({ userId: "outro-user" });

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Token não pertence a este utilizador" });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(logCRUD).not.toHaveBeenCalled();
  });

  it("token já utilizado → 400", async () => {
    setTokenRecord({ usedAt: new Date() });

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Token já foi utilizado" });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("token expirado → 400", async () => {
    setTokenRecord({ expiresAt: new Date(Date.now() - 1000) });

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Token expirou" });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("email entretanto usado por outro utilizador → 409 sem alterar", async () => {
    setTokenRecord();
    h.state.conflict = true;

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Este email já está em uso" });
    expect(h.tx.user.update).not.toHaveBeenCalled();
    expect(h.tx.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(logCRUD).not.toHaveBeenCalled();
  });

  it("claim concorrente perdido → 409 sem alterar", async () => {
    setTokenRecord();
    h.state.claimCount = 0;

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Token já utilizado ou expirado" });
    expect(h.tx.user.update).not.toHaveBeenCalled();
    expect(logCRUD).not.toHaveBeenCalled();
  });

  it("violação de unicidade (P2002) → 409", async () => {
    setTokenRecord();
    h.tx.user.update.mockRejectedValueOnce(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" })
    );

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Este email já está em uso" });
  });

  it("sucesso: altera email, marca não verificado, revoga refresh tokens e audita", async () => {
    setTokenRecord();
    const before = Date.now();

    const res = await confirmPOST(req("/api/users/email/confirm", { token: RAW_TOKEN }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      success: true,
      email: "novo@teste.pt",
      emailVerificado: false,
    });
    expect(body.token).toBeUndefined();

    expect(h.prisma.emailChangeToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: TOKEN_HASH },
    });
    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1);

    const claimCall = h.tx.emailChangeToken.updateMany.mock.calls[0][0];
    expect(claimCall).toMatchObject({
      where: {
        id: "ect-1",
        userId: "user-1",
        usedAt: null,
        expiresAt: { gt: expect.any(Date) },
      },
      data: { usedAt: expect.any(Date) },
    });
    expect((claimCall.data.usedAt as Date).getTime()).toBeGreaterThanOrEqual(before - 1000);

    expect(h.tx.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { email: "novo@teste.pt", emailVerificado: false },
    });
    expect(h.tx.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", revoked: false },
      data: { revoked: true },
    });

    const otherTokensCall = h.tx.emailChangeToken.updateMany.mock.calls[1][0];
    expect(otherTokensCall).toMatchObject({
      where: { userId: "user-1", usedAt: null },
      data: { usedAt: expect.any(Date) },
    });

    expect(logCRUD).toHaveBeenCalledWith(
      "user-1",
      "email_changed",
      "user",
      "user-1",
      { emailAnterior: "atual@teste.pt", emailNovo: "novo@teste.pt" },
      "127.0.0.1",
      "vitest"
    );
  });
});
