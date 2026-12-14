// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  getPrisma,
  setupTestDatabase,
  teardownTestDatabase,
} from "../../helpers/test-db";

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; nome: string; role: string; aldeiaId: string | null },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));
vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: async () => null,
}));
const auditMock = vi.hoisted(() => ({
  logAuditInTransaction: vi.fn(async () => undefined),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  logAuditInTransaction: auditMock.logAuditInTransaction,
}));

describe("POST /api/admin/convert-prize — atomicidade e validação", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let POST: typeof import("@/app/api/admin/convert-prize/route").POST;
  let aldeiaId: string;
  let admin: { id: string; email: string; nome: string };
  let player: { id: string; email: string };
  let gameId: string;

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ POST } = await import("@/app/api/admin/convert-prize/route"));

    const aldeia = await db.aldeia.create({
      data: { nome: "Aldeia conversão prémio", slug: "aldeia-conversao-premio", tipoOrganizacao: "aldeia" },
      select: { id: true },
    });
    aldeiaId = aldeia.id;
    admin = await db.user.create({
      data: {
        nome: "Admin conversão",
        email: "admin-conversao@example.test",
        password: "test-only",
        role: "aldeia_admin",
        aldeiaId,
        saldoCents: 0,
      },
      select: { id: true, email: true, nome: true },
    });
    player = await db.user.create({
      data: {
        nome: "Jogador conversão",
        email: "jogador-conversao@example.test",
        password: "test-only",
        role: "user",
        emailVerificado: true,
        saldoCents: 0,
      },
      select: { id: true, email: true },
    });
    const evento = await db.evento.create({
      data: {
        nome: "Evento conversão",
        slug: "evento-conversao-premio",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId,
      },
      select: { id: true },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: "Rifa conversão",
        tipo: "rifa",
        configuracao: JSON.stringify({
          premios: [{ nome: "Prémio conversão", valorDinheiroAlternativeCents: 2500 }],
        }),
        precoCents: 100,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
      select: { id: true },
    });
    gameId = jogo.id;
    auth.user = { ...admin, role: "aldeia_admin", aldeiaId };
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  async function createWinner(overrides: Record<string, unknown> = {}) {
    return db.participacao.create({
      data: {
        jogoId: gameId,
        userId: player.id,
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        dadosParticipacao: JSON.stringify({ numero: 1 }),
        ...overrides,
      },
      select: { id: true },
    });
  }

  function request(participacaoId: string, valor = 25) {
    return new NextRequest("http://localhost/api/admin/convert-prize", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        participacaoId,
        valor,
        observacoes: "Conversão validada em teste",
      }),
    });
  }

  async function convert(participacaoId: string, valor = 25) {
    return POST(request(participacaoId, valor));
  }

  it("rejeita valor com fracção de cêntimo sem creditar a carteira", async () => {
    const participation = await createWinner();
    const response = await convert(participation.id, 25.001);
    const [updatedPlayer, updatedParticipation, transactions] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: player.id }, select: { saldoCents: true } }),
      db.participacao.findUniqueOrThrow({
        where: { id: participation.id },
        select: { premioEntregue: true },
      }),
      db.transacao.findMany({
        where: { userId: player.id, referencia: participation.id, tipo: "premio_dinheiro" },
      }),
    ]);

    expect(response.status).toBe(400);
    expect(updatedPlayer.saldoCents).toBe(0);
    expect(updatedParticipation.premioEntregue).toBe(false);
    expect(transactions).toHaveLength(0);
  });

  it("cria um único crédito e um único Ledger numa conversão válida", async () => {
    const participation = await createWinner();
    const response = await convert(participation.id);
    const [updatedPlayer, updatedParticipation, transactions] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: player.id }, select: { saldoCents: true } }),
      db.participacao.findUniqueOrThrow({
        where: { id: participation.id },
        select: { premioEntregue: true },
      }),
      db.transacao.findMany({
        where: { userId: player.id, referencia: participation.id, tipo: "premio_dinheiro" },
      }),
    ]);

    expect(response.status).toBe(200);
    expect(updatedPlayer.saldoCents).toBe(2500);
    expect(updatedParticipation.premioEntregue).toBe(true);
    expect(transactions).toHaveLength(1);
    expect(transactions[0].valorCents).toBe(2500);
  });

  it("impede dois créditos concorrentes para a mesma participação", async () => {
    const participation = await createWinner();
    const responses = await Promise.all([
      convert(participation.id),
      convert(participation.id),
    ]);
    const statuses = responses.map((response) => response.status).sort();
    const [updatedPlayer, transactions] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: player.id }, select: { saldoCents: true } }),
      db.transacao.findMany({
        where: { userId: player.id, referencia: participation.id, tipo: "premio_dinheiro" },
      }),
    ]);

    expect(statuses).toEqual([200, 409]);
    expect(updatedPlayer.saldoCents).toBe(5000);
    expect(transactions).toHaveLength(1);
  });

  it("não converte prémio de raspadinha antes da revelação", async () => {
    const scratchGame = await db.jogo.create({
      data: {
        nome: "Raspadinha conversão",
        tipo: "raspadinha",
        configuracao: JSON.stringify({
          premios: [{ nome: "Prémio conversão", valorDinheiroAlternativeCents: 2500 }],
        }),
        precoCents: 100,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: (await db.jogo.findUniqueOrThrow({ where: { id: gameId }, select: { eventoId: true } })).eventoId,
      },
      select: { id: true },
    });
    const participation = await createWinner({
      jogoId: scratchGame.id,
      revelado: false,
      resultadoRaspe: "Prémio conversão",
    });
    const response = await convert(participation.id);
    const [updatedPlayer, updatedParticipation] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: player.id }, select: { saldoCents: true } }),
      db.participacao.findUniqueOrThrow({
        where: { id: participation.id },
        select: { premioEntregue: true },
      }),
    ]);

    expect(response.status).toBe(409);
    expect(updatedPlayer.saldoCents).toBe(5000);
    expect(updatedParticipation.premioEntregue).toBe(false);
  });

  it("não associa um bilhete POS a uma conta por email não confirmado", async () => {
    const unverified = await db.user.create({
      data: {
        nome: "Conta email não confirmado",
        email: "email-nao-confirmado-conversao@example.test",
        password: "test-only",
        role: "user",
        emailVerificado: false,
        saldoCents: 0,
      },
      select: { email: true },
    });
    const participation = await createWinner({
      userId: null,
      emailCliente: unverified.email,
    });
    const response = await convert(participation.id);
    expect(response.status).toBe(400);
  });

  it("não associa um bilhete POS a uma conta apenas por telefone", async () => {
    await db.user.create({
      data: {
        nome: "Conta telefone não confirmado",
        email: "telefone-nao-confirmado-conversao@example.test",
        telefone: "912345678",
        password: "test-only",
        role: "user",
        emailVerificado: false,
        saldoCents: 0,
      },
      select: { id: true },
    });
    const participation = await createWinner({
      userId: null,
      emailCliente: null,
      telefoneCliente: "912345678",
    });
    const response = await convert(participation.id);
    expect(response.status).toBe(400);
  });

  it("falha da auditoria dentro da transacção não credita saldo nem ledger", async () => {
    const participation = await createWinner();
    const saldoAntes = (
      await db.user.findUniqueOrThrow({
        where: { id: player.id },
        select: { saldoCents: true },
      })
    ).saldoCents;
    auditMock.logAuditInTransaction.mockRejectedValueOnce(
      new Error("falha de auditoria forçada")
    );
    const response = await convert(participation.id);
    expect(response.status).toBe(500);
    const [updatedPlayer, updatedParticipation, transactions] = await Promise.all([
      db.user.findUniqueOrThrow({
        where: { id: player.id },
        select: { saldoCents: true },
      }),
      db.participacao.findUniqueOrThrow({
        where: { id: participation.id },
        select: { premioEntregue: true },
      }),
      db.transacao.findMany({
        where: { userId: player.id, referencia: participation.id, tipo: "premio_dinheiro" },
      }),
    ]);
    expect(updatedPlayer.saldoCents).toBe(saldoAntes);
    expect(updatedParticipation.premioEntregue).toBe(false);
    expect(transactions).toHaveLength(0);
  });
});
