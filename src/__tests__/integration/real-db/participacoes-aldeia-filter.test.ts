// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-participacoes-aldeia-filter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
  verifyToken: async () =>
    mocks.user
      ? { userId: mocks.user.id, role: mocks.user.role, aldeiaId: mocks.user.aldeiaId ?? null }
      : null,
}));

describe("Real DB: Filtro aldeiaId em GET /api/participacoes", () => {
  let prisma: any;
  let GET: any;
  let aldeiaA: any, aldeiaB: any, jogoA: any, jogadorId: string;
  let adminAId: string, adminBId: string, vendedorId: string, userId: string;
  let testRoleId: string, testPermissionId: string;

  const req = (params: Record<string, string>) =>
    new NextRequest(`http://test/api/participacoes?${new URLSearchParams(params)}`) as any;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();
    const route = await import("@/app/api/participacoes/route");
    GET = route.GET;

    aldeiaA = await prisma.aldeia.create({
      data: { nome: `Aldeia A ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-aldeia-a`, tipoOrganizacao: "aldeia", email: `${TEST_PREFIX}-a@b.pt` },
    });
    aldeiaB = await prisma.aldeia.create({
      data: { nome: `Aldeia B ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-aldeia-b`, tipoOrganizacao: "aldeia", email: `${TEST_PREFIX}-b@b.pt` },
    });
    const evento = await prisma.evento.create({
      data: { nome: `Evento A ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-evento-a`, aldeiaId: aldeiaA.id, dataInicio: new Date(), dataFim: new Date(Date.now() + 86400000) },
    });
    jogoA = await prisma.jogo.create({
      data: {
        nome: `Rifa A ${TEST_PREFIX}`,
        tipo: "rifa",
        preco: 2,
        stockInicial: 100,
        stockAtual: 100,
        configuracao: "{}",
        eventoId: evento.id,
        estado: "aberto",
      },
    });
    const jogador = await prisma.user.create({
      data: { nome: "Jogador", email: `${TEST_PREFIX}-j@b.pt`, password: "$2b$10$fakehash", role: "user", saldo: 10 },
    });
    jogadorId = jogador.id;

    // Os utilizadores autenticados nos testes RBAC têm de existir na BD:
    // resolvePermissions consulta o utilizador e as suas atribuições reais.
    const [adminA, adminB, vendedor, utilizador] = await Promise.all([
      prisma.user.create({ data: { nome: "Admin A", email: `${TEST_PREFIX}-admin-a@b.pt`, password: "test", role: "aldeia_admin", saldo: 0 } }),
      prisma.user.create({ data: { nome: "Admin B", email: `${TEST_PREFIX}-admin-b@b.pt`, password: "test", role: "aldeia_admin", saldo: 0 } }),
      prisma.user.create({ data: { nome: "Vendedor", email: `${TEST_PREFIX}-vendedor@b.pt`, password: "test", role: "vendedor", aldeiaId: aldeiaA.id, saldo: 0 } }),
      prisma.user.create({ data: { nome: "Utilizador", email: `${TEST_PREFIX}-utilizador@b.pt`, password: "test", role: "user", saldo: 0 } }),
    ]);
    adminAId = adminA.id;
    adminBId = adminB.id;
    vendedorId = vendedor.id;
    userId = utilizador.id;

    const permission = await prisma.permission.create({
      data: { key: `${TEST_PREFIX}_VIEW_VENDAS`, description: "Consultar vendas" },
    });
    const adminRole = await prisma.role.create({
      data: { name: `${TEST_PREFIX}_ALDEIA_ADMIN`, description: "Administrador de aldeia" },
    });
    testRoleId = adminRole.id;
    testPermissionId = permission.id;
    await prisma.rolePermission.create({
      data: { roleId: adminRole.id, permissionId: permission.id },
    });
    await prisma.userAldeiaRole.createMany({
      data: [
        { userId: adminAId, aldeiaId: aldeiaA.id, roleId: adminRole.id },
        { userId: adminBId, aldeiaId: aldeiaB.id, roleId: adminRole.id },
        { userId: vendedorId, aldeiaId: aldeiaA.id, roleId: adminRole.id },
      ],
    });
    await prisma.participacao.create({
      data: { jogoId: jogoA.id, userId: jogadorId, valorPago: 2, dadosParticipacao: "{}", metodoPagamento: "saldo", estadoPagamento: "concluido" },
    });
  });

  afterAll(async () => {
    await prisma.rolePermission.deleteMany({ where: { roleId: testRoleId } });
    await prisma.role.deleteMany({ where: { id: testRoleId } });
    await prisma.permission.deleteMany({ where: { id: testPermissionId } });
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  it("super_admin vê participações da aldeia pedida (e não de outras)", async () => {
    mocks.user = { id: "super1", role: "super_admin", aldeiaId: null };
    const res = await GET(req({ aldeiaId: aldeiaA.id }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.length).toBe(1);

    const resOutra = await GET(req({ aldeiaId: aldeiaB.id }));
    const bodyOutra = await resOutra.json();
    expect(bodyOutra.data.length).toBe(0);
  });


  it("super_admin filtra participações pelo userId, sem confundir com o ID da participação", async () => {
    mocks.user = { id: "super1", role: "super_admin", aldeiaId: null };
    const res = await GET(req({ userId: jogadorId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].userId).toBe(jogadorId);
  });

  it("aldeia_admin só pode filtrar a própria aldeia (403 noutra)", async () => {
    mocks.user = { id: adminBId, role: "aldeia_admin", aldeiaId: aldeiaB.id };
    const res = await GET(req({ aldeiaId: aldeiaA.id }));
    expect(res.status).toBe(403);

    mocks.user = { id: adminAId, role: "aldeia_admin", aldeiaId: aldeiaA.id };
    const resOk = await GET(req({ aldeiaId: aldeiaA.id }));
    expect(resOk.status).toBe(200);
    const body = await resOk.json();
    expect(body.data.length).toBe(1);
  });

  it("vendedor e user recebem 403 com aldeiaId", async () => {
    mocks.user = { id: vendedorId, role: "vendedor", aldeiaId: aldeiaA.id, saldo: 0 };
    expect((await GET(req({ aldeiaId: aldeiaA.id }))).status).toBe(403);
    mocks.user = { id: userId, role: "user", aldeiaId: null };
    expect((await GET(req({ aldeiaId: aldeiaA.id }))).status).toBe(403);
  });
});
