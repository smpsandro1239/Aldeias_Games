// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-proof-public-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => null,
}));

describe("GET /api/participacoes/[id]/prova — minimização de identidade pública", () => {
  let db: Awaited<ReturnType<typeof getPostgresPrisma>>;
  let GET: typeof import("@/app/api/participacoes/[id]/prova/route").GET;
  let participacaoId: string;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    db = await getPostgresPrisma();
    ({ GET } = await import("@/app/api/participacoes/[id]/prova/route"));

    const aldeia = await db.aldeia.create({
      data: { nome: `Aldeia prova pública ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-aldeia`, tipoOrganizacao: "aldeia" },
    });
    const [cliente, vendedor] = await Promise.all([
      db.user.create({
        data: {
          nome: "Nome privado do cliente",
          email: `${TEST_PREFIX}-cliente@example.test`,
          password: "test-only",
          role: "user",
          saldo: 0,
        },
        select: { id: true },
      }),
      db.user.create({
        data: {
          nome: "Nome privado do vendedor",
          email: `${TEST_PREFIX}-vendedor@example.test`,
          password: "test-only",
          role: "vendedor",
          aldeiaId: aldeia.id,
          saldo: 0,
        },
        select: { id: true },
      }),
    ]);
    const evento = await db.evento.create({
      data: {
        nome: `Evento prova pública ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-evento`,
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: `Rifa prova pública ${TEST_PREFIX}`,
        tipo: "rifa",
        configuracao: JSON.stringify({}),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
      select: { id: true },
    });
    participacaoId = (await db.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: cliente.id,
        vendedorId: vendedor.id,
        nomeCliente: "Nome privado do cliente",
        valorPago: 1,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        dadosParticipacao: JSON.stringify({ numero: 1 }),
        hashParticipacao: `${TEST_PREFIX}-hash`,
      },
      select: { id: true },
    })).id;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  it("não devolve nome do cliente nem nome do vendedor a um visitante anónimo", async () => {
    const request = new NextRequest(
      `http://localhost/api/participacoes/${participacaoId}/prova`,
      { method: "GET" },
    );
    const response = await GET(request, { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(200);

    const payload = await response.json();
    expect(payload.nomeCliente).toBeNull();
    expect(payload.vendedor).toBeNull();
    expect(payload.hash).toBe(`${TEST_PREFIX}-hash`);
  });
});
