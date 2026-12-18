// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect, vi } from "vitest";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-jogos-pool-patch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
  verifyToken: async () =>
    mocks.user
      ? {
          userId: mocks.user.id,
          role: mocks.user.role,
          aldeiaId: mocks.user.aldeiaId ?? null,
        }
      : null,
}));

// Inclui regressão para congelar limites económicos após a primeira participação.
describe("Real DB: PUT /api/jogos/[id] preserva/regenera o pool da raspadinha", () => {
  let prisma: any;
  let putHandler: any;
  let admin: any;
  let aldeiaId: string;
  let jogoRaspaId: string;
  let jogoRaspaSemVendasId: string;
  let jogoRifaId: string;

  const poolOriginal = [
    "2 Euro", "Sem prémio", "Sem prémio", "Sem prémio",
    "2 Euro", "Sem prémio", "Sem prémio", "Sem prémio",
    "Sem prémio", "Sem prémio",
  ];
  const configOriginal = {
    premios: [
      { nome: "2 Euro", percentagem: 20, ordem: 0 },
      { nome: "5 Euro", percentagem: 10, ordem: 1 },
    ],
    maxGanhadores: 3,
    pool: poolOriginal,
  };

  const putReq = (body: unknown) =>
    new NextRequest("http://test/api/jogos/x", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();

    const route = await import("@/app/api/jogos/[id]/route");
    putHandler = route.PUT;

    const perm = await prisma.permission.upsert({
      where: { key: "MANAGE_ALDEIA" },
      create: { key: "MANAGE_ALDEIA", description: "Gerir aldeia" },
      update: {},
    });
    const role = await prisma.role.upsert({
      where: { name: "ALDEIA_ADMIN" },
      create: { name: "ALDEIA_ADMIN", description: "Admin" },
      update: {},
    });
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
      create: { roleId: role.id, permissionId: perm.id },
      update: {},
    });

    const aldeia = await prisma.aldeia.create({
      data: {
        nome: `Aldeia Pool ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-aldeia`,
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: `${TEST_PREFIX}@aldeia.pt`,
        morada: "Rua 1",
      },
    });
    aldeiaId = aldeia.id;

    admin = await prisma.user.create({
      data: {
        nome: `Admin Pool ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-admin@teste.pt`,
        password: "$2b$10$fakehash",
        role: "aldeia_admin",
        aldeiaId: aldeia.id,
        saldoCents: 10000,
      },
    });
    await prisma.userGlobalRole.create({
      data: { userId: admin.id, roleId: role.id },
    });
    // A rota exige MANAGE_ALDEIA sem contexto de aldeia; concede-a
    // directamente ao utilizador de teste para não depender de roles globais partilhadas.
    await prisma.userPermission.create({
      data: { userId: admin.id, permissionId: perm.id, allow: true },
    });
    // O admin também tem de estar ligado à aldeia na relação de admins
    // (join table implícita _AldeiaAdmins) para receber notificações
    await prisma.aldeia.update({
      where: { id: aldeia.id },
      data: { admins: { connect: { id: admin.id } } },
    });

    const evento = await prisma.evento.create({
      data: {
        nome: `Evento Pool ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-evento`,
        aldeiaId: aldeia.id,
        dataInicio: new Date(),
        dataFim: new Date(Date.now() + 86400000),
      },
    });

    const raspa = await prisma.jogo.create({
      data: {
        nome: `Raspa Pool ${TEST_PREFIX}`,
        tipo: "raspadinha",
        precoCents: 100,
        stockInicial: 10,
        stockAtual: 8,
        totalParticipacoes: 2,
        totalAngariado: 2,
        estado: "aberto",
        eventoId: evento.id,
        configuracao: JSON.stringify(configOriginal),
        premios: {
          create: [
            { nome: "2 Euro", percentagem: 20, ordem: 0, aldeiaId: aldeia.id },
            { nome: "5 Euro", percentagem: 10, ordem: 1, aldeiaId: aldeia.id },
          ],
        },
      },
    });
    jogoRaspaId = raspa.id;

    // Duas vendas reais na relação, não apenas os agregados do jogo.
    await prisma.participacao.createMany({
      data: [1, 2].map((n) => ({
        jogoId: jogoRaspaId,
        userId: admin.id,
        dadosParticipacao: JSON.stringify({ fixture: n }),
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      })),
    });

    const raspaSemVendas = await prisma.jogo.create({
      data: {
        nome: `Raspa Pool Sem Vendas ${TEST_PREFIX}`,
        tipo: "raspadinha",
        precoCents: 100,
        stockInicial: 10,
        stockAtual: 10,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: evento.id,
        configuracao: JSON.stringify(configOriginal),
        premios: {
          create: [
            { nome: "2 Euro", percentagem: 20, ordem: 0, aldeiaId: aldeia.id },
            { nome: "5 Euro", percentagem: 10, ordem: 1, aldeiaId: aldeia.id },
          ],
        },
      },
    });
    jogoRaspaSemVendasId = raspaSemVendas.id;

    const rifa = await prisma.jogo.create({
      data: {
        nome: `Rifa Pool ${TEST_PREFIX}`,
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 10,
        stockAtual: 10,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId: evento.id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 10 }),
      },
    });
    jogoRifaId = rifa.id;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  it("reconstrói pool e stockAtual quando o stock muda antes da primeira venda", async () => {
    mocks.user = admin;
    const res = await putHandler(
      putReq({ stockInicial: 20 }),
      { params: Promise.resolve({ id: jogoRaspaSemVendasId }) }
    );
    expect(res.status).toBe(200);

    const atualizado = await prisma.jogo.findUnique({ where: { id: jogoRaspaSemVendasId } });
    const config = JSON.parse(atualizado.configuracao);
    expect(atualizado.stockInicial).toBe(20);
    expect(atualizado.stockAtual).toBe(20);
    expect(config.pool).toHaveLength(20);
  });

  it("preserva o pool quando a config não o inclui (caso 1)", async () => {
    mocks.user = admin;
    const res = await putHandler(
      putReq({ nome: "Raspa Pool Renomeado" }),
      { params: Promise.resolve({ id: jogoRaspaId }) }
    );
    expect(res.status).toBe(200);

    const atualizado = await prisma.jogo.findUnique({ where: { id: jogoRaspaId } });
    const config = JSON.parse(atualizado.configuracao);
    expect(config.pool).toEqual(poolOriginal);
    expect(config.premios[0].nome).toBe("2 Euro");
  });

  it("preserva o pool quando os premios enviados são idênticos", async () => {
    mocks.user = admin;
    const res = await putHandler(
      putReq({
        premios: [
          { nome: "2 Euro", percentagem: 20, ordem: 0 },
          { nome: "5 Euro", percentagem: 10, ordem: 1 },
        ],
        configuracao: { premios: configOriginal.premios, maxGanhadores: 3 },
      }),
      { params: Promise.resolve({ id: jogoRaspaId }) }
    );
    expect(res.status).toBe(200);

    const atualizado = await prisma.jogo.findUnique({ where: { id: jogoRaspaId } });
    const config = JSON.parse(atualizado.configuracao);
    expect(config.pool).toEqual(poolOriginal);
  });

  it("bloqueia a regeneração do pool depois de existirem participações", async () => {
    mocks.user = admin;
    await prisma.notificacao.deleteMany({ where: { userId: admin.id } });

    const res = await putHandler(
      putReq({
        premios: [{ nome: "10 Euro", percentagem: 30, ordem: 0 }],
        stockInicial: 20,
        configuracao: { maxGanhadores: 5 },
      }),
      { params: Promise.resolve({ id: jogoRaspaId }) }
    );
    expect(res.status).toBe(409);

    const atualizado = await prisma.jogo.findUnique({ where: { id: jogoRaspaId }, include: { premios: true } });
    const config = JSON.parse(atualizado.configuracao);
    expect(config.pool).toEqual(poolOriginal);
    expect(atualizado.premios.map((p: { nome: string }) => p.nome).sort()).toEqual(["2 Euro", "5 Euro"]);
    expect(await prisma.notificacao.count({ where: { titulo: "Pool de prémios redefinido" } })).toBe(0);
  });

  it("bloqueia alteração dos limites económicos depois da primeira venda", async () => {
    mocks.user = admin;
    const antes = await prisma.jogo.findUnique({ where: { id: jogoRaspaId } });
    const configAntes = JSON.parse(antes.configuracao);

    const res = await putHandler(
      putReq({ configuracao: { maxGanhadores: 99, maxPremioTotalCents: 999999 } }),
      { params: Promise.resolve({ id: jogoRaspaId }) }
    );
    expect(res.status).toBe(409);

    const depois = await prisma.jogo.findUnique({ where: { id: jogoRaspaId } });
    expect(JSON.parse(depois.configuracao)).toEqual(configAntes);
  });

  it("rejeita pool arbitrário enviado pelo cliente", async () => {
    mocks.user = admin;
    const res = await putHandler(
      putReq({ configuracao: { pool: ["Sem prémio", "10 Euro"] } }),
      { params: Promise.resolve({ id: jogoRaspaId }) }
    );
    expect(res.status).toBe(400);

    const atualizado = await prisma.jogo.findUnique({ where: { id: jogoRaspaId } });
    expect(JSON.parse(atualizado.configuracao).pool).toEqual(poolOriginal);
  });

  it("um toggle de estado não toca na configuracao", async () => {
    mocks.user = admin;
    const antes = await prisma.jogo.findUnique({ where: { id: jogoRaspaId } });
    const configAntes = JSON.parse(antes.configuracao);

    const res = await putHandler(
      putReq({ estado: "pausado" }),
      { params: Promise.resolve({ id: jogoRaspaId }) }
    );
    expect(res.status).toBe(200);

    const depois = await prisma.jogo.findUnique({ where: { id: jogoRaspaId } });
    expect(JSON.parse(depois.configuracao)).toEqual(configAntes);
    expect(depois.estado).toBe("pausado");
  });

  it("jogos não-raspadinha mantêm o comportamento atual", async () => {
    mocks.user = admin;
    const res = await putHandler(
      putReq({ configuracao: { numeroInicial: 1, numeroFinal: 10, localSorteio: "Centro" } }),
      { params: Promise.resolve({ id: jogoRifaId }) }
    );
    expect(res.status).toBe(200);

    const atualizado = await prisma.jogo.findUnique({ where: { id: jogoRifaId } });
    const config = JSON.parse(atualizado.configuracao);
    expect(config.localSorteio).toBe("Centro");
    expect(config.pool).toBeUndefined();
  });
});
