// @vitest-environment node
/**
 * Real DB: alteração de password no perfil.
 * Verifica hash real (bcrypt), transacção Prisma (password + revogação de
 * refresh tokens), emissão de nova sessão por cookies httpOnly e AuditLog.
 */
import { describe, beforeAll, afterAll, it, expect } from "vitest";
import { NextRequest } from "next/server";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";

const OLD_PASSWORD = "PasswordAntiga!123";
const NEW_PASSWORD = "PasswordNova!456";

describe("Real DB: POST /api/users/password", () => {
  let prisma: any;
  let auth: any;
  let passwordPOST: any;
  let user: any;
  let accessToken: string;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    auth = await import("@/lib/auth");
    passwordPOST = (await import("@/app/api/users/password/route")).POST;

    user = await prisma.user.create({
      data: {
        nome: "Utilizador Password",
        email: "password-perfil@teste.pt",
        password: await auth.hashPassword(OLD_PASSWORD),
        role: "user",
        emailVerificado: true,
        onboardingCompleted: true,
      },
    });
    accessToken = await auth.generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    await teardownTestDatabase();
  });

  function makeRequest(body: unknown) {
    return new NextRequest("http://localhost:3000/api/users/password", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
        "user-agent": "vitest",
      },
      body: JSON.stringify(body),
    });
  }

  it("password atual errada → 400 sem alterar a password nem revogar sessões", async () => {
    const refreshToken = await auth.generateRefreshToken(user.id);

    const res = await passwordPOST(
      makeRequest({ passwordAtual: "PasswordErrada!999", novaPassword: NEW_PASSWORD })
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Password atual está incorreta");

    const stored = await prisma.user.findUnique({
      where: { id: user.id },
      select: { password: true },
    });
    expect(await auth.verifyPassword(OLD_PASSWORD, stored.password)).toBe(true);
    expect(await auth.validateRefreshToken(refreshToken)).not.toBeNull();
  });

  it("password atual correta → altera, revoga sessões antigas e emite nova sessão", async () => {
    const oldRefreshToken = await auth.generateRefreshToken(user.id);

    const res = await passwordPOST(
      makeRequest({ passwordAtual: OLD_PASSWORD, novaPassword: NEW_PASSWORD })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, message: "Password alterada com sucesso" });
    expect(body.token).toBeUndefined();
    expect(body.refreshToken).toBeUndefined();

    const stored = await prisma.user.findUnique({
      where: { id: user.id },
      select: { password: true },
    });
    expect(stored.password).not.toBe(OLD_PASSWORD);
    expect(await auth.verifyPassword(OLD_PASSWORD, stored.password)).toBe(false);
    expect(await auth.verifyPassword(NEW_PASSWORD, stored.password)).toBe(true);

    expect(await auth.validateRefreshToken(oldRefreshToken)).toBeNull();

    const newAccessToken = res.cookies.get(auth.AUTH_COOKIE_NAME)?.value;
    const newRefreshToken = res.cookies.get(auth.REFRESH_COOKIE_NAME)?.value;
    expect(newAccessToken).toBeTruthy();
    expect(newRefreshToken).toBeTruthy();
    expect(newRefreshToken).not.toBe(oldRefreshToken);
    expect(await auth.validateRefreshToken(newRefreshToken)).not.toBeNull();
    expect(await auth.verifyToken(newAccessToken)).toMatchObject({
      userId: user.id,
      role: "user",
    });

    let audit: any = null;
    for (let attempt = 0; attempt < 20 && !audit; attempt += 1) {
      audit = await prisma.auditLog.findFirst({
        where: { userId: user.id, action: "password_change" },
      });
      if (!audit) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(audit).not.toBeNull();
    expect(audit.resource).toBe("user");
    expect(audit.resourceId).toBe(user.id);
  });
});
