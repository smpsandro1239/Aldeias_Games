// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { setupTestDatabase, teardownTestDatabase, getPrisma } from "../../helpers/test-db";

const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
}));
vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: async () => null,
}));

describe("Real DB: filtro userId em GET /api/rgpd/direito-esquecimento", () => {
  let prisma: any;
  let GET: any;
  let userAId: string;
  let userBId: string;

  const req = (params: Record<string, string>) =>
    new NextRequest(`http://test/api/rgpd/direito-esquecimento?${new URLSearchParams(params)}`) as any;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    const route = await import("@/app/api/rgpd/direito-esquecimento/route");
    GET = route.GET;

    const userA = await prisma.user.create({
      data: { nome: "RGPD A", email: "rgpd-a@test.local", password: "$2b$10$fakehash", role: "user", saldo: 0 },
    });
    const userB = await prisma.user.create({
      data: { nome: "RGPD B", email: "rgpd-b@test.local", password: "$2b$10$fakehash", role: "user", saldo: 0 },
    });
    userAId = userA.id;
    userBId = userB.id;

    await prisma.direitoEsquecimento.create({ data: { userId: userAId, estado: "pendente" } });
    await prisma.direitoEsquecimento.create({ data: { userId: userBId, estado: "pendente" } });
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it("filtra pelo userId associado ao pedido, não pelo ID do pedido", async () => {
    mocks.user = { id: "admin-rgpd", role: "super_admin", aldeiaId: null };
    const response = await GET(req({ userId: userAId }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].userId).toBe(userAId);
  });
});
