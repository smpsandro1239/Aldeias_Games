// @vitest-environment node
/**
 * Real DB: alteração de email em dois passos.
 * Verifica normalização, disponibilidade case-insensitive, hash do token,
 * expiração, ownership, confirmação atómica, emailVerificado=false,
 * revogação de refresh tokens e AuditLog.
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
const OLD_EMAIL = "email.atual@teste.pt";
const NEW_EMAIL = "email.novo@teste.pt";

describe("Real DB: alteração de email em dois passos", () => {
  let prisma: any;
  let auth: any;
  let requestPOST: any;
  let confirmPOST: any;
  let user: any;
  let accessToken: string;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    auth = await import("@/lib/auth");
    requestPOST = (await import("@/app/api/users/email/change-request/route")).POST;
    confirmPOST = (await import("@/app/api/users/email/confirm/route")).POST;
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    await teardownTestDatabase();
  });

  async function createUser(email: string, nome = "Utilizador Email") {
    const created = await prisma.user.create({
      data: {
        nome,
        email,
        password: await auth.hashPassword(PASSWORD),
        role: "user",
        emailVerificado: true,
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

  function makeRequest(path: string, body: unknown, bearer: string) {
    return new NextRequest(`http://localhost:3000${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${bearer}`,
        "user-agent": "vitest",
      },
      body: JSON.stringify(body),
    });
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

  function hashToken(token: string) {
    return crypto.createHash("sha256").update(token).digest("hex");
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    sendEmailMock.mockResolvedValue(true);

    await prisma.emailChangeToken.deleteMany({});
    await prisma.refreshToken.deleteMany({});
    await prisma.auditLog.deleteMany({});
    await prisma.rateLimit.deleteMany({});
    await prisma.user.deleteMany({});

    const created = await createUser(OLD_EMAIL);
    user = created.user;
    accessToken = created.token;
  });

  it("password atual errada → 400 sem criar token nem enviar emails", async () => {
    const res = await requestPOST(
      makeRequest(
        "/api/users/email/change-request",
        { novoEmail: NEW_EMAIL, passwordAtual: "PasswordErrada!999" },
        accessToken
      )
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Password atual está incorreta" });
    expect(await prisma.emailChangeToken.count()).toBe(0);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("email já existente (case-insensitive) → 409", async () => {
    await createUser("Legado.Maiusculas@Teste.PT", "Outro");

    const res = await requestPOST(
      makeRequest(
        "/api/users/email/change-request",
        { novoEmail: "legado.maiusculas@teste.pt", passwordAtual: PASSWORD },
        accessToken
      )
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Este email já está em uso" });
    expect(await prisma.emailChangeToken.count()).toBe(0);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("pedido + confirmação: atualiza email, marca não verificado, revoga sessões e audita", async () => {
    const requestRes = await requestPOST(
      makeRequest(
        "/api/users/email/change-request",
        { novoEmail: "  Email.Novo@Teste.PT ", passwordAtual: PASSWORD },
        accessToken
      )
    );
    expect(requestRes.status).toBe(200);
    const requestBody = await requestRes.json();
    expect(requestBody.success).toBe(true);
    expect(requestBody.token).toBeUndefined();

    const tokens = await prisma.emailChangeToken.findMany({ where: { userId: user.id } });
    expect(tokens).toHaveLength(1);
    expect(tokens[0].novoEmail).toBe(NEW_EMAIL);
    expect(tokens[0].usedAt).toBeNull();
    expect(tokens[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 60 * 1000);
    expect(tokens[0].expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60 * 1000 + 5000);

    expect(sendEmailMock).toHaveBeenCalledTimes(2);
    const confirmEmail = sendEmailMock.mock.calls[0][0];
    const notifyEmail = sendEmailMock.mock.calls[1][0];
    expect(confirmEmail.to).toBe(NEW_EMAIL);
    expect(notifyEmail.to).toBe(OLD_EMAIL);

    const linkMatch = confirmEmail.html.match(/token=([a-f0-9]+)/);
    expect(linkMatch).not.toBeNull();
    const rawToken = linkMatch![1];
    expect(rawToken).not.toBe(tokens[0].tokenHash);
    expect(hashToken(rawToken)).toBe(tokens[0].tokenHash);

    const beforeConfirm = await prisma.user.findUnique({ where: { id: user.id } });
    expect(beforeConfirm.email).toBe(OLD_EMAIL);

    const requestAudit = await waitForAudit(user.id, "email_change_requested");
    expect(requestAudit).not.toBeNull();
    expect(requestAudit.resource).toBe("user");
    expect(requestAudit.resourceId).toBe(user.id);

    const refreshToken = await auth.generateRefreshToken(user.id);
    expect(await auth.validateRefreshToken(refreshToken)).not.toBeNull();

    const confirmRes = await confirmPOST(
      makeRequest("/api/users/email/confirm", { token: rawToken }, accessToken)
    );
    expect(confirmRes.status).toBe(200);
    const confirmBody = await confirmRes.json();
    expect(confirmBody).toMatchObject({
      success: true,
      message: "Email alterado com sucesso",
      email: NEW_EMAIL,
      emailVerificado: false,
    });
    expect(confirmBody.token).toBeUndefined();

    const updated = await prisma.user.findUnique({ where: { id: user.id } });
    expect(updated.email).toBe(NEW_EMAIL);
    expect(updated.emailVerificado).toBe(false);

    const usedToken = await prisma.emailChangeToken.findUnique({
      where: { id: tokens[0].id },
    });
    expect(usedToken.usedAt).not.toBeNull();

    expect(await auth.validateRefreshToken(refreshToken)).toBeNull();
    const storedRefresh = await prisma.refreshToken.findFirst({ where: { userId: user.id } });
    expect(storedRefresh.revoked).toBe(true);

    const changeAudit = await waitForAudit(user.id, "email_changed");
    expect(changeAudit).not.toBeNull();
    expect(changeAudit.resource).toBe("user");
    expect(changeAudit.resourceId).toBe(user.id);

    const replay = await confirmPOST(
      makeRequest("/api/users/email/confirm", { token: rawToken }, accessToken)
    );
    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({ error: "Token já foi utilizado" });
  });

  it("token de outro utilizador → 403 sem alterações", async () => {
    const other = await createUser("outro.utilizador@teste.pt", "Outro");

    const requestRes = await requestPOST(
      makeRequest(
        "/api/users/email/change-request",
        { novoEmail: NEW_EMAIL, passwordAtual: PASSWORD },
        accessToken
      )
    );
    expect(requestRes.status).toBe(200);
    const stored = await prisma.emailChangeToken.findFirst({ where: { userId: user.id } });
    const rawToken = sendEmailMock.mock.calls[0][0].html.match(/token=([a-f0-9]+)/)![1];

    const res = await confirmPOST(
      makeRequest("/api/users/email/confirm", { token: rawToken }, other.token)
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Token não pertence a este utilizador" });

    const target = await prisma.user.findUnique({ where: { id: user.id } });
    expect(target.email).toBe(OLD_EMAIL);
    const untouched = await prisma.emailChangeToken.findUnique({ where: { id: stored.id } });
    expect(untouched.usedAt).toBeNull();
  });

  it("token expirado → 400 sem alterar email", async () => {
    const rawToken = "b".repeat(64);
    await prisma.emailChangeToken.create({
      data: {
        userId: user.id,
        novoEmail: NEW_EMAIL,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const res = await confirmPOST(
      makeRequest("/api/users/email/confirm", { token: rawToken }, accessToken)
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Token expirou" });

    const target = await prisma.user.findUnique({ where: { id: user.id } });
    expect(target.email).toBe(OLD_EMAIL);
    expect(target.emailVerificado).toBe(true);
  });

  it("email entretanto ocupado na confirmação → 409 e rollback do claim", async () => {
    await createUser("ocupado@teste.pt", "Ocupado");
    const rawToken = "c".repeat(64);
    const stored = await prisma.emailChangeToken.create({
      data: {
        userId: user.id,
        novoEmail: "ocupado@teste.pt",
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    const res = await confirmPOST(
      makeRequest("/api/users/email/confirm", { token: rawToken }, accessToken)
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Este email já está em uso" });

    const target = await prisma.user.findUnique({ where: { id: user.id } });
    expect(target.email).toBe(OLD_EMAIL);
    const tokenAfter = await prisma.emailChangeToken.findUnique({ where: { id: stored.id } });
    expect(tokenAfter.usedAt).toBeNull();
  });

  it("limite de 3 pedidos por hora por utilizador → 429 no quarto", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await requestPOST(
        makeRequest(
          "/api/users/email/change-request",
          { novoEmail: NEW_EMAIL, passwordAtual: "PasswordErrada!999" },
          accessToken
        )
      );
      expect(res.status).toBe(400);
    }

    const blocked = await requestPOST(
      makeRequest(
        "/api/users/email/change-request",
        { novoEmail: NEW_EMAIL, passwordAtual: PASSWORD },
        accessToken
      )
    );
    expect(blocked.status).toBe(429);

    const other = await createUser("outro.limite@teste.pt", "Outro Limite");
    const otherRes = await requestPOST(
      makeRequest(
        "/api/users/email/change-request",
        { novoEmail: "outro.novo@teste.pt", passwordAtual: "PasswordErrada!999" },
        other.token
      )
    );
    expect(otherRes.status).toBe(400);
  });
});
