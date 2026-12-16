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

describe("PUT /api/participacoes/[id] — entrega de prémio atómica", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let PUT: typeof import("@/app/api/participacoes/[id]/route").PUT;
  let aldeia: { id: string };
  let admin: { id: string; email: string; nome: string };
  let participacaoId: string;
  let scratchParticipationId: string;

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ PUT } = await import("@/app/api/participacoes/[id]/route"));

    aldeia = await db.aldeia.create({
      data: { nome: "Aldeia prize delivery", slug: "aldeia-prize-delivery", tipoOrganizacao: "aldeia" },
    });
    admin = await db.user.create({
      data: {
        nome: "Admin prize delivery",
        email: "admin-prize-delivery@example.test",
        password: "test-only",
        role: "aldeia_admin",
        aldeiaId: aldeia.id,
        saldo: 0,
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

    const cliente = await db.user.create({
      data: {
        nome: "Cliente vencedor",
        email: "cliente-vencedor@example.test",
        password: "test-only",
        role: "user",
        saldo: 0,
      },
      select: { id: true },
    });
    const evento = await db.evento.create({
      data: {
        nome: "Evento prize delivery",
        slug: "evento-prize-delivery",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: "Rifa prize delivery",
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
        userId: cliente.id,
        valorPago: 1,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        dadosParticipacao: JSON.stringify({ numero: 1 }),
      },
      select: { id: true },
    })).id;

    const scratchGame = await db.jogo.create({
      data: {
        nome: "Raspadinha prize delivery",
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [{ nome: "Prémio secreto", valorDinheiroAlternative: 20 }] }),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
      select: { id: true },
    });
    scratchParticipationId = (await db.participacao.create({
      data: {
        jogoId: scratchGame.id,
        userId: cliente.id,
        valorPago: 1,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: false,
        resultadoRaspe: "Prémio secreto",
        dadosParticipacao: JSON.stringify({ grid: Array.from({ length: 9 }, () => ({ nome: "Prémio secreto" })) }),
      },
      select: { id: true },
    })).id;
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  function request(body: unknown) {
    return new NextRequest(`http://localhost/api/participacoes/${participacaoId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("rejeita alteração genérica do estado financeiro sem tocar na participação", async () => {
    auth.user = {
      id: admin.id,
      email: admin.email,
      nome: admin.nome,
      role: "aldeia_admin",
      aldeiaId: aldeia.id,
    };
    const response = await PUT(request({ estadoPagamento: "reembolsado" }), {
      params: Promise.resolve({ id: participacaoId }),
    });
    expect(response.status).toBe(400);
    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: participacaoId },
      select: { estadoPagamento: true, premioEntregue: true },
    });
    expect(participation.estadoPagamento).toBe("concluido");
    expect(participation.premioEntregue).toBe(false);
  });

  it("regista uma única entrega e o respectivo audit log em pedidos concorrentes", async () => {
    auth.user = {
      id: admin.id,
      email: admin.email,
      nome: admin.nome,
      role: "aldeia_admin",
      aldeiaId: aldeia.id,
    };
    const body = {
      premioEntregue: true,
      metodoEntrega: "presencial",
      observacoes: "Entregue ao vencedor",
    };
    const responses = await Promise.all([
      PUT(request(body), { params: Promise.resolve({ id: participacaoId }) }),
      PUT(request(body), { params: Promise.resolve({ id: participacaoId }) }),
    ]);

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    expect(responses.every((response) => [200, 409].includes(response.status))).toBe(true);

    const [participation, auditEntries] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: participacaoId },
        select: { premioEntregue: true },
      }),
      db.alteracaoParticipacao.findMany({
        where: { participacaoId, tipoAlteracao: "entrega_premio" },
      }),
    ]);
    expect(participation.premioEntregue).toBe(true);
    expect(auditEntries).toHaveLength(1);
  });

  it("não regista a entrega de uma raspadinha antes da revelação pelo jogador", async () => {
    auth.user = {
      id: admin.id,
      email: admin.email,
      nome: admin.nome,
      role: "aldeia_admin",
      aldeiaId: aldeia.id,
    };
    const response = await PUT(
      new NextRequest(`http://localhost/api/participacoes/${scratchParticipationId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          premioEntregue: true,
          metodoEntrega: "presencial",
          observacoes: "Tentativa antes da revelação",
        }),
      }),
      { params: Promise.resolve({ id: scratchParticipationId }) },
    );
    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: scratchParticipationId },
      select: { premioEntregue: true, revelado: true },
    });
    expect(response.status).toBe(409);
    expect(participation.revelado).toBe(false);
    expect(participation.premioEntregue).toBe(false);
  });

  it("não permite anular uma entrega sem um fluxo de estorno financeiro", async () => {
    auth.user = {
      id: admin.id,
      email: admin.email,
      nome: admin.nome,
      role: "aldeia_admin",
      aldeiaId: aldeia.id,
    };
    const response = await PUT(request({
      premioEntregue: false,
      observacoes: "Tentativa de anulação sem estorno",
    }), {
      params: Promise.resolve({ id: participacaoId }),
    });

    expect(response.status).toBe(409);
    const [participation, auditEntries] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: participacaoId },
        select: { premioEntregue: true },
      }),
      db.alteracaoParticipacao.findMany({
        where: { participacaoId, tipoAlteracao: { in: ["entrega_premio", "desfazer_entrega_premio"] } },
      }),
    ]);
    expect(participation.premioEntregue).toBe(true);
    expect(auditEntries).toHaveLength(1);
    expect(auditEntries[0].tipoAlteracao).toBe("entrega_premio");
  });
});
