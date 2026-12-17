// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-rgpd-forget-filter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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
  let PATCH: any;
  let POST: any;
  let userAId: string;
  let userBId: string;
  let pedidoRejeicaoId: string;

  const req = (params: Record<string, string>) =>
    new NextRequest(`http://test/api/rgpd/direito-esquecimento?${new URLSearchParams(params)}`) as any;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();
    const route = await import("@/app/api/rgpd/direito-esquecimento/route");
    GET = route.GET;
    PATCH = route.PATCH;
    POST = route.POST;

    const userA = await prisma.user.create({
      data: { nome: "RGPD A", email: `${TEST_PREFIX}-a@test.local`, password: "$2b$10$fakehash", role: "user", saldo: 0 },
    });
    const userB = await prisma.user.create({
      data: { nome: "RGPD B", email: `${TEST_PREFIX}-b@test.local`, password: "$2b$10$fakehash", role: "user", saldo: 0 },
    });
    const userC = await prisma.user.create({
      data: { nome: "RGPD C", email: `${TEST_PREFIX}-c@test.local`, password: "$2b$10$fakehash", role: "user", saldo: 0 },
    });
    userAId = userA.id;
    userBId = userB.id;

    await prisma.direitoEsquecimento.create({ data: { userId: userAId, estado: "pendente" } });
    await prisma.direitoEsquecimento.create({ data: { userId: userBId, estado: "pendente" } });
    const pedidoRejeicao = await prisma.direitoEsquecimento.create({ data: { userId: userC.id, estado: "pendente" } });
    pedidoRejeicaoId = pedidoRejeicao.id;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  it("filtra pelo userId associado ao pedido, não pelo ID do pedido", async () => {
    mocks.user = { id: "admin-rgpd", role: "super_admin", aldeiaId: null };
    const response = await GET(req({ userId: userAId }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].userId).toBe(userAId);
  });
  it("não permite rejeitar novamente um pedido já processado", async () => {
    mocks.user = { id: "admin-rgpd", role: "super_admin", aldeiaId: null };
    const request = () => new NextRequest("http://test/api/rgpd/direito-esquecimento", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pedidoId: pedidoRejeicaoId, acao: "rejeitar", notas: "Rejeição de teste" }),
    }) as any;

    const first = await PATCH(request());
    expect(first.status).toBe(200);

    const repeated = await PATCH(request());
    expect(repeated.status).toBe(409);

    const persisted = await prisma.direitoEsquecimento.findUnique({ where: { id: pedidoRejeicaoId } });
    expect(persisted.estado).toBe("rejeitado");
  });

  it("serializa dois pedidos RGPD concorrentes para o mesmo utilizador", async () => {
    const target = await prisma.user.create({
      data: { nome: "RGPD concorrente", email: `${TEST_PREFIX}-concorrente@test.local`, password: "$2b$10$fakehash", role: "user", saldo: 0 },
    });
    mocks.user = { id: target.id, role: "user", aldeiaId: null };
    const request = () => new NextRequest("http://test/api/rgpd/direito-esquecimento", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }) as any;

    const responses = await Promise.all([POST(request()), POST(request())]);
    expect(responses.map((response: Response) => response.status).sort()).toEqual([200, 409]);
    const pending = await prisma.direitoEsquecimento.count({
      where: { userId: target.id, estado: "pendente" },
    });
    expect(pending).toBe(1);
  });

  it("devolve 404 ao tentar rejeitar um pedido inexistente", async () => {
    mocks.user = { id: "admin-rgpd", role: "super_admin", aldeiaId: null };
    const response = await PATCH(new NextRequest("http://test/api/rgpd/direito-esquecimento", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pedidoId: "pedido-inexistente", acao: "rejeitar" }),
    }) as any);
    expect(response.status).toBe(404);
  });

});