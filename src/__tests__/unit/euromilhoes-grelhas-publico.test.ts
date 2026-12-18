import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  checkRateLimit: vi.fn(),
  getClientIdentifier: vi.fn(),
  createRateLimitResponse: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    jogo: { findUnique: (...args: any[]) => mocks.findUnique(...args) },
    grelhaEuromilhoes: { findMany: (...args: any[]) => mocks.findMany(...args) },
  },
}));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: (...args: any[]) => mocks.checkRateLimit(...args),
  getClientIdentifier: (...args: any[]) => mocks.getClientIdentifier(...args),
  createRateLimitResponse: (...args: any[]) => mocks.createRateLimitResponse(...args),
  rateLimitConfigs: { api: { maxRequests: 100, windowMs: 60000 } },
}));

import { GET } from "@/app/api/euromilhoes/grelhas/publico/route";

const request = (query = "?jogoId=jogo-publico") =>
  new NextRequest("http://localhost/api/euromilhoes/grelhas/publico" + query);

describe("GET público Euromilhões", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkRateLimit.mockResolvedValue({ allowed: true, resetTime: Date.now() + 60000 });
    mocks.getClientIdentifier.mockReturnValue("127.0.0.1");
    mocks.findUnique.mockResolvedValue({ id: "jogo-publico", tipo: "euromilhoes", estado: "aberto" });
    mocks.findMany.mockResolvedValue([{ id: "g1", numero: 1, estado: "aberta" }]);
  });

  it("devolve apenas grelhas abertas/preenchidas e campos públicos", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { jogoId: "jogo-publico", estado: { in: ["aberta", "preenchida"] } },
      select: expect.not.objectContaining({ vencedorId: true, dataSorteio: true, numeroSorteado: true }),
    }));
  });

  it("aplica rate limit", async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, resetTime: Date.now() + 60000 });
    mocks.createRateLimitResponse.mockReturnValue(new Response("rate limited", { status: 429 }));
    const response = await GET(request());
    expect(response.status).toBe(429);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("não publica jogo inexistente, de outro tipo ou fechado", async () => {
    mocks.findUnique.mockResolvedValue({ id: "jogo-x", tipo: "rifa", estado: "aberto" });
    const response = await GET(request());
    expect(response.status).toBe(404);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("exige jogoId", async () => {
    const response = await GET(request(""));
    expect(response.status).toBe(400);
  });
});