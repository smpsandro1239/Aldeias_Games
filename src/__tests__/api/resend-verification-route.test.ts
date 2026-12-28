// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import crypto from "crypto";

const h = vi.hoisted(() => {
  const tx = {
    passwordReset: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "prt-1",
        ...data,
      })),
    },
  };

  const prisma = {
    passwordReset: {
      delete: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };

  return { tx, prisma };
});

vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: vi.fn(),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(),
  createRateLimitResponse: vi.fn((resetTime: number) =>
    new Response(
      JSON.stringify({ error: "Muitas requisições. Tente novamente mais tarde." }),
      {
        status: 429,
        headers: {
          "content-type": "application/json",
          "X-RateLimit-Retry-After": String(Math.max(0, Math.ceil((resetTime - Date.now()) / 1000))),
        },
      }
    )
  ),
  rateLimitConfigs: {
    resendVerification: { maxRequests: 1, windowMs: 5 * 60 * 1000 },
  },
}));
vi.mock("@/lib/audit", () => ({
  logCRUD: vi.fn(),
  getClientIP: vi.fn(() => "127.0.0.1"),
}));

import { getFullUserFromRequest } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { checkRateLimit } from "@/lib/rate-limit";
import { logCRUD } from "@/lib/audit";
import { POST } from "@/app/api/auth/resend-verification/route";

function makeRequest() {
  return new NextRequest("http://localhost:3000/api/auth/resend-verification", {
    method: "POST",
    headers: { "user-agent": "vitest" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getFullUserFromRequest).mockResolvedValue({
    id: "user-1",
    nome: "Ana Teste",
    email: "ana@teste.pt",
    role: "user",
    emailVerificado: false,
  } as never);
  vi.mocked(checkRateLimit).mockResolvedValue({
    allowed: true,
    remaining: 0,
    resetTime: Date.now() + 5 * 60 * 1000,
  });
  vi.mocked(sendEmail).mockResolvedValue(true);
});

describe("POST /api/auth/resend-verification", () => {
  it("sem autenticação → 401 sem rate limit nem token", async () => {
    vi.mocked(getFullUserFromRequest).mockResolvedValueOnce(null);

    const res = await POST(makeRequest());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
    expect(checkRateLimit).not.toHaveBeenCalled();
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("rate limit 1/5min por utilizador → 429 sem criar token nem enviar email", async () => {
    vi.mocked(checkRateLimit).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetTime: Date.now() + 2 * 60 * 1000,
    });

    const res = await POST(makeRequest());

    expect(res.status).toBe(429);
    expect(checkRateLimit).toHaveBeenCalledWith(
      "resend-verification:user-1",
      expect.objectContaining({ maxRequests: 1, windowMs: 5 * 60 * 1000 })
    );
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(logCRUD).not.toHaveBeenCalled();
  });

  it("email já verificado → 400 sem criar token nem enviar email", async () => {
    vi.mocked(getFullUserFromRequest).mockResolvedValueOnce({
      id: "user-1",
      nome: "Ana Teste",
      email: "ana@teste.pt",
      role: "user",
      emailVerificado: true,
    } as never);

    const res = await POST(makeRequest());

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Email já verificado" });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(logCRUD).not.toHaveBeenCalled();
  });

  it("sucesso: gera token 32 bytes hash SHA-256 válido 30 min, invalida anteriores, envia email e audita", async () => {
    const before = Date.now();
    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: true });

    expect(h.tx.passwordReset.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", used: false, purpose: "email_verification" },
      data: { used: true },
    });

    const created = h.tx.passwordReset.create.mock.calls[0][0].data as {
      userId: string;
      token: string;
      purpose: string;
      expires: Date;
    };
    expect(created.userId).toBe("user-1");
    expect(created.purpose).toBe("email_verification");
    expect(created.token).toMatch(/^[a-f0-9]{64}$/);
    expect(created.expires.getTime() - before).toBeGreaterThanOrEqual(30 * 60 * 1000 - 1000);
    expect(created.expires.getTime() - before).toBeLessThanOrEqual(30 * 60 * 1000 + 5000);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const email = vi.mocked(sendEmail).mock.calls[0][0];
    expect(email.to).toBe("ana@teste.pt");
    expect(email.subject).toContain("Verificação de Email");
    expect(email.html).toContain("30 minutos");

    const linkMatch = email.html.match(/\/auth\/verify-email\?token=([a-f0-9]+)/);
    expect(linkMatch).not.toBeNull();
    const rawToken = linkMatch![1];
    expect(rawToken).not.toBe(created.token);
    expect(rawToken).toMatch(/^[a-f0-9]{64}$/);
    expect(crypto.createHash("sha256").update(rawToken).digest("hex")).toBe(created.token);

    expect(logCRUD).toHaveBeenCalledWith(
      "user-1",
      "verification_resent",
      "user",
      "user-1",
      null,
      "127.0.0.1",
      "vitest"
    );
  });

  it("falha no envio do email → 503, remove token novo e não audita", async () => {
    vi.mocked(sendEmail).mockResolvedValueOnce(false);

    const res = await POST(makeRequest());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: "Não foi possível enviar o email de verificação. Tente novamente mais tarde.",
    });
    expect(h.prisma.passwordReset.delete).toHaveBeenCalledWith({
      where: { id: "prt-1" },
    });
    expect(logCRUD).not.toHaveBeenCalled();
  });
});
