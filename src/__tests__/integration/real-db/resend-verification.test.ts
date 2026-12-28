// @vitest-environment node
/**
 * Real DB: reenvio de verificação de email.
 * Verifica reutilização da tabela PasswordReset (purpose email_verification),
 * hash SHA-256, expiração 30 min, invalidação de tokens anteriores, envio de
 * email, rate limit 1/5min, AuditLog verification_resent e verificação efetiva.
 */
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import crypto from "crypto";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";

const { sendEmailMock } = vi.hoisted(() => ({
  sendEmailMock: vi.fn(
    async (_options: { to: string; subject: string; html: string }) => true
  ),
}));
vi.mock("@/lib/email", () => ({ sendEmail: sendEmailMock }));

const PASSWORD = "PasswordAtual!123";

describe("Real DB: reenvio de verificação de email", () => {
  let prisma: any;
  let auth: any;
  let resendPOST: any;
  let verifyEmailPOST: any;
  let user: any;
  let accessToken: string;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    auth = await import("@/lib/auth");
    resendPOST = (await import("@/app/api/auth/resend-verification/route")).POST;
    verifyEmailPOST = (await import("@/app/api/auth/verify-email/route")).POST;
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    await teardownTestDatabase();
  });

  function makeRequest(path: string, bearer?: string) {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "user-agent": "vitest",
    };
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    return new NextRequest(`http://localhost:3000${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
  }

  function hashToken(token: string) {
    return crypto.createHash("sha256").update(token).digest("hex");
  }

  async function waitForAudit(userId: string, action: string) {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const audit = await prisma.auditLog.findFirst({
        where: { userId, action },
      });
      if (audit) return audit;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  }

  async function createUser(email: string, nome: string, emailVerificado: boolean) {
    const created = await prisma.user.create({
      data: {
        nome,
        email,
        password: await auth.hashPassword(PASSWORD),
        role: "user",
        emailVerificado,
        onboardingCompleted: true,
      },
    });
    const token = await auth.generateToken({
      userId: created.id,
      email: created.email,
      role: created.role,
    });
    return { user: created, token };
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    sendEmailMock.mockResolvedValue(true);

    await prisma.passwordReset.deleteMany({});
    await prisma.refreshToken.deleteMany({});
    await prisma.auditLog.deleteMany({});
    await prisma.rateLimit.deleteMany({});
    await prisma.user.deleteMany({});

    const created = await createUser("verificar@teste.pt", "Ana Verificar", false);
    user = created.user;
    accessToken = created.token;
  });

  it("sucesso: token email_verification 30min, invalida anteriores, envia email, audita e permite verificar", async () => {
    const previous = await prisma.passwordReset.create({
      data: {
        userId: user.id,
        token: hashToken("b".repeat(64)),
        purpose: "email_verification",
        expires: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const otherPurpose = await prisma.passwordReset.create({
      data: {
        userId: user.id,
        token: hashToken("c".repeat(64)),
        purpose: "password_reset",
        expires: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const before = Date.now();
    const res = await resendPOST(makeRequest("/api/auth/resend-verification", accessToken));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: true });

    const oldToken = await prisma.passwordReset.findUnique({ where: { id: previous.id } });
    expect(oldToken.used).toBe(true);
    const untouched = await prisma.passwordReset.findUnique({ where: { id: otherPurpose.id } });
    expect(untouched.used).toBe(false);

    const tokens = await prisma.passwordReset.findMany({
      where: { userId: user.id, purpose: "email_verification", used: false },
    });
    expect(tokens).toHaveLength(1);
    expect(tokens[0].token).toMatch(/^[a-f0-9]{64}$/);
    expect(tokens[0].expires.getTime() - before).toBeGreaterThanOrEqual(30 * 60 * 1000 - 1000);
    expect(tokens[0].expires.getTime() - before).toBeLessThanOrEqual(30 * 60 * 1000 + 5000);

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const email = sendEmailMock.mock.calls[0][0];
    expect(email.to).toBe("verificar@teste.pt");
    const linkMatch = email.html.match(/\/auth\/verify-email\?token=([a-f0-9]+)/);
    expect(linkMatch).not.toBeNull();
    const rawToken = linkMatch![1];
    expect(rawToken).not.toBe(tokens[0].token);
    expect(hashToken(rawToken)).toBe(tokens[0].token);

    const audit = await waitForAudit(user.id, "verification_resent");
    expect(audit).not.toBeNull();
    expect(audit.resource).toBe("user");
    expect(audit.resourceId).toBe(user.id);

    const verifyRes = await verifyEmailPOST(
      new NextRequest("http://localhost:3000/api/auth/verify-email", {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "vitest" },
        body: JSON.stringify({ token: rawToken }),
      })
    );
    expect(verifyRes.status).toBe(200);
    const updated = await prisma.user.findUnique({ where: { id: user.id } });
    expect(updated.emailVerificado).toBe(true);
    const consumed = await prisma.passwordReset.findUnique({ where: { id: tokens[0].id } });
    expect(consumed.used).toBe(true);
  });

  it("email já verificado → 400 sem criar token nem enviar email", async () => {
    const verified = await createUser("verificado@teste.pt", "Já Verificado", true);
    const res = await resendPOST(makeRequest("/api/auth/resend-verification", verified.token));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Email já verificado" });
    expect(await prisma.passwordReset.count({ where: { userId: verified.user.id } })).toBe(0);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("rate limit 1 pedido por 5 minutos → segundo pedido devolve 429", async () => {
    const first = await resendPOST(makeRequest("/api/auth/resend-verification", accessToken));
    expect(first.status).toBe(200);

    const second = await resendPOST(makeRequest("/api/auth/resend-verification", accessToken));
    expect(second.status).toBe(429);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);

    const other = await createUser("outro.reenvio@teste.pt", "Outro Reenvio", false);
    const otherRes = await resendPOST(makeRequest("/api/auth/resend-verification", other.token));
    expect(otherRes.status).toBe(200);
  });

  it("sem autenticação → 401", async () => {
    const res = await resendPOST(makeRequest("/api/auth/resend-verification"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});
