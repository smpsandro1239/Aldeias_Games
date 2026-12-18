// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-raspadinha-reveal-owner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const auth = vi.hoisted(() => ({
  user: null as null | {
    id: string;
    email: string;
    role: string;
    aldeiaId: string | null;
    emailVerificado?: boolean;
  },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));

describe("POST /api/participacoes/[id]/revelar — raspadinha do jogador", () => {
  let db: Awaited<ReturnType<typeof getPostgresPrisma>>;
  let POST: typeof import("@/app/api/participacoes/[id]/revelar/route").POST;
  let seller: { id: string; email: string };
  let buyer: { id: string; email: string };
  let participacaoId: string;
  const grid = Array.from({ length: 9 }, (_, index) => ({
    nome: index < 3 ? "Prémio" : "Nada",
    valorDinheiroAlternative: index < 3 ? 10 : 0,
  }));

  beforeAll(async () => {
    setupPostgresTestDatabase();
    db = await getPostgresPrisma();
    ({ POST } = await import("@/app/api/participacoes/[id]/revelar/route"));

    const aldeia = await db.aldeia.create({
      data: { nome: `Aldeia scratch reveal ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-aldeia`, tipoOrganizacao: "aldeia" },
    });
    seller = await db.user.create({
      data: {
        nome: `Seller scratch ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-seller@example.test`,
        password: "test-only",
        role: "vendedor",
        aldeiaId: aldeia.id,
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    buyer = await db.user.create({
      data: {
        nome: `Buyer scratch ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-buyer@example.test`,
        password: "test-only",
        role: "user",
        emailVerificado: false,
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    const evento = await db.evento.create({
      data: {
        nome: `Evento scratch reveal ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-evento`,
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: `Raspadinha scratch reveal ${TEST_PREFIX}`,
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [{ nome: "Prémio", valorDinheiroAlternative: 10 }] }),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
    });
    participacaoId = (await db.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: seller.id,
        vendedorId: seller.id,
        emailCliente: buyer.email,
        nomeCliente: "Buyer scratch",
        valorPagoCents: 100,
        metodoPagamento: "dinheiro",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: false,
        seedRaspe: "server-secret-seed",
        resultadoRaspe: "Prémio",
        dadosParticipacao: JSON.stringify({ grid, hasWin: true }),
      },
      select: { id: true },
    })).id;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  function request() {
    return new NextRequest(`http://localhost/api/participacoes/${participacaoId}/revelar`, {
      method: "POST",
    });
  }

  it("não permite ao vendedor revelar o resultado do bilhete vendido", async () => {
    auth.user = {
      id: seller.id,
      email: seller.email,
      role: "vendedor",
      aldeiaId: null,
    };
    const response = await POST(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(403);
    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: participacaoId },
      select: { revelado: true },
    });
    expect(participation.revelado).toBe(false);
  });

  it("não permite ao comprador usar email não verificado para revelar", async () => {
    auth.user = {
      id: buyer.id,
      email: buyer.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: false,
    };
    const response = await POST(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(403);
  });

  it("bloqueia a revelação depois de a participação ser estornada", async () => {
    await db.participacao.update({
      where: { id: participacaoId },
      data: { estadoPagamento: "reembolsado" },
    });
    auth.user = {
      id: buyer.id,
      email: buyer.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: true,
    };
    const response = await POST(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(409);
    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: participacaoId },
      select: { revelado: true, dataRevelacao: true },
    });
    expect(participation.revelado).toBe(false);
    expect(participation.dataRevelacao).toBeNull();
  });

  it("bloqueia a revelação enquanto o pagamento está pendente", async () => {
    await db.participacao.update({
      where: { id: participacaoId },
      data: { estadoPagamento: "pendente" },
    });
    auth.user = {
      id: buyer.id,
      email: buyer.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: true,
    };
    const response = await POST(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("confirmação integral do pagamento") });
    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: participacaoId },
      select: { revelado: true, dataRevelacao: true },
    });
    expect(participation.revelado).toBe(false);
    expect(participation.dataRevelacao).toBeNull();
  });

  it("permite ao comprador com email verificado revelar e receber o grid uma única vez", async () => {
    await db.participacao.update({
      where: { id: participacaoId },
      data: { estadoPagamento: "concluido" },
    });
    await db.user.update({
      where: { id: buyer.id },
      data: { emailVerificado: true },
    });
    auth.user = {
      id: buyer.id,
      email: buyer.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: true,
    };
    const [response, concurrentResponse] = await Promise.all([
      POST(request(), { params: Promise.resolve({ id: participacaoId }) }),
      POST(request(), { params: Promise.resolve({ id: participacaoId }) }),
    ]);
    expect([response.status, concurrentResponse.status].sort()).toEqual([200, 200]);
    const [payload, concurrentPayload] = await Promise.all([response.json(), concurrentResponse.json()]);
    expect(payload.grid).toEqual(grid);
    expect(concurrentPayload.grid).toEqual(grid);

    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: participacaoId },
      select: { revelado: true, dataRevelacao: true },
    });
    expect(participation.revelado).toBe(true);
    expect(participation.dataRevelacao).toBeInstanceOf(Date);

    const repeated = await POST(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(repeated.status).toBe(200);
    await expect(repeated.json()).resolves.toMatchObject({
      success: true,
      alreadyRevealed: true,
      grid,
    });
  });
});
