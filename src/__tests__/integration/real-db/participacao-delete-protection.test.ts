// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-participacao-delete-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; nome: string; role: string; aldeiaId: string | null },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));

describe("DELETE /api/participacoes/[id] — preservação de evidência financeira", () => {
  let db: Awaited<ReturnType<typeof getPostgresPrisma>>;
  let DELETE: typeof import("@/app/api/participacoes/[id]/route").DELETE;
  let aldeia: { id: string };
  let admin: { id: string; email: string; nome: string };
  let cliente: { id: string };
  let jogoId: string;
  let paidParticipationId: string;
  let pendingParticipationId: string;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    db = await getPostgresPrisma();
    ({ DELETE } = await import("@/app/api/participacoes/[id]/route"));

    aldeia = await db.aldeia.create({
      data: { nome: `Aldeia delete guard ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-aldeia`, tipoOrganizacao: "aldeia" },
    });
    admin = await db.user.create({
      data: {
        nome: `Admin delete guard ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-admin@example.test`,
        password: "test-only",
        role: "aldeia_admin",
        aldeiaId: aldeia.id,
        saldoCents: 0,
      },
      select: { id: true, email: true, nome: true },
    });
    const permission = await db.permission.upsert({
      where: { key: "MANAGE_ALDEIA" },
      create: { key: "MANAGE_ALDEIA", description: "Gerir aldeia" },
      update: {},
    });
    await db.userPermission.create({
      data: {
        userId: admin.id,
        permissionId: permission.id,
        aldeiaId: aldeia.id,
        allow: true,
      },
    });

    cliente = await db.user.create({
      data: {
        nome: `Cliente delete guard ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-cliente@example.test`,
        password: "test-only",
        role: "user",
        saldoCents: 0,
      },
      select: { id: true },
    });
    const evento = await db.evento.create({
      data: {
        nome: `Evento delete guard ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-evento`,
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: `Rifa delete guard ${TEST_PREFIX}`,
        tipo: "rifa",
        configuracao: JSON.stringify({}),
        precoCents: 100,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
      select: { id: true },
    });
    jogoId = jogo.id;

    paidParticipationId = (await db.participacao.create({
      data: {
        jogoId,
        userId: cliente.id,
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        dadosParticipacao: JSON.stringify({ numero: 1 }),
      },
      select: { id: true },
    })).id;
    await db.numeroVendido.create({
      data: { jogoId, numero: 1, participacaoId: paidParticipationId },
    });
    await db.transacao.create({
      data: {
        userId: cliente.id,
        valorCents: -100,
        tipo: "pagamento_jogo",
        descricao: "Compra de participação de teste",
        referencia: paidParticipationId,
      },
    });

    pendingParticipationId = (await db.participacao.create({
      data: {
        jogoId,
        userId: cliente.id,
        valorPagoCents: 100,
        metodoPagamento: "stripe",
        estadoPagamento: "pendente",
        referenciaPagamento: `${TEST_PREFIX}-pi-pending`,
        dadosParticipacao: JSON.stringify({ numero: 2 }),
      },
      select: { id: true },
    })).id;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  async function deleteParticipation(id: string) {
    const request = new NextRequest(`http://localhost/api/participacoes/${id}`, {
      method: "DELETE",
    });
    return DELETE(request, { params: Promise.resolve({ id }) });
  }

  beforeEach(() => {
    auth.user = {
      id: admin.id,
      email: admin.email,
      nome: admin.nome,
      role: "aldeia_admin",
      aldeiaId: aldeia.id,
    };
  });

  it("não elimina uma participação paga nem desassocia números e Ledger", async () => {
    const response = await deleteParticipation(paidParticipationId);
    expect(response.status).toBe(409);

    const [participation, soldNumber, ledger] = await Promise.all([
      db.participacao.findUnique({ where: { id: paidParticipationId }, select: { id: true } }),
      db.numeroVendido.findUnique({
        where: { jogoId_numero: { jogoId, numero: 1 } },
        select: { participacaoId: true },
      }),
      db.transacao.findFirst({
        where: { userId: cliente.id, referencia: paidParticipationId },
        select: { id: true },
      }),
    ]);

    expect(participation?.id).toBe(paidParticipationId);
    expect(soldNumber?.participacaoId).toBe(paidParticipationId);
    expect(ledger).not.toBeNull();
  });

  it("não elimina uma participação pendente com pagamento externo em curso", async () => {
    const response = await deleteParticipation(pendingParticipationId);
    expect(response.status).toBe(409);
    const participation = await db.participacao.findUnique({
      where: { id: pendingParticipationId },
      select: { id: true, estadoPagamento: true, referenciaPagamento: true },
    });
    expect(participation).toEqual({
      id: pendingParticipationId,
      estadoPagamento: "pendente",
      referenciaPagamento: `${TEST_PREFIX}-pi-pending`,
    });
  });
});
