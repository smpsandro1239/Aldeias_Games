// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  getPrisma,
  setupTestDatabase,
  teardownTestDatabase,
} from "../../helpers/test-db";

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
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let POST: typeof import("@/app/api/participacoes/[id]/revelar/route").POST;
  let seller: { id: string; email: string };
  let buyer: { id: string; email: string };
  let participacaoId: string;
  const grid = Array.from({ length: 9 }, (_, index) => ({
    nome: index < 3 ? "Prémio" : "Nada",
    valorDinheiroAlternative: index < 3 ? 10 : 0,
  }));

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ POST } = await import("@/app/api/participacoes/[id]/revelar/route"));

    const aldeia = await db.aldeia.create({
      data: { nome: "Aldeia scratch reveal", slug: "aldeia-scratch-reveal", tipoOrganizacao: "aldeia" },
    });
    seller = await db.user.create({
      data: {
        nome: "Seller scratch",
        email: "seller-scratch@example.test",
        password: "test-only",
        role: "vendedor",
        aldeiaId: aldeia.id,
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    buyer = await db.user.create({
      data: {
        nome: "Buyer scratch",
        email: "buyer-scratch@example.test",
        password: "test-only",
        role: "user",
        emailVerificado: false,
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    const evento = await db.evento.create({
      data: {
        nome: "Evento scratch reveal",
        slug: "evento-scratch-reveal",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: "Raspadinha scratch reveal",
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
        valorPago: 1,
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
    await teardownTestDatabase();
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

  it("permite ao comprador com email verificado revelar e receber o grid uma única vez", async () => {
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
    const response = await POST(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.grid).toEqual(grid);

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
