import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  user: null as any,
  jogo: null as any,
  grelhas: [] as any[],
  tenantDenied: null as any,
  findMany: vi.fn(),
  findUnique: vi.fn(),
  requireAldeiaAccess: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    jogo: { findUnique: (...args: any[]) => mocks.findUnique(...args) },
    grelhaEuromilhoes: { findMany: (...args: any[]) => mocks.findMany(...args) },
  },
}));
vi.mock("@/lib/auth/requireAldeiaAccess", () => ({
  requireAldeiaAccess: (...args: any[]) => mocks.requireAldeiaAccess(...args),
}));

import { GET } from "@/app/api/euromilhoes/grelhas/route";

const request = (query = "") =>
  new NextRequest(`http://localhost/api/euromilhoes/grelhas${query}`);

describe("GET /api/euromilhoes/grelhas — autenticação e isolamento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user = null;
    mocks.jogo = { id: "jogo-a", evento: { aldeiaId: "aldeia-a" } };
    mocks.grelhas = [{ id: "grelha-a", jogoId: "jogo-a" }];
    mocks.tenantDenied = null;
    mocks.findUnique.mockResolvedValue(mocks.jogo);
    mocks.findMany.mockResolvedValue(mocks.grelhas);
    mocks.requireAldeiaAccess.mockResolvedValue(null);
  });

  it("devolve 401 sem autenticação", async () => {
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("nega player: não expõe inventário de grelhas antes de participar", async () => {
    mocks.user = { id: "player-a", role: "user", aldeiaId: "aldeia-a" };
    const response = await GET(request("?jogoId=jogo-a"));
    expect(response.status).toBe(403);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("admin de aldeia só lista grelhas da sua aldeia", async () => {
    mocks.user = { id: "admin-a", role: "aldeia_admin", aldeiaId: "aldeia-a" };
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(mocks.requireAldeiaAccess).toHaveBeenCalledWith("admin-a", "aldeia-a");
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { jogo: { evento: { aldeiaId: "aldeia-a" } } },
    }));
  });

  it("vendedor só lista grelhas da sua aldeia", async () => {
    mocks.user = { id: "seller-a", role: "vendedor", aldeiaId: "aldeia-a" };
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(mocks.requireAldeiaAccess).toHaveBeenCalledWith("seller-a", "aldeia-a");
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { jogo: { evento: { aldeiaId: "aldeia-a" } } },
    }));
  });

  it("super_admin pode listar grelhas de todas as aldeias", async () => {
    mocks.user = { id: "root", role: "super_admin", aldeiaId: null };
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
    expect(mocks.requireAldeiaAccess).not.toHaveBeenCalled();
  });

  it("nega jogoId de outra aldeia", async () => {
    mocks.user = { id: "admin-a", role: "aldeia_admin", aldeiaId: "aldeia-a" };
    mocks.requireAldeiaAccess.mockResolvedValue(
      new Response(JSON.stringify({ error: "Acesso negado" }), { status: 403 }),
    );
    const response = await GET(request("?jogoId=jogo-b"));
    expect(response.status).toBe(403);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("não inclui o identificador interno vencedorId na resposta", async () => {
    mocks.user = { id: "root", role: "super_admin", aldeiaId: null };
    mocks.findMany.mockResolvedValue([{ id: "grelha-a", vencedorId: "user-privado" }]);
    const response = await GET(request());
    const body = await response.json();
    expect(body.data[0]).not.toHaveProperty("vencedorId");
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.not.objectContaining({ vencedorId: true }),
    }));
  });
});
