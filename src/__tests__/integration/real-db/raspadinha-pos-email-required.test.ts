// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-raspadinha-pos-email-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const auth = vi.hoisted(() => ({
  user: null as null | {
    id: string;
    email: string;
    nome: string;
    role: string;
    aldeiaId: string | null;
    saldo: number;
    comissaoPercentual: number;
    comissaoAtiva: boolean;
  },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));

describe("POST /api/participacoes — raspadinha POS exige email do jogador", () => {
  let db: Awaited<ReturnType<typeof getPostgresPrisma>>;
  let POST: typeof import("@/app/api/participacoes/route").POST;
  let aldeia: { id: string };
  let seller: { id: string; email: string; nome: string };
  let jogoId: string;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    db = await getPostgresPrisma();
    ({ POST } = await import("@/app/api/participacoes/route"));

    aldeia = await db.aldeia.create({
      data: { nome: `Aldeia POS raspadinha ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-aldeia`, tipoOrganizacao: "aldeia" },
    });
    seller = await db.user.create({
      data: {
        nome: `Vendedor POS raspadinha ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-seller@example.test`,
        password: "test-only",
        role: "vendedor",
        aldeiaId: aldeia.id,
        saldo: 0,
        comissaoPercentual: 0,
        comissaoAtiva: false,
      },
      select: { id: true, email: true, nome: true },
    });
    const permission = await db.permission.upsert({
      where: { key: "EXECUTE_VENDA" },
      create: { key: "EXECUTE_VENDA", description: "Executar vendas" },
      update: {},
    });
    await db.userPermission.create({
      data: {
        userId: seller.id,
        permissionId: permission.id,
        aldeiaId: aldeia.id,
        allow: true,
      },
    });
    const evento = await db.evento.create({
      data: {
        nome: `Evento POS raspadinha ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-evento`,
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: `Raspadinha POS ${TEST_PREFIX}`,
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [{ nome: "Prémio", valorDinheiroAlternative: 10 }] }),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        limitePorUsuario: 1,
        estado: "aberto",
        eventoId: evento.id,
      },
      select: { id: true },
    });
    jogoId = jogo.id;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  async function create(body: Record<string, unknown>) {
    return POST(
      new NextRequest("http://localhost/api/participacoes", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": randomUUID(),
        },
        body: JSON.stringify({ jogoId, dadosParticipacao: {}, quantidade: 1, metodoPagamento: "dinheiro", ...body }),
      }),
    );
  }

  it("rejeita venda POS sem email do jogador antes de criar a participação", async () => {
    auth.user = {
      id: seller.id,
      email: seller.email,
      nome: seller.nome,
      role: "vendedor",
      aldeiaId: aldeia.id,
      saldo: 0,
      comissaoPercentual: 0,
      comissaoAtiva: false,
    };

    const response = await create({});
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("email do jogador");

    const participations = await db.participacao.findMany({ where: { jogoId } });
    expect(participations).toHaveLength(0);
  });

  it("limita a auto-compra POS do vendedor e não gera auto-comissão", async () => {
    await db.user.update({
      where: { id: seller.id },
      data: { comissaoAtiva: true, comissaoPercentual: 10 },
    });
    auth.user = {
      id: seller.id,
      email: seller.email,
      nome: seller.nome,
      role: "vendedor",
      aldeiaId: aldeia.id,
      saldo: 0,
      comissaoPercentual: 10,
      comissaoAtiva: true,
    };

    const first = await create({});
    expect(first.status).toBe(201);
    const second = await create({});
    expect(second.status).toBe(400);
    expect((await second.json()).error).toContain("Limite de participações excedido");
    expect(await db.participacao.count({ where: { jogoId, userId: seller.id } })).toBe(1);
    expect(await db.transacao.count({ where: { userId: seller.id, tipo: "comissao" } })).toBe(0);
  });

  it("aplica limitePorUsuario ao comprador final em vendas POS", async () => {
    auth.user = {
      id: seller.id,
      email: seller.email,
      nome: seller.nome,
      role: "vendedor",
      aldeiaId: aldeia.id,
      saldo: 0,
      comissaoPercentual: 0,
      comissaoAtiva: false,
    };
    const buyer = { nome: "Jogador POS", email: TEST_PREFIX + "-buyer@example.test", telefone: "912345678" };
    const first = await create({ dadosCliente: buyer });
    expect(first.status).toBe(201);
    const second = await create({ dadosCliente: buyer });
    expect(second.status).toBe(400);
    expect((await second.json()).error).toContain("Limite de participações excedido");
    expect(await db.participacao.count({ where: { jogoId, emailCliente: buyer.email } })).toBe(1);
  });

  it("rejeita usar o email do próprio operador como se fosse o jogador", async () => {
    auth.user = {
      id: seller.id,
      email: seller.email,
      nome: seller.nome,
      role: "vendedor",
      aldeiaId: aldeia.id,
      saldo: 0,
      comissaoPercentual: 0,
      comissaoAtiva: false,
    };

    const response = await create({
      dadosCliente: {
        nome: "Vendedor",
        email: seller.email,
        telefone: "912345678",
      },
    });
    expect(response.status).toBe(400);
    const participations = await db.participacao.findMany({ where: { jogoId } });
    expect(participations).toHaveLength(0);
  });
});
