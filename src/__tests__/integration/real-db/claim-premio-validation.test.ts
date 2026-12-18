// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  getPrisma,
  setupTestDatabase,
  teardownTestDatabase,
} from "../../helpers/test-db";

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; role: string; aldeiaId: string | null; emailVerificado?: boolean },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));

describe("POST /api/participacoes/[id]/claim-premio — validação do claimType", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let POST: typeof import("@/app/api/participacoes/[id]/claim-premio/route").POST;
  let aldeiaA: { id: string };
  let aldeiaB: { id: string };
  let vendedor: { id: string; email: string };
  let cliente: { id: string };
  let superAdmin: { id: string; email: string };
  let emailClaimUser: { id: string; email: string };
  let participacaoId: string;
  let unrevealedParticipationId: string;
  let pendingPaymentParticipationId: string;
  let jogoAId: string;
  let superAdminNoAldeiaParticipationId: string;
  let superAdminWrongAldeiaParticipationId: string;
  let superAdminCorrectAldeiaParticipationId: string;
  let superAdminUnownedWalletParticipationId: string;
  let superAdminUnownedReplayParticipationId: string;
  let emailClaimParticipationId: string;

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ POST } = await import("@/app/api/participacoes/[id]/claim-premio/route"));

    aldeiaA = await db.aldeia.create({
      data: {
        nome: "Aldeia claim A",
        slug: "aldeia-claim-a",
        tipoOrganizacao: "aldeia",
      },
    });
    aldeiaB = await db.aldeia.create({
      data: {
        nome: "Aldeia claim B",
        slug: "aldeia-claim-b",
        tipoOrganizacao: "aldeia",
      },
    });

    const [evento] = await Promise.all([
      db.evento.create({
        data: {
          nome: "Evento claim B",
          slug: "evento-claim-b",
          dataInicio: new Date("2026-01-01T00:00:00.000Z"),
          dataFim: new Date("2027-01-01T00:00:00.000Z"),
          estado: "ativo",
          aldeiaId: aldeiaB.id,
        },
      }),
    ]);

    vendedor = await db.user.create({
      data: {
        nome: "Vendedor A",
        email: "vendedor-claim-a@example.test",
        password: "test-only",
        role: "vendedor",
        aldeiaId: aldeiaA.id,
        saldoCents: 0,
      },
      select: { id: true, email: true },
    });
    cliente = await db.user.create({
      data: {
        nome: "Cliente B",
        email: "cliente-claim-b@example.test",
        password: "test-only",
        role: "user",
        saldoCents: 0,
      },
      select: { id: true },
    });

    const jogo = await db.jogo.create({
      data: {
        nome: "Raspadinha claim B",
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [] }),
        precoCents: 100,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
    });

    const prize = { nome: "Prémio de teste", valorDinheiroAlternativeCents: 1000 };
    participacaoId = (await db.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: vendedor.id,
        emailCliente: vendedor.email,
        nomeCliente: "Vendedor A",
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: true,
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => prize),
        }),
      },
      select: { id: true },
    })).id;

    const eventoA = await db.evento.create({
      data: {
        nome: "Evento claim A",
        slug: "evento-claim-a",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeiaA.id,
      },
    });
    const jogoA = await db.jogo.create({
      data: {
        nome: "Raspadinha claim A",
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [] }),
        precoCents: 100,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: eventoA.id,
      },
      select: { id: true },
    });
    jogoAId = jogoA.id;

    unrevealedParticipationId = (await db.participacao.create({
      data: {
        jogoId: jogoAId,
        userId: vendedor.id,
        emailCliente: vendedor.email,
        nomeCliente: "Vendedor A",
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: false,
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => prize),
        }),
      },
      select: { id: true },
    })).id;

    pendingPaymentParticipationId = (await db.participacao.create({
      data: {
        jogoId: jogoAId,
        userId: vendedor.id,
        emailCliente: vendedor.email,
        nomeCliente: "Vendedor A — pagamento pendente",
        valorPagoCents: 100,
        metodoPagamento: "stripe",
        estadoPagamento: "pendente",
        ganhador: true,
        premioEntregue: false,
        revelado: true,
        dadosParticipacao: JSON.stringify({ grid: Array.from({ length: 9 }, () => prize) }),
      },
      select: { id: true },
    })).id;

    superAdmin = await db.user.create({
      data: {
        nome: "Super Admin claim",
        email: "super-admin-claim@example.test",
        password: "test-only",
        role: "super_admin",
        aldeiaId: aldeiaB.id,
        saldoCents: 0,
      },
      select: { id: true, email: true },
    });

    const createSuperAdminParticipation = async () => (await db.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: superAdmin.id,
        emailCliente: superAdmin.email,
        nomeCliente: "Cliente do prémio",
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: true,
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => prize),
        }),
      },
      select: { id: true },
    })).id;

    superAdminNoAldeiaParticipationId = await createSuperAdminParticipation();
    superAdminWrongAldeiaParticipationId = await createSuperAdminParticipation();
    superAdminCorrectAldeiaParticipationId = await createSuperAdminParticipation();

    const createUnownedParticipation = async () => (await db.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: cliente.id,
        emailCliente: "cliente-claim-b@example.test",
        nomeCliente: "Cliente B",
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: true,
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => prize),
        }),
      },
      select: { id: true },
    })).id;

    superAdminUnownedWalletParticipationId = await createUnownedParticipation();
    superAdminUnownedReplayParticipationId = await createUnownedParticipation();

    emailClaimUser = await db.user.create({
      data: {
        nome: "Cliente email por verificar",
        email: "cliente-email-claim@example.test",
        password: "test-only",
        role: "user",
        emailVerificado: false,
        saldoCents: 0,
      },
      select: { id: true, email: true },
    });
    await db.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: cliente.id,
        emailCliente: emailClaimUser.email,
        nomeCliente: "Cliente email por verificar",
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: true,
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => prize),
        }),
      },
      select: { id: true },
    }).then((participacao) => {
      emailClaimParticipationId = participacao.id;
    });
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it("bloqueia a reclamação do prémio enquanto o pagamento está pendente", async () => {
    auth.user = {
      id: vendedor.id,
      email: vendedor.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };
    const request = new NextRequest(
      `http://localhost/api/participacoes/${pendingPaymentParticipationId}/claim-premio`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimType: "carteira" }),
      },
    );
    const response = await POST(request, {
      params: Promise.resolve({ id: pendingPaymentParticipationId }),
    });
    const [participation, transactions] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: pendingPaymentParticipationId },
        select: { premioEntregue: true },
      }),
      db.transacao.findMany({
        where: { userId: vendedor.id, referencia: pendingPaymentParticipationId },
      }),
    ]);
    expect(response.status).toBe(409);
    expect(participation.premioEntregue).toBe(false);
    expect(transactions).toHaveLength(0);
  });

  it("bloqueia a reclamação do prémio antes da revelação do jogador", async () => {
    auth.user = {
      id: vendedor.id,
      email: vendedor.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };
    const request = new NextRequest(
      `http://localhost/api/participacoes/${unrevealedParticipationId}/claim-premio`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimType: "carteira" }),
      },
    );
    const response = await POST(request, {
      params: Promise.resolve({ id: unrevealedParticipationId }),
    });
    const [participation, transactions] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: unrevealedParticipationId },
        select: { premioEntregue: true },
      }),
      db.transacao.findMany({
        where: { userId: vendedor.id, referencia: unrevealedParticipationId },
      }),
    ]);
    expect(response.status).toBe(409);
    expect(participation.premioEntregue).toBe(false);
    expect(transactions).toHaveLength(0);
  });

  it("rejeita claimType desconhecido sem creditar a carteira do vendedor nem marcar o prémio", async () => {
    auth.user = {
      id: vendedor.id,
      email: vendedor.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };

    const request = new NextRequest(
      `http://localhost/api/participacoes/${participacaoId}/claim-premio`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimType: "tipo_inventado" }),
      },
    );

    const response = await POST(request, { params: Promise.resolve({ id: participacaoId }) });

    const [updatedSeller, transacoes, participacao] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: vendedor.id }, select: { saldoCents: true } }),
      db.transacao.findMany({ where: { userId: vendedor.id, referencia: participacaoId } }),
      db.participacao.findUniqueOrThrow({
        where: { id: participacaoId },
        select: { premioEntregue: true },
      }),
    ]);

    expect(response.status).toBe(400);
    expect(updatedSeller.saldoCents).toBe(0);
    expect(transacoes).toHaveLength(0);
    expect(participacao.premioEntregue).toBe(false);
  });

  it("rejeita operador da aldeia A a reclamar para a própria carteira um prémio da aldeia B", async () => {
    auth.user = {
      id: vendedor.id,
      email: vendedor.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };

    const request = new NextRequest(
      `http://localhost/api/participacoes/${participacaoId}/claim-premio`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimType: "jogar_novamente" }),
      },
    );

    const response = await POST(request, { params: Promise.resolve({ id: participacaoId }) });

    const [updatedSeller, transacoes, participacao] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: vendedor.id }, select: { saldoCents: true } }),
      db.transacao.findMany({ where: { userId: vendedor.id, referencia: participacaoId } }),
      db.participacao.findUniqueOrThrow({
        where: { id: participacaoId },
        select: { premioEntregue: true },
      }),
    ]);

    expect(response.status).toBe(403);
    expect(updatedSeller.saldoCents).toBe(0);
    expect(transacoes).toHaveLength(0);
    expect(participacao.premioEntregue).toBe(false);
  });

  it("rejeita super-admin sem aldeia de destino no claim para cofre", async () => {
    auth.user = {
      id: superAdmin.id,
      email: superAdmin.email,
      role: "super_admin",
      aldeiaId: null,
    };
    const request = new NextRequest(
      `http://localhost/api/participacoes/${superAdminNoAldeiaParticipationId}/claim-premio`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimType: "cofre" }),
      },
    );
    const response = await POST(request, {
      params: Promise.resolve({ id: superAdminNoAldeiaParticipationId }),
    });
    const [participation, pedidos] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: superAdminNoAldeiaParticipationId },
        select: { premioEntregue: true },
      }),
      db.pedidoDepositoCofre.findMany({ where: { vendedorId: superAdmin.id } }),
    ]);
    expect(response.status).toBe(403);
    expect(participation.premioEntregue).toBe(false);
    expect(pedidos).toHaveLength(0);
  });

  it("rejeita super-admin com aldeia diferente da participação no claim para cofre", async () => {
    auth.user = {
      id: superAdmin.id,
      email: superAdmin.email,
      role: "super_admin",
      aldeiaId: aldeiaA.id,
    };
    const request = new NextRequest(
      `http://localhost/api/participacoes/${superAdminWrongAldeiaParticipationId}/claim-premio`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimType: "cofre" }),
      },
    );
    const response = await POST(request, {
      params: Promise.resolve({ id: superAdminWrongAldeiaParticipationId }),
    });
    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: superAdminWrongAldeiaParticipationId },
      select: { premioEntregue: true },
    });
    expect(response.status).toBe(403);
    expect(participation.premioEntregue).toBe(false);
  });

  it("cria pedido de cofre no tenant correcto antes de marcar o prémio como entregue", async () => {
    auth.user = {
      id: superAdmin.id,
      email: superAdmin.email,
      role: "super_admin",
      aldeiaId: aldeiaB.id,
    };
    const request = new NextRequest(
      `http://localhost/api/participacoes/${superAdminCorrectAldeiaParticipationId}/claim-premio`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimType: "cofre" }),
      },
    );
    const response = await POST(request, {
      params: Promise.resolve({ id: superAdminCorrectAldeiaParticipationId }),
    });
    const payload = await response.json();
    const [participation, pedido] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: superAdminCorrectAldeiaParticipationId },
        select: { premioEntregue: true },
      }),
      db.pedidoDepositoCofre.findFirst({
        where: { vendedorId: superAdmin.id, aldeiaId: aldeiaB.id },
      }),
    ]);
    expect(response.status).toBe(200);
    expect(payload.pedidoDepositoId).toBeTruthy();
    expect(participation.premioEntregue).toBe(true);
    expect(pedido).not.toBeNull();
  });

  it("não aceita email coincidente como titularidade sem email verificado", async () => {
    auth.user = {
      id: emailClaimUser.id,
      email: emailClaimUser.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: false,
    };
    const request = new NextRequest(
      `http://localhost/api/participacoes/${emailClaimParticipationId}/claim-premio`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) },
    );
    const response = await POST(request, {
      params: Promise.resolve({ id: emailClaimParticipationId }),
    });
    const participation = await db.participacao.findUniqueOrThrow({
      where: { id: emailClaimParticipationId },
      select: { premioEntregue: true },
    });
    expect(response.status).toBe(403);
    expect(participation.premioEntregue).toBe(false);
  });

  it("permite titularidade por email apenas depois da verificação e credita o jogador", async () => {
    await db.user.update({
      where: { id: emailClaimUser.id },
      data: { emailVerificado: true },
    });
    auth.user = {
      id: emailClaimUser.id,
      email: emailClaimUser.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: true,
    };
    const request = new NextRequest(
      `http://localhost/api/participacoes/${emailClaimParticipationId}/claim-premio`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) },
    );
    const response = await POST(request, {
      params: Promise.resolve({ id: emailClaimParticipationId }),
    });
    const [player, participation, transactions] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: emailClaimUser.id }, select: { saldoCents: true } }),
      db.participacao.findUniqueOrThrow({
        where: { id: emailClaimParticipationId },
        select: { premioEntregue: true },
      }),
      db.transacao.findMany({
        where: { userId: emailClaimUser.id, referencia: emailClaimParticipationId },
      }),
    ]);
    expect(response.status).toBe(200);
    expect(player.saldoCents).toBe(1000);
    expect(participation.premioEntregue).toBe(true);
    expect(transactions).toHaveLength(1);
  });
  it("não permite super-admin creditar na própria carteira prémio pertencente a terceiro", async () => {
    auth.user = {
      id: superAdmin.id,
      email: superAdmin.email,
      role: "super_admin",
      aldeiaId: null,
    };

    for (const [id, claimType] of [
      [superAdminUnownedWalletParticipationId, "carteira"],
      [superAdminUnownedReplayParticipationId, "jogar_novamente"],
    ] as const) {
      const request = new NextRequest(
        `http://localhost/api/participacoes/${id}/claim-premio`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ claimType }),
        },
      );
      const response = await POST(request, { params: Promise.resolve({ id }) });
      expect(response.status).toBe(403);

      const participation = await db.participacao.findUniqueOrThrow({
        where: { id },
        select: { premioEntregue: true },
      });
      expect(participation.premioEntregue).toBe(false);
    }

    const [updatedAdmin, transactions] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: superAdmin.id }, select: { saldoCents: true } }),
      db.transacao.findMany({ where: { userId: superAdmin.id } }),
    ]);
    expect(updatedAdmin.saldoCents).toBe(0);
    expect(transactions).toHaveLength(0);
  });

  it("regista falha do claim no AuditLog sem alterar saldo nem marcar o prémio", async () => {
    auth.user = {
      id: vendedor.id,
      email: vendedor.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };
    const prize = { nome: "Prémio falha audit", valorDinheiroAlternativeCents: 1000 };
    const failedParticipation = await db.participacao.create({
      data: {
        jogoId: jogoAId,
        userId: vendedor.id,
        emailCliente: vendedor.email,
        nomeCliente: "Vendedor A — falha simulada",
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: true,
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => prize),
        }),
      },
      select: { id: true },
    });

    const balanceBefore = (await db.user.findUniqueOrThrow({
      where: { id: vendedor.id },
      select: { saldoCents: true },
    })).saldoCents;

    const transactionSpy = vi.spyOn(db, "$transaction").mockRejectedValueOnce(
      new Error("FORCED_CLAIM_TRANSACTION_FAILURE"),
    );

    try {
      const request = new NextRequest(
        `http://localhost/api/participacoes/${failedParticipation.id}/claim-premio`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ claimType: "carteira" }),
        },
      );
      const response = await POST(request, {
        params: Promise.resolve({ id: failedParticipation.id }),
      });
      expect(response.status).toBe(500);
    } finally {
      transactionSpy.mockRestore();
    }

    const [participation, seller, transactions, audit] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: failedParticipation.id },
        select: { premioEntregue: true },
      }),
      db.user.findUniqueOrThrow({
        where: { id: vendedor.id },
        select: { saldoCents: true },
      }),
      db.transacao.findMany({
        where: { userId: vendedor.id, referencia: failedParticipation.id },
      }),
      db.auditLog.findMany({
        where: {
          action: "CLAIM_PREMIO_FALHADO",
          resourceId: failedParticipation.id,
          userId: vendedor.id,
        },
      }),
    ]);

    expect(participation.premioEntregue).toBe(false);
    expect(seller.saldoCents).toBe(balanceBefore);
    expect(transactions).toHaveLength(0);
    expect(audit).toHaveLength(1);
    expect(audit[0].metadata).toMatchObject({
      tipo: "carteira",
      erro: "FORCED_CLAIM_TRANSACTION_FAILURE",
    });
    expect((audit[0].metadata as { timestamp?: string }).timestamp).toBeTruthy();
  });

});
