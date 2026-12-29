// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const auth = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  verifyPassword: vi.fn(),
  hashPassword: vi.fn(),
  generateToken: vi.fn(),
  generateRefreshToken: vi.fn(),
  setAuthCookie: vi.fn(),
  setRefreshTokenCookie: vi.fn(),
  clearAuthCookie: vi.fn(),
  clearRefreshTokenCookie: vi.fn(),
}));

const sessions = vi.hoisted(() => ({
  getSessionMetadata: vi.fn(() => ({ device: "Test Device", ip: "10.0.0.1" })),
}));

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  refreshTokenUpdateMany: vi.fn(),
  transaction: vi.fn(),
}));

const rateLimit = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  createRateLimitResponse: vi.fn(),
}));

const audit = vi.hoisted(() => ({
  logCRUD: vi.fn(),
  getClientIP: vi.fn(() => "127.0.0.1"),
}));

vi.mock("@/lib/auth", () => auth);
vi.mock("@/lib/sessions", () => sessions);
vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: db.userFindUnique,
      update: db.userUpdate,
    },
    refreshToken: {
      updateMany: db.refreshTokenUpdateMany,
    },
    $transaction: db.transaction,
  },
}));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: rateLimit.checkRateLimit,
  createRateLimitResponse: rateLimit.createRateLimitResponse,
  rateLimitConfigs: {
    passwordChange: { maxRequests: 5, windowMs: 15 * 60 * 1000 },
  },
}));
vi.mock("@/lib/audit", () => audit);

import { POST } from "@/app/api/users/password/route";

const VALID_CURRENT = "AtualPassword!123";
const VALID_NEW = "NovaPassword!456";

function makeRequest(body: unknown, rawBody?: string) {
  return new NextRequest("http://localhost:3000/api/users/password", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "vitest" },
    body: rawBody ?? JSON.stringify(body),
  });
}

describe("POST /api/users/password", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    auth.getFullUserFromRequest.mockResolvedValue({
      id: "user-1",
      email: "utilizador@example.pt",
      role: "user",
      aldeiaId: null,
    });
    auth.verifyPassword.mockResolvedValue(true);
    auth.hashPassword.mockResolvedValue("hashed-new-password");
    auth.generateToken.mockResolvedValue("new-access-token");
    auth.generateRefreshToken.mockResolvedValue("new-refresh-token");
    sessions.getSessionMetadata.mockReturnValue({ device: "Test Device", ip: "10.0.0.1" });

    db.userFindUnique.mockResolvedValue({ password: "stored-hash" });
    db.userUpdate.mockResolvedValue({ id: "user-1" });
    db.refreshTokenUpdateMany.mockResolvedValue({ count: 1 });
    db.transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));

    rateLimit.checkRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 4,
      resetTime: Date.now() + 60_000,
    });
    rateLimit.createRateLimitResponse.mockImplementation(
      () => new Response(JSON.stringify({ error: "Muitas requisições." }), { status: 429 })
    );
  });

  it("devolve 401 sem sessão válida", async () => {
    auth.getFullUserFromRequest.mockResolvedValueOnce(null);

    const res = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: VALID_NEW }));

    expect(res.status).toBe(401);
    expect(rateLimit.checkRateLimit).not.toHaveBeenCalled();
    expect(db.userFindUnique).not.toHaveBeenCalled();
  });

  it("devolve 400 com campos em falta ou tipos inválidos", async () => {
    const missing = await POST(makeRequest({ passwordAtual: VALID_CURRENT }));
    expect(missing.status).toBe(400);

    const invalidType = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: 123 }));
    expect(invalidType.status).toBe(400);

    expect(db.userFindUnique).not.toHaveBeenCalled();
  });

  it("devolve 400 para JSON mal formado", async () => {
    const res = await POST(makeRequest(null, "{broken-json"));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Pedido inválido");
  });

  it("rejeita nova password que não cumpre o schema", async () => {
    const res = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: "curta" }));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/12 caracteres/);
    expect(db.userFindUnique).not.toHaveBeenCalled();
  });

  it("rejeita nova password igual à atual", async () => {
    const res = await POST(makeRequest({ passwordAtual: VALID_NEW, novaPassword: VALID_NEW }));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/diferente da atual/);
    expect(auth.verifyPassword).not.toHaveBeenCalled();
  });

  it("devolve 400 quando a password atual está incorreta", async () => {
    auth.verifyPassword.mockResolvedValueOnce(false);

    const res = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: VALID_NEW }));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Password atual está incorreta");
    expect(auth.verifyPassword).toHaveBeenCalledWith(VALID_CURRENT, "stored-hash");
    expect(auth.hashPassword).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("devolve 404 se o utilizador já não existir", async () => {
    db.userFindUnique.mockResolvedValueOnce(null);

    const res = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: VALID_NEW }));

    expect(res.status).toBe(404);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("altera a password, revoga sessões antigas e emite nova sessão para utilizador normal", async () => {
    const res = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: VALID_NEW }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, message: "Password alterada com sucesso" });

    expect(auth.hashPassword).toHaveBeenCalledWith(VALID_NEW);
    expect(db.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { password: "hashed-new-password" },
    });
    expect(db.refreshTokenUpdateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", revoked: false },
      data: { revoked: true },
    });
    expect(db.transaction).toHaveBeenCalledTimes(1);

    expect(auth.generateToken).toHaveBeenCalledWith({
      userId: "user-1",
      email: "utilizador@example.pt",
      role: "user",
      aldeiaId: undefined,
    });
    expect(auth.generateRefreshToken).toHaveBeenCalledWith("user-1", false, { device: "Test Device", ip: "10.0.0.1" });
    expect(auth.setAuthCookie).toHaveBeenCalledWith(expect.anything(), "new-access-token");
    expect(auth.setRefreshTokenCookie).toHaveBeenCalledWith(expect.anything(), "new-refresh-token");
    expect(auth.clearAuthCookie).not.toHaveBeenCalled();
    expect(auth.clearRefreshTokenCookie).not.toHaveBeenCalled();

    expect(audit.logCRUD).toHaveBeenCalledWith(
      "user-1",
      "password_change",
      "user",
      "user-1",
      null,
      "127.0.0.1",
      "vitest"
    );
  });

  it("preserva a prova MFA ao renovar a sessão de um administrador", async () => {
    auth.getFullUserFromRequest.mockResolvedValue({
      id: "admin-1",
      email: "admin@example.pt",
      role: "aldeia_admin",
      aldeiaId: "aldeia-1",
    });

    const res = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: VALID_NEW }));

    expect(res.status).toBe(200);
    expect(auth.generateToken).toHaveBeenCalledWith({
      userId: "admin-1",
      email: "admin@example.pt",
      role: "aldeia_admin",
      aldeiaId: "aldeia-1",
      mfaVerified: true,
    });
    expect(auth.generateRefreshToken).toHaveBeenCalledWith("admin-1", true, { device: "Test Device", ip: "10.0.0.1" });
  });

  it("bloqueia com 429 quando excede o limite de tentativas", async () => {
    rateLimit.checkRateLimit.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetTime: Date.now() + 60_000,
    });

    const res = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: VALID_NEW }));

    expect(res.status).toBe(429);
    expect(rateLimit.checkRateLimit).toHaveBeenCalledWith(
      "password-change:user-1",
      { maxRequests: 5, windowMs: 15 * 60 * 1000 }
    );
    expect(db.userFindUnique).not.toHaveBeenCalled();
  });

  it("mantém sucesso e limpa cookies se a emissão da nova sessão falhar", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    auth.generateRefreshToken.mockRejectedValueOnce(new Error("db down"));

    const res = await POST(makeRequest({ passwordAtual: VALID_CURRENT, novaPassword: VALID_NEW }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(auth.setAuthCookie).not.toHaveBeenCalled();
    expect(auth.clearAuthCookie).toHaveBeenCalled();
    expect(auth.clearRefreshTokenCookie).toHaveBeenCalled();
    expect(audit.logCRUD).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
