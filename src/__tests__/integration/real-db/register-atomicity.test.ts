// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-register-atomicity-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  checkRateLimit: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  hashPassword: vi.fn(async () => "test-password-hash"),
  generateToken: vi.fn(async () => "test-jwt-token"),
  generateRefreshToken: vi.fn(async () => "test-refresh-token"),
  setAuthCookie: vi.fn(),
  setRefreshTokenCookie: vi.fn(),
}));

vi.mock("@/lib/email", () => ({
  sendEmail: mocks.sendEmail,
}));

vi.mock("bcryptjs", () => ({
  hash: vi.fn(async () => "reset-password-hash"),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mocks.checkRateLimit,
  rateLimitConfigs: { register: {}, forgotPassword: {}, resetPassword: {} },
  getClientIdentifier: () => "register-atomicity-test",
  createRateLimitResponse: () => new Response("rate limited", { status: 429 }),
}));

describe("Real DB: atomic registration", () => {
  let prisma: typeof import("@/lib/db").prisma;
  let registerPOST: (request: NextRequest) => Promise<Response>;
  let verifyEmailPOST: (request: NextRequest) => Promise<Response>;
  let forgotPasswordPOST: (request: NextRequest) => Promise<Response>;
  let resetPasswordPOST: (request: NextRequest) => Promise<Response>;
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
    password: "TestPassword123!",
    telefone: "912345678",
    role: "user",
    aldeiaId,
  });

  beforeAll(async () => {
    setupPostgresTestDatabase();
    const db = await import("@/lib/db");
    prisma = db.prisma;
    const route = await import("@/app/api/auth/register/route");
    const verifyRoute = await import("@/app/api/auth/verify-email/route");
    const forgotRoute = await import("@/app/api/auth/forgot-password/route");
    const resetRoute = await import("@/app/api/auth/reset-password/confirm/route");
    registerPOST = route.POST;
    verifyEmailPOST = verifyRoute.POST;
    forgotPasswordPOST = forgotRoute.POST;
    resetPasswordPOST = resetRoute.POST;

    const aldeia = await prisma.aldeia.create({
      data: {
        nome: `Aldeia Registo Teste ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-aldeia`,
        tipoOrganizacao: "aldeia",
      },
    });
    aldeiaId = aldeia.id;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await prisma?.$disconnect?.();
    await teardownPostgresTestDatabase();
  });

  beforeEach(() => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: true, resetTime: Date.now() + 60_000 });
    mocks.sendEmail.mockResolvedValue(undefined);
  });

  it("persiste utilizador, notificação e token antes de enviar o email", async () => {
    const response = await registerPOST(makeRequest(payload(`${TEST_PREFIX}-principal@teste.pt`)));
    expect(response.status).toBe(201);

    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.requiresEmailVerification).toBe(true);

    const user = await prisma.user.findUnique({
      where: { email: `${TEST_PREFIX}-principal@teste.pt` },
    });
    expect(user).toBeTruthy();
    expect(user.emailVerificado).toBe(false);

    const [notification, token] = await Promise.all([
      prisma.notificacao.findFirst({ where: { userId: user.id } }),
      prisma.passwordReset.findFirst({ where: { userId: user.id, used: false } }),
    ]);
    expect(notification).toBeTruthy();
    expect(token).toBeTruthy();
    expect(token.purpose).toBe("email_verification");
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

  it("usa token de recuperação de 15 minutos, single-use e revoga sessões", async () => {
    // Fixture próprio: o teste não depende da execução anterior.
    const user = await prisma.user.create({
      data: {
        nome: `Utilizador Reset ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-reset@teste.pt`,
        password: "test-password-hash",
        role: "user",
        aldeiaId,
        emailVerificado: true,
      },
    });

    await prisma.refreshToken.create({
      data: {
        token: `${TEST_PREFIX}-refresh-token`,
        userId: user.id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    mocks.sendEmail.mockClear();
    const requestResponse = await forgotPasswordPOST(makeRequest({ email: user.email }));
    expect(requestResponse.status).toBe(200);
    expect((await requestResponse.json()).message).toContain("Se o email existir");
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);

    const resetHtml = mocks.sendEmail.mock.calls[0][0].html as string;
    const tokenMatch = resetHtml.match(/token=([a-f0-9]{64})/);
    expect(tokenMatch).toBeTruthy();
    const rawToken = tokenMatch![1];
    const resetToken = await prisma.passwordReset.findFirst({
      where: { userId: user.id, used: false },
      orderBy: { createdAt: "desc" },
    });
    expect(resetToken.token).not.toBe(rawToken);
    // Medir a validade a partir da criação persistida do token.
    // startedAt antecede a execução da rota e introduz latência no cálculo.
    const ttl = resetToken.expires.getTime() - resetToken.createdAt.getTime();
    expect(ttl).toBeLessThanOrEqual(15 * 60 * 1000);
    expect(ttl).toBeGreaterThan(14 * 60 * 1000);

    const resetResponse = await resetPasswordPOST(makeRequest({
      token: rawToken,
      novaPassword: "NewStrongPass!123",
    }));
    expect(resetResponse.status).toBe(200);

    const [updatedUser, consumedToken, refreshToken] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id } }),
      prisma.passwordReset.findUnique({ where: { id: resetToken.id } }),
      prisma.refreshToken.findUnique({ where: { token: `${TEST_PREFIX}-refresh-token` } }),
    ]);
    expect(updatedUser.password).toBe("reset-password-hash");
    expect(consumedToken.used).toBe(true);
    expect(refreshToken.revoked).toBe(true);

    const replay = await resetPasswordPOST(makeRequest({
      token: rawToken,
      novaPassword: "AnotherStrongPass!456",
    }));
    expect(replay.status).toBe(400);
  });

  it("não revela se o email já existe e não cria um segundo utilizador", async () => {
    const body = payload(`${TEST_PREFIX}-duplicado@teste.pt`);
    const first = await registerPOST(makeRequest(body));
    const second = await registerPOST(makeRequest(body));

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect((await second.json()).message).toContain("Se o endereço puder ser utilizado");
    expect(await prisma.user.count({ where: { email: body.email } })).toBe(1);
  });
});
