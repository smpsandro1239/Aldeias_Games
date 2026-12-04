// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  getPrisma,
  setupTestDatabase,
  teardownTestDatabase,
} from "../../helpers/test-db";

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; role: string; aldeiaId: string | null },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));

describe("GET /api/participacoes/[id]/prova — minimização de PII pública", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let GET: typeof import("@/app/api/participacoes/[id]/prova/route").GET;
  let participacaoId: string;

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ GET } = await import("@/app/api/participacoes/[id]/prova/route"));

    const aldeia = await db.aldeia.create({
      data: { nome: "Aldeia prova pública", slug: "aldeia-prova-publica", tipoOrganizacao: "aldeia" },
    });
    const buyer = await db.user.create({
      data: {
        nome: "Nome privado do cliente",
        email: "cliente-privado-prova@example.test",
        password: "test-only",
        role: "user",
        saldo: 0,
      },
      select: { id: true },
    });
    const seller = await db.user.create({
      data: {
        nome: "Nome privado do vendedor",
        email: "vendedor-privado-prova@example.test",
        password: "test-only",
        role: "vendedor",
        aldeiaId: aldeia.id,
        saldo: 0,
      },
      select: { id: true },
    });
    const evento = await db.evento.create({
      data: {
        nome: "Evento prova pública",
        slug: "evento-prova-publica",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: "Rifa prova pública",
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
        userId: buyer.id,
        vendedorId: seller.id,
        nomeCliente: "Nome privado do cliente",
        emailCliente: "cliente-privado-prova@example.test",
        valorPago: 1,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        hashParticipacao: "d".repeat(64),
        dadosParticipacao: JSON.stringify({ numero: 1 }),
      },
      select: { id: true },
    })).id;
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it("não divulga o nome do cliente nem do vendedor a quem só tem o hash público", async () => {
    auth.user = null;
    const response = await GET(
      new NextRequest(`http://localhost/api/participacoes/${participacaoId}/prova`),
      { params: Promise.resolve({ id: participacaoId }) },
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.nomeCliente).toBeNull();
    expect(payload.vendedor).toBeNull();
    expect(payload.hash).toBe("d".repeat(64));
    expect(payload.jogoNome).toBe("Rifa prova pública");
  });
});
