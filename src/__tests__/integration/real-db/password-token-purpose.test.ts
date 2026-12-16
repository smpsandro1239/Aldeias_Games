// @vitest-environment node
/**
 * A01-013 (real DB) — finalidade diferenciada dos tokens em PasswordReset.
 *
 * Antes desta correcção, o mesmo modelo servia verificação de email e
 * recuperação de password sem distinção: um token de verificação (24h)
 * podia ser usado em reset-password/confirm para trocar a password, e um
 * token de reset (15m) podia ser usado em verify-email para verificar o
 * email e receber uma sessão. Agora cada endpoint só aceita a sua
 * finalidade (`purpose`), na leitura e no claim atómico.
 */
import { describe, beforeAll, afterAll, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { createHash, randomBytes } from "crypto";
import { compare } from "bcryptjs";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

describe("Real DB: finalidade dos tokens de recuperação/verificação", () => {
  let prisma: any;
  let verifyEmailPOST: any;
  let resetConfirmPOST: any;
  let user: any;

  const req = (body: unknown, path = "/api/auth/verify-email") =>
    new NextRequest(`http://localhost:3000${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "vitest" },
      body: JSON.stringify(body),
    });

  async function createToken(purpose: string, expiresInMs = 15 * 60 * 1000) {
    const raw = randomBytes(32).toString("hex");
    const row = await prisma.passwordReset.create({
      data: {
        userId: user.id,
        token: sha256(raw),
        purpose,
        expires: new Date(Date.now() + expiresInMs),
      },
    });
    return { raw, row };
  }

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    verifyEmailPOST = (await import("@/app/api/auth/verify-email/route")).POST;
    resetConfirmPOST = (
      await import("@/app/api/auth/reset-password/confirm/route")
    ).POST;

    const aldeia = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Purpose",
        slug: "aldeia-purpose",
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: "purpose@aldeia.pt",
        morada: "Rua Seg, 1",
      },
    });

    user = await prisma.user.create({
      data: {
        nome: "Utilizador Purpose",
        email: "purpose@teste.pt",
        password: "$2b$12$condensedhashfortestonlyxx",
        telefone: "912345678",
        role: "user",
        aldeiaId: aldeia.id,
        emailVerificado: false,
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    await teardownTestDatabase();
  });

  it("token de verificação de email NÃO redefine a password (400, intacto)", async () => {
    const { raw, row } = await createToken("email_verification", 24 * 60 * 60 * 1000);

    const res = await resetConfirmPOST(
      req({ token: raw, novaPassword: "NovaPassword123!" }, "/api/auth/reset-password/confirm")
    );
    expect(res.status).toBe(400);

    const after = await prisma.passwordReset.findUnique({ where: { id: row.id } });
    expect(after.used).toBe(false);
  });

  it("token de reset NÃO verifica o email nem emite sessão (400, intacto)", async () => {
    const { raw, row } = await createToken("password_reset");

    const res = await verifyEmailPOST(req({ token: raw }));
    expect(res.status).toBe(400);

    const after = await prisma.passwordReset.findUnique({ where: { id: row.id } });
    expect(after.used).toBe(false);
    const u = await prisma.user.findUnique({ where: { id: user.id } });
    expect(u.emailVerificado).toBe(false);
  });

  it("token com a finalidade certa continua a funcionar nos dois endpoints", async () => {
    const verification = await createToken("email_verification", 24 * 60 * 60 * 1000);
    const okVerify = await verifyEmailPOST(req({ token: verification.raw }));
    expect(okVerify.status).toBe(200);
    const verified = await prisma.user.findUnique({ where: { id: user.id } });
    expect(verified.emailVerificado).toBe(true);

    const reset = await createToken("password_reset");
    const okReset = await resetConfirmPOST(
      req({ token: reset.raw, novaPassword: "NovaPassword123!" }, "/api/auth/reset-password/confirm")
    );
    expect(okReset.status).toBe(200);
    const after = await prisma.user.findUnique({ where: { id: user.id } });
    expect(await compare("NovaPassword123!", after.password)).toBe(true);
  });
});
