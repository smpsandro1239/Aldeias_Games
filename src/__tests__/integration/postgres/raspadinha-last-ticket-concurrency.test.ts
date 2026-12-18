// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";

const auth = vi.hoisted(() => ({ users: new Map<string, any>() }));
vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async (request: Request) =>
    auth.users.get(request.headers.get("x-test-user-id") || "") ?? null,
}));

import { POST } from "@/app/api/participacoes/route";
import { POST as CLAIM_POST } from "@/app/api/participacoes/[id]/claim-premio/route";
import { POST as REVEAL_POST } from "@/app/api/participacoes/[id]/revelar/route";
import { POST as REFUND_POST } from "@/app/api/participacoes/[id]/estorno-excepcional/route";

const enabled = process.env.DATABASE_URL?.startsWith("postgresql://") === true;
describe.skipIf(!enabled)("PostgreSQL 16 — concorrência de compra da última raspadinha", () => {
  const prefix = `raspadinha-last-ticket-${Date.now()}`;
  let aldeiaId = "";
  let eventoId = "";
  let jogoId = "";
  let claimJogoId = "";
  let claimParticipacaoId = "";
  let revealParticipacaoId = "";
  let refundParticipacaoId = "";
  let raceParticipacaoId = "";
  let playerA: any;
  let playerB: any;
  let superAdmin: any;

  beforeAll(async () => {
    await prisma.$connect();
    const aldeia = await prisma.aldeia.create({
      data: { nome: prefix, slug: prefix, tipoOrganizacao: "aldeia" },
    });
    aldeiaId = aldeia.id;

    const evento = await prisma.evento.create({
      data: {
        nome: prefix,
        slug: prefix + "-evento",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId,
      },
    });
    eventoId = evento.id;

    const createPlayer = (suffix: string) => prisma.user.create({
      data: {
        nome: "Jogador " + suffix,
        email: prefix + "-" + suffix + "@test.invalid",
        password: "test-only",
        role: "user",
        aldeiaId,
        saldoCents: 500,
        comissaoAtiva: false,
        comissaoPercentual: 0,
      },
    });
    [playerA, playerB] = await Promise.all([createPlayer("a"), createPlayer("b")]);
    superAdmin = await prisma.user.create({
      data: {
        nome: "Super Admin " + prefix,
        email: prefix + "-superadmin@test.invalid",
        password: "test-only",
        role: "super_admin",
        saldoCents: 0,
        comissaoAtiva: false,
        comissaoPercentual: 0,
      },
    });
    auth.users.set(playerA.id, playerA);
    auth.users.set(playerB.id, playerB);
    auth.users.set(superAdmin.id, superAdmin);

    const jogo = await prisma.jogo.create({
      data: {
        nome: prefix,
        tipo: "raspadinha",
        configuracao: JSON.stringify({
          premios: [{ nome: "Prémio", valorDinheiroAlternativeCents: 0, percentagem: 0 }],
          pool: ["Sem prémio"],
        }),
        precoCents: 100,
        stockInicial: 1,
        stockAtual: 1,
        totalParticipacoes: 0,
        totalAngariado: 0,
        estado: "aberto",
        eventoId,
      },
    });
    jogoId = jogo.id;

    const claimJogo = await prisma.jogo.create({
      data: {
        nome: prefix + "-claim",
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [{ nome: "Prémio", valorDinheiroAlternativeCents: 500, percentagem: 100 }] }),
        precoCents: 100,
        stockInicial: 5,
        stockAtual: 5,
        estado: "aberto",
        eventoId,
      },
    });
    claimJogoId = claimJogo.id;
    const prize = { nome: "Prémio", valorDinheiroAlternativeCents: 500 };
    const claimParticipation = await prisma.participacao.create({
      data: {
        jogoId: claimJogoId,
        userId: playerA.id,
        emailCliente: playerA.email,
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        revelado: true,
        premioEntregue: false,
        resultadoRaspe: "Prémio",
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => prize),
          winningPrize: prize,
          hasWin: true,
        }),
      },
    });
    claimParticipacaoId = claimParticipation.id;
    const revealParticipation = await prisma.participacao.create({
      data: {
        jogoId: claimJogoId,
        userId: playerA.id,
        emailCliente: playerA.email,
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: true,
        revelado: false,
        premioEntregue: false,
        resultadoRaspe: "Prémio",
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => prize),
          winningPrize: prize,
          hasWin: true,
        }),
      },
    });
    revealParticipacaoId = revealParticipation.id;

    // Estorno excepcional exige resultado final; por isso este caso é pago,
    // já revelado e ainda sem prémio entregue.
    const refundParticipation = await prisma.participacao.create({
      data: {
        jogoId: claimJogoId,
        userId: playerA.id,
        emailCliente: playerA.email,
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: false,
        revelado: true,
        dataRevelacao: new Date(),
        premioEntregue: false,
        resultadoRaspe: "Sem prémio",
        dadosParticipacao: JSON.stringify({ grid: Array.from({ length: 9 }, () => ({ nome: "Sem prémio", valorDinheiroAlternativeCents: 0 })), hasWin: false }),
      },
    });
    refundParticipacaoId = refundParticipation.id;
    await prisma.user.update({ where: { id: playerA.id }, data: { saldoCents: { decrement: 100 } } });
    await prisma.transacao.create({
      data: {
        userId: playerA.id,
        valorCents: -100,
        tipo: "pagamento_jogo",
        tipoMovimento: "NORMAL",
        referencia: refundParticipacaoId,
        descricao: "Pagamento de teste para estorno concorrente",
      },
    });

    const raceParticipation = await prisma.participacao.create({
      data: {
        jogoId: claimJogoId,
        userId: playerA.id,
        emailCliente: playerA.email,
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        ganhador: false,
        revelado: false,
        premioEntregue: false,
        resultadoRaspe: "Sem prémio",
        dadosParticipacao: JSON.stringify({ grid: Array.from({ length: 9 }, () => ({ nome: "Sem prémio", valorDinheiroAlternativeCents: 0 })), hasWin: false }),
      },
    });
    raceParticipacaoId = raceParticipation.id;
  });

  afterAll(async () => {
    if (playerA?.id && playerB?.id) {
      const scopes = [`user:${playerA.id}`, `user:${playerB.id}`];
      await prisma.posOperation.deleteMany({ where: { scope: { in: scopes } } });
      await prisma.transacao.deleteMany({ where: { userId: { in: [playerA.id, playerB.id] } } });
      await prisma.notificacao.deleteMany({ where: { userId: { in: [playerA.id, playerB.id] } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: [playerA.id, playerB.id, superAdmin?.id].filter(Boolean) } } });
    }
    if (jogoId) await prisma.participacao.deleteMany({ where: { jogoId } });
    if (revealParticipacaoId) await prisma.participacao.deleteMany({ where: { id: revealParticipacaoId } });
    if (refundParticipacaoId) {
      await prisma.estornoExcepcionalTransicao.deleteMany({ where: { estorno: { participacaoId: refundParticipacaoId } } });
      await prisma.estornoExcepcional.deleteMany({ where: { participacaoId: refundParticipacaoId } });
      await prisma.participacao.deleteMany({ where: { id: refundParticipacaoId } });
    }
    if (raceParticipacaoId) await prisma.participacao.deleteMany({ where: { id: raceParticipacaoId } });
    if (claimParticipacaoId) {
      await prisma.alteracaoParticipacao.deleteMany({ where: { participacaoId: claimParticipacaoId } });
      await prisma.participacao.deleteMany({ where: { id: claimParticipacaoId } });
    }
    if (playerA?.id && playerB?.id) {
      await prisma.user.deleteMany({ where: { id: { in: [playerA.id, playerB.id, superAdmin?.id].filter(Boolean) } } });
    }
    if (jogoId) await prisma.jogo.deleteMany({ where: { id: jogoId } });
    if (claimJogoId) await prisma.jogo.deleteMany({ where: { id: claimJogoId } });
    if (eventoId) await prisma.evento.deleteMany({ where: { id: eventoId } });
    if (aldeiaId) await prisma.aldeia.deleteMany({ where: { id: aldeiaId } });
    auth.users.clear();
    await prisma.$disconnect();
  });

  function makeRequest(userId: string, key: string) {
    return new NextRequest("http://localhost/api/participacoes", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": key,
        "x-test-user-id": userId,
      },
      body: JSON.stringify({
        jogoId,
        dadosParticipacao: {},
        quantidade: 1,
        metodoPagamento: "saldo",
      }),
    });
  }

  it("duas reclamações simultâneas creditam o mesmo prémio uma única vez", async () => {
    const before = await prisma.user.findUniqueOrThrow({
      where: { id: playerA.id },
      select: { saldoCents: true },
    });
    const makeClaimRequest = () => new NextRequest(
      `http://localhost/api/participacoes/${claimParticipacaoId}/claim-premio`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-test-user-id": playerA.id,
        },
        body: JSON.stringify({ claimType: "carteira" }),
      },
    );
    const [responseA, responseB] = await Promise.all([
      CLAIM_POST(makeClaimRequest(), { params: Promise.resolve({ id: claimParticipacaoId }) }),
      CLAIM_POST(makeClaimRequest(), { params: Promise.resolve({ id: claimParticipacaoId }) }),
    ]);
    expect([responseA.status, responseB.status].filter((status) => status === 200)).toHaveLength(1);
    expect([responseA.status, responseB.status].every((status) => [200, 400, 409].includes(status))).toBe(true);

    const [after, transactions, participation, claimAuditCount] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: playerA.id }, select: { saldoCents: true } }),
      prisma.transacao.findMany({ where: { userId: playerA.id, referencia: claimParticipacaoId, tipo: "premio_dinheiro" } }),
      prisma.participacao.findUniqueOrThrow({ where: { id: claimParticipacaoId }, select: { premioEntregue: true } }),
      prisma.alteracaoParticipacao.count({ where: { participacaoId: claimParticipacaoId, tipoAlteracao: "claim" } }),
    ]);
    expect(after.saldoCents - before.saldoCents).toBe(500);
    expect(transactions).toHaveLength(1);
    expect(claimAuditCount).toBe(1);
    expect(participation.premioEntregue).toBe(true);
  });

  it("dois reveals simultâneos devolvem o mesmo grid e registam exactamente um reveal sem crédito financeiro", async () => {
    const before = await prisma.user.findUniqueOrThrow({
      where: { id: playerA.id },
      select: { saldoCents: true },
    });
    const makeRevealRequest = () => new NextRequest(
      `http://localhost/api/participacoes/${revealParticipacaoId}/revelar`,
      { method: "POST", headers: { "x-test-user-id": playerA.id } },
    );
    const [a, b] = await Promise.all([
      REVEAL_POST(makeRevealRequest(), { params: Promise.resolve({ id: revealParticipacaoId }) }),
      REVEAL_POST(makeRevealRequest(), { params: Promise.resolve({ id: revealParticipacaoId }) }),
    ]);
    expect([a.status, b.status].every((status) => status === 200)).toBe(true);
    const [bodyA, bodyB] = await Promise.all([a.json(), b.json()]);
    expect(bodyA.grid).toEqual(bodyB.grid);
    const [saved, auditCount, prizeMovements, after] = await Promise.all([
      prisma.participacao.findUniqueOrThrow({
        where: { id: revealParticipacaoId },
        select: { revelado: true, dataRevelacao: true },
      }),
      prisma.auditLog.count({
        where: { action: "PARTICIPACAO_REVELADA", resourceId: revealParticipacaoId },
      }),
      prisma.transacao.count({
        where: { userId: playerA.id, referencia: revealParticipacaoId, tipo: "premio_dinheiro" },
      }),
      prisma.user.findUniqueOrThrow({
        where: { id: playerA.id },
        select: { saldoCents: true },
      }),
    ]);
    expect(saved.revelado).toBe(true);
    expect(saved.dataRevelacao).toBeTruthy();
    expect(auditCount).toBe(1);
    // Reveal só mostra o resultado; o crédito acontece no claim-premio.
    expect(prizeMovements).toBe(0);
    expect(after.saldoCents).toBe(before.saldoCents);
  });

  it("dois estornos excepcionais simultâneos criam um único estorno e um único reembolso", async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: playerA.id }, select: { saldoCents: true } });
    const makeRefundRequest = () => new NextRequest(
      `http://localhost/api/participacoes/${refundParticipacaoId}/estorno-excepcional`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "Idempotency-Key": prefix + "-refund-key-0001", "x-test-user-id": superAdmin.id },
        body: JSON.stringify({
          reasonCode: "erro_tecnico_comprovado",
          reasonDetails: "Estorno excepcional de teste concorrente devidamente justificado.",
          evidenceReference: "TEST-EVIDENCE-001",
        }),
      },
    );
    const [a, b] = await Promise.all([
      REFUND_POST(makeRefundRequest(), { params: Promise.resolve({ id: refundParticipacaoId }) }),
      (await import("@/app/api/participacoes/[id]/estorno-excepcional/route")).POST(makeRefundRequest(), { params: Promise.resolve({ id: refundParticipacaoId }) }),
    ]);
    expect([a.status, b.status].every((status) => [200, 409].includes(status))).toBe(true);
    expect([a.status, b.status].filter((status) => status === 200).length).toBeGreaterThanOrEqual(1);
    const [after, refundCount, movements, participation] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: playerA.id }, select: { saldoCents: true } }),
      prisma.estornoExcepcional.count({ where: { participacaoId: refundParticipacaoId } }),
      prisma.transacao.count({ where: { userId: playerA.id, referencia: refundParticipacaoId, tipoMovimento: "REEMBOLSO" } }),
      prisma.participacao.findUniqueOrThrow({ where: { id: refundParticipacaoId }, select: { estadoPagamento: true } }),
    ]);
    expect(refundCount).toBe(1);
    expect(movements).toBe(1);
    expect(after.saldoCents - before.saldoCents).toBe(100);
    expect(participation.estadoPagamento).toBe("reembolsado");
  });

  it("reveal e estorno concorrentes: resultado não final impede estorno e mantém a participação paga", async () => {
    const makeRevealRequest = () => new NextRequest(
      `http://localhost/api/participacoes/${raceParticipacaoId}/revelar`,
      { method: "POST", headers: { "x-test-user-id": playerA.id } },
    );
    const makeRefundRequest = () => new NextRequest(
      `http://localhost/api/participacoes/${raceParticipacaoId}/estorno-excepcional`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "Idempotency-Key": prefix + "-race-refund-key-0001", "x-test-user-id": superAdmin.id },
        body: JSON.stringify({
          reasonCode: "erro_tecnico_comprovado",
          reasonDetails: "Estorno excepcional concorrente antes da revelação do bilhete.",
          evidenceReference: "TEST-RACE-001",
        }),
      },
    );
    const [revealResponse, refundResponse] = await Promise.all([
      REVEAL_POST(makeRevealRequest(), { params: Promise.resolve({ id: raceParticipacaoId }) }),
      REFUND_POST(makeRefundRequest(), { params: Promise.resolve({ id: raceParticipacaoId }) }),
    ]);
    expect(revealResponse.status).toBe(200);
    expect([200, 409]).toContain(refundResponse.status);
    const [saved, refundCount, refundMovements, prizeMovements, revealLogs] = await Promise.all([
      prisma.participacao.findUniqueOrThrow({
        where: { id: raceParticipacaoId },
        select: { estadoPagamento: true, revelado: true, premioEntregue: true },
      }),
      prisma.estornoExcepcional.count({ where: { participacaoId: raceParticipacaoId } }),
      prisma.transacao.count({
        where: { userId: playerA.id, referencia: raceParticipacaoId, tipoMovimento: "REEMBOLSO" },
      }),
      prisma.transacao.count({
        where: { userId: playerA.id, referencia: raceParticipacaoId, tipo: "premio_dinheiro" },
      }),
      prisma.auditLog.count({ where: { action: "PARTICIPACAO_REVELADA", resourceId: raceParticipacaoId } }),
    ]);
    expect(saved.revelado).toBe(true);
    expect(saved.premioEntregue).toBe(false);
    expect(revealLogs).toBe(1);
    expect(prizeMovements).toBe(0);
    if (refundResponse.status === 409) {
      expect(saved.estadoPagamento).toBe("concluido");
      expect(refundCount).toBe(0);
      expect(refundMovements).toBe(0);
    } else {
      // Se o estorno leu depois do commit do reveal, pode concluir: sem claim
      // não existe prémio creditado e o reembolso é o único movimento financeiro.
      expect(saved.estadoPagamento).toBe("reembolsado");
      expect(refundCount).toBe(1);
      expect(refundMovements).toBe(1);
    }
  });

  it("duas compras simultâneas do último bilhete resultam em 1×201 e 1×409", async () => {
    const [responseA, responseB] = await Promise.all([
      POST(makeRequest(playerA.id, prefix + "-key-a")),
      POST(makeRequest(playerB.id, prefix + "-key-b")),
    ]);
    const statuses = [responseA.status, responseB.status].sort((a, b) => a - b);
    if (statuses[0] !== 201 || statuses[1] !== 409) {
      console.error("Raspadinha last-ticket response bodies:", await responseA.clone().json(), await responseB.clone().json());
    }
    expect(statuses).toEqual([201, 409]);

    const [stock, participations, game] = await Promise.all([
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoId }, select: { stockAtual: true } }),
      prisma.participacao.count({ where: { jogoId } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoId }, select: { estado: true } }),
    ]);
    expect(stock.stockAtual).toBe(0);
    expect(participations).toBe(1);
    expect(game.estado).toBe("fechado");
  });
});
