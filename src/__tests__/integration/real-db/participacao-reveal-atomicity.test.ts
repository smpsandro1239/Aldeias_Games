// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-reveal-atomicity-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; role: string; aldeiaId: string | null },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));

describe("POST /api/participacoes/[id]/revelar — ownership e concorrência", () => {
  let db: Awaited<ReturnType<typeof getPostgresPrisma>>;
  let POST: typeof import("@/app/api/participacoes/[id]/revelar/route").POST;
  let owner: { id: string; email: string };
  let otherUser: { id: string; email: string };
  let participacaoId: string;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    db = await getPostgresPrisma();
    ({ POST } = await import("@/app/api/participacoes/[id]/revelar/route"));

    owner = await db.user.create({
      data: {
        nome: "Owner reveal",
        email: `${TEST_PREFIX}-owner@example.test`,
        password: "test-only",
        role: "user",
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    otherUser = await db.user.create({
      data: {
        nome: "Other reveal",
        email: `${TEST_PREFIX}-other@example.test`,
        password: "test-only",
        role: "user",
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    const aldeia = await db.aldeia.create({
      data: { nome: `Aldeia reveal ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-aldeia`, tipoOrganizacao: "aldeia" },
    });
    const evento = await db.evento.create({
      data: {
        nome: `Evento reveal ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-evento`,
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: "Rifa reveal",
        tipo: "rifa",
        configuracao: JSON.stringify({}),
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
        userId: owner.id,
        valorPago: 1,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        revelado: false,
        dadosParticipacao: JSON.stringify({ numero: 1 }),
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

  it("impede que outro utilizador revele a participação", async () => {
    auth.user = { id: otherUser.id, email: otherUser.email, role: "user", aldeiaId: null };
    const response = await POST(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(403);
    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: participacaoId },
      select: { revelado: true },
    });
    expect(participation.revelado).toBe(false);
  });

  it("permite no máximo uma revelação bem-sucedida em chamadas concorrentes", async () => {
    auth.user = { id: owner.id, email: owner.email, role: "user", aldeiaId: null };

    const responses = await Promise.all([
      POST(request(), { params: Promise.resolve({ id: participacaoId }) }),
      POST(request(), { params: Promise.resolve({ id: participacaoId }) }),
    ]);

    // A segunda chamada pode receber 200 idempotente (alreadyRevealed),
    // mas só uma chamada pode efectuar a transição false -> true.
    expect(responses.every((response) => response.status === 200)).toBe(true);
    const bodies = await Promise.all(responses.map((response) => response.json()));
    expect(bodies.filter((body) => body.alreadyRevealed === true)).toHaveLength(1);
    expect(bodies.every((body) => body.success === true)).toBe(true);

    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: participacaoId },
      select: { revelado: true, dataRevelacao: true },
    });
    expect(participation.revelado).toBe(true);
    expect(participation.dataRevelacao).toBeInstanceOf(Date);
  });
});
