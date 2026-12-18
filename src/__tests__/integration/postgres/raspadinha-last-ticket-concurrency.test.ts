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

const enabled = process.env.DATABASE_URL?.startsWith("postgresql://") === true;
describe.skipIf(!enabled)("PostgreSQL 16 — concorrência de compra da última raspadinha", () => {
  const prefix = `raspadinha-last-ticket-${Date.now()}`;
  let aldeiaId = "";
  let eventoId = "";
  let jogoId = "";
  let playerA: any;
  let playerB: any;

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
    auth.users.set(playerA.id, playerA);
    auth.users.set(playerB.id, playerB);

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
  });

  afterAll(async () => {
    if (jogoId) await prisma.participacao.deleteMany({ where: { jogoId } });
    if (playerA?.id && playerB?.id) {
      const scopes = [`user:${playerA.id}`, `user:${playerB.id}`];
      await prisma.posOperation.deleteMany({ where: { scope: { in: scopes } } });
      await prisma.transacao.deleteMany({ where: { userId: { in: [playerA.id, playerB.id] } } });
      await prisma.notificacao.deleteMany({ where: { userId: { in: [playerA.id, playerB.id] } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: [playerA.id, playerB.id] } } });
      await prisma.user.deleteMany({ where: { id: { in: [playerA.id, playerB.id] } } });
    }
    if (jogoId) await prisma.jogo.deleteMany({ where: { id: jogoId } });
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

  it("duas compras simultâneas do último bilhete resultam em 1×201 e 1×409", async () => {
    const [responseA, responseB] = await Promise.all([
      POST(makeRequest(playerA.id, prefix + "-key-a")),
      POST(makeRequest(playerB.id, prefix + "-key-b")),
    ]);
    const statuses = [responseA.status, responseB.status].sort((a, b) => a - b);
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
