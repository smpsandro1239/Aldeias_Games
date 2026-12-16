// @vitest-environment node
/**
 * A01-006/A01-012 (real DB) — rotação atómica de refresh tokens e ausência
 * de JWT no corpo JSON das respostas de auth.
 *
 * - rotateRefreshToken: duas rotações concorrentes com o mesmo token antigo
 *   produzem EXACTAMENTE um token novo (claim CAS); o token antigo deixa de
 *   validar e a cadeia continua a partir do token vencedor.
 * - POST /api/auth/refresh e /api/auth/login: sucesso por cookies httpOnly,
 *   sem campo `token` no JSON (A01-012).
 */
import { describe, beforeAll, afterAll, it, expect } from "vitest";
import { NextRequest } from "next/server";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";

describe("Real DB: rotação de refresh tokens + sessões por cookie", () => {
  let prisma: any;
  let auth: any;
  let refreshPOST: any;
  let loginPOST: any;
  let user: any;
  const password = "TestPassword123!";

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    auth = await import("@/lib/auth");
    refreshPOST = (await import("@/app/api/auth/refresh/route")).POST;
    loginPOST = (await import("@/app/api/auth/login/route")).POST;

    const aldeia = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Rotação",
        slug: "aldeia-rotacao",
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: "rotacao@aldeia.pt",
        morada: "Rua Seg, 1",
      },
    });

    user = await prisma.user.create({
      data: {
        nome: "Utilizador Rotação",
        email: "rotacao@teste.pt",
        password: await auth.hashPassword(password),
        telefone: "912345678",
        role: "user",
        aldeiaId: aldeia.id,
        emailVerificado: true,
        onboardingCompleted: true,
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    await teardownTestDatabase();
  });

  it("rotação concorrente com o mesmo token: exactamente um vencedor (CAS)", async () => {
    const oldToken = await auth.generateRefreshToken(user.id);

    const [a, b] = await Promise.all([
      auth.rotateRefreshToken(oldToken),
      auth.rotateRefreshToken(oldToken),
    ]);

    const results = [a, b].filter(Boolean);
    expect(results).toHaveLength(1);
    expect(await auth.validateRefreshToken(oldToken)).toBeNull();

    // A cadeia continua a partir do token vencedor
    const winner = results[0] as string;
    expect(await auth.validateRefreshToken(winner)).not.toBeNull();
    const next = await auth.rotateRefreshToken(winner);
    expect(next).toBeTruthy();
    expect(await auth.validateRefreshToken(winner)).toBeNull();
    expect(await auth.validateRefreshToken(next)).not.toBeNull();
  });

  it("token já rodado não pode ser reutilizado (replay sequencial)", async () => {
    const oldToken = await auth.generateRefreshToken(user.id);
    const rotated = await auth.rotateRefreshToken(oldToken);
    expect(rotated).toBeTruthy();

    expect(await auth.rotateRefreshToken(oldToken)).toBeNull();
  });

  it("POST /api/auth/refresh: 200 sem token no JSON, sessão por cookies", async () => {
    const token = await auth.generateRefreshToken(user.id);
    const req = new NextRequest("http://localhost:3000/api/auth/refresh", { method: "POST" });
    req.cookies.set(auth.REFRESH_COOKIE_NAME, token);

    const res = await refreshPOST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.token).toBeUndefined();
    expect(body.user.id).toBe(user.id);
    expect(res.cookies.get(auth.AUTH_COOKIE_NAME)?.value).toBeTruthy();
    expect(res.cookies.get(auth.REFRESH_COOKIE_NAME)?.value).toBeTruthy();
    expect(res.cookies.get(auth.REFRESH_COOKIE_NAME)?.value).not.toBe(token);
  });

  it("POST /api/auth/login: credenciais certas → 200 sem token no JSON", async () => {
    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "vitest" },
      body: JSON.stringify({ email: "rotacao@teste.pt", password }),
    });

    const res = await loginPOST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.token).toBeUndefined();
    expect(body.user.id).toBe(user.id);
    expect(res.cookies.get(auth.AUTH_COOKIE_NAME)?.value).toBeTruthy();
    expect(res.cookies.get(auth.REFRESH_COOKIE_NAME)?.value).toBeTruthy();
  });

  it("POST /api/auth/login: credenciais erradas → 401 (nunca 500)", async () => {
    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "vitest" },
      body: JSON.stringify({ email: "rotacao@teste.pt", password: "errada" }),
    });

    const res = await loginPOST(req);
    expect(res.status).toBe(401);
  });
});
