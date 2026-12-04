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

describe("POST /api/participacoes/[id]/claim-premio — destino do cofre", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let POST: typeof import("@/app/api/participacoes/[id]/claim-premio/route").POST;
  let aldeiaA: { id: string };
  let aldeiaB: { id: string };
  let adminSemAldeia: { id: string; email: string; nome: string };
  let adminA: { id: string; email: string; nome: string };
  let adminB: { id: string; email: string; nome: string };
  let participacaoSemAldeia: string;
  let participacaoAdminA: string;
  let participacaoAdminB: string;

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ POST } = await import("@/app/api/participacoes/[id]/claim-premio/route"));

    aldeiaA = await db.aldeia.create({
      data: { nome: "Aldeia vault A", slug: "aldeia-vault-a", tipoOrganizacao: "aldeia" },
    });
    aldeiaB = await db.aldeia.create({
      data: { nome: "Aldeia vault B", slug: "aldeia-vault-b", tipoOrganizacao: "aldeia" },
    });

    adminSemAldeia = await db.user.create({
      data: {
        nome: "Super admin sem aldeia",
        email: "super-vault-global@example.test",
        password: "test-only",
        role: "super_admin",
        saldo: 0,
      },
      select: { id: true, email: true, nome: true },
    });
    adminA = await db.user.create({
      data: {
        nome: "Super admin A",
        email: "super-vault-a@example.test",
        password: "test-only",
        role: "super_admin",
        aldeiaId: aldeiaA.id,
        saldo: 0,
      },
      select: { id: true, email: true, nome: true },
    });
    adminB = await db.user.create({
      data: {
        nome: "Super admin B",
        email: "super-vault-b@example.test",
        password: "test-only",
        role: "super_admin",
        aldeiaId: aldeiaB.id,
        saldo: 0,
      },
      select: { id: true, email: true, nome: true },
    });

    const evento = await db.evento.create({
      data: {
        nome: "Evento vault B",
        slug: "evento-vault-b",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeiaB.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: "Raspadinha vault B",
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [] }),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
      select: { id: true },
    });

    const createWinningParticipation = async (userId: string, email: string) => {
      const prize = { nome: "Prémio vault", valorDinheiroAlternative: 10 };
      const participation = await db.participacao.create({
        data: {
          jogoId: jogo.id,
          userId,
          emailCliente: email,
          valorPago: 1,
          metodoPagamento: "saldo",
          estadoPagamento: "concluido",
          ganhador: true,
          premioEntregue: false,
          dadosParticipacao: JSON.stringify({
            grid: Array.from({ length: 9 }, () => prize),
          }),
        },
        select: { id: true },
      });
      return participation.id;
    };

    participacaoSemAldeia = await createWinningParticipation(adminSemAldeia.id, adminSemAldeia.email);
    participacaoAdminA = await createWinningParticipation(adminA.id, adminA.email);
    participacaoAdminB = await createWinningParticipation(adminB.id, adminB.email);
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  async function claim(user: typeof adminSemAldeia, aldeiaId: string | null, id: string) {
    auth.user = {
      id: user.id,
      email: user.email,
      nome: user.nome,
      role: "super_admin",
      aldeiaId,
    };
    const request = new NextRequest(
      `http://localhost/api/participacoes/${id}/claim-premio`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimType: "cofre" }),
      },
    );
    return POST(request, { params: Promise.resolve({ id }) });
  }

  it("rejeita super-admin global sem aldeia e não marca o prémio como entregue", async () => {
    const response = await claim(adminSemAldeia, null, participacaoSemAldeia);
    expect(response.status).toBe(403);

    const [participation, requests] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: participacaoSemAldeia },
        select: { premioEntregue: true },
      }),
      db.pedidoDepositoCofre.findMany({ where: { criadoPorId: adminSemAldeia.id } }),
    ]);
    expect(participation.premioEntregue).toBe(false);
    expect(requests).toHaveLength(0);
  });

  it("rejeita super-admin associado a outra aldeia e não cria depósito no tenant errado", async () => {
    const response = await claim(adminA, aldeiaA.id, participacaoAdminA);
    expect(response.status).toBe(403);

    const [participation, requests] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: participacaoAdminA },
        select: { premioEntregue: true },
      }),
      db.pedidoDepositoCofre.findMany({ where: { criadoPorId: adminA.id } }),
    ]);
    expect(participation.premioEntregue).toBe(false);
    expect(requests).toHaveLength(0);
  });

  it("permite depósito apenas quando a aldeia do operador coincide com a participação", async () => {
    const response = await claim(adminB, aldeiaB.id, participacaoAdminB);
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.pedidoDepositoId).toBeTruthy();

    const [participation, request] = await Promise.all([
      db.participacao.findUniqueOrThrow({
        where: { id: participacaoAdminB },
        select: { premioEntregue: true },
      }),
      db.pedidoDepositoCofre.findFirst({
        where: { id: payload.pedidoDepositoId },
        select: { aldeiaId: true, valor: true },
      }),
    ]);
    expect(participation.premioEntregue).toBe(true);
    expect(request).toEqual({ aldeiaId: aldeiaB.id, valor: 10 });
  });
});
