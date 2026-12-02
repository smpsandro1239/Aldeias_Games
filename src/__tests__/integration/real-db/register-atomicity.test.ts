// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { setupTestDatabase, teardownTestDatabase } from "../../helpers/test-db";

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  checkRateLimit: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  hashPassword: vi.fn(async () => "test-password-hash"),
  generateToken: vi.fn(async () => "test-jwt-token"),
}));

vi.mock("@/lib/email", () => ({
  sendEmail: mocks.sendEmail,
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mocks.checkRateLimit,
  rateLimitConfigs: { register: {} },
  getClientIdentifier: () => "register-atomicity-test",
  createRateLimitResponse: () => new Response("rate limited", { status: 429 }),
}));

describe("Real DB: atomic registration", () => {
  let prisma: any;
  let registerPOST: (request: NextRequest) => Promise<Response>;
  let verifyEmailPOST: (request: NextRequest) => Promise<Response>;
  let aldeiaId: string;

  const makeRequest = (body: Record<string, unknown>) =>
    new NextRequest("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const payload = (email: string) => ({
    nome: "Utilizador de Teste",
    email,
    password: "Test1234!",
    telefone: "912345678",
    role: "user",
    aldeiaId,
  });

  beforeAll(async () => {
    setupTestDatabase();
    const db = await import("@/lib/db");
    prisma = db.prisma;
    const route = await import("@/app/api/auth/register/route");
    const verifyRoute = await import("@/app/api/auth/verify-email/route");
    registerPOST = route.POST;
    verifyEmailPOST = verifyRoute.POST;

    const aldeia = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Registo Teste",
        slug: "aldeia-registo-teste",
        tipoOrganizacao: "aldeia",
      },
    });
    aldeiaId = aldeia.id;
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    teardownTestDatabase();
  });

  beforeEach(() => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: true, resetTime: Date.now() + 60_000 });
    mocks.sendEmail.mockResolvedValue(undefined);
  });

  it("persiste utilizador, notificação e token antes de enviar o email", async () => {
    const response = await registerPOST(makeRequest(payload("registo-atomicidade@teste.pt")));
    expect(response.status).toBe(201);

    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.requiresEmailVerification).toBe(true);

    const user = await prisma.user.findUnique({
      where: { email: "registo-atomicidade@teste.pt" },
    });
    expect(user).toBeTruthy();
    expect(user.emailVerificado).toBe(false);

    const [notification, token] = await Promise.all([
      prisma.notificacao.findFirst({ where: { userId: user.id } }),
      prisma.passwordReset.findFirst({ where: { userId: user.id, used: false } }),
    ]);
    expect(notification).toBeTruthy();
    expect(token).toBeTruthy();
    expect(token.expires.getTime()).toBeGreaterThan(Date.now());
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    expect(mocks.sendEmail.mock.calls[0][0].to).toBe(user.email);

    const emailHtml = mocks.sendEmail.mock.calls[0][0].html as string;
    const tokenMatch = emailHtml.match(/token=([a-f0-9]{64})/);
    expect(tokenMatch).toBeTruthy();
    const verificationResponse = await verifyEmailPOST(makeRequest({ token: tokenMatch![1] }));
    expect(verificationResponse.status).toBe(200);

    const [verifiedUser, consumedToken] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id } }),
      prisma.passwordReset.findUnique({ where: { id: token.id } }),
    ]);
    expect(verifiedUser.emailVerificado).toBe(true);
    expect(consumedToken.used).toBe(true);

    const replay = await verifyEmailPOST(makeRequest({ token: tokenMatch![1] }));
    expect(replay.status).toBe(400);
  });

  it("devolve 409 em registo repetido sem criar segundo utilizador", async () => {
    const body = payload("registo-duplicado@teste.pt");
    const first = await registerPOST(makeRequest(body));
    const second = await registerPOST(makeRequest(body));

    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(await prisma.user.count({ where: { email: body.email } })).toBe(1);
  });
});
