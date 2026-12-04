// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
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

describe("POST /api/participacoes/verificar — não enumeração cross-tenant", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let POST: typeof import("@/app/api/participacoes/verificar/route").POST;
  let aldeiaA: { id: string };
  let vendedorA: { id: string; email: string };
  let hashAldeiaB: string;
  let hashAldeiaA: string;
  let hashScratchA: string;

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ POST } = await import("@/app/api/participacoes/verificar/route"));

    aldeiaA = await db.aldeia.create({
      data: { nome: "Aldeia verify A", slug: "aldeia-verify-a", tipoOrganizacao: "aldeia" },
    });
    const aldeiaB = await db.aldeia.create({
      data: { nome: "Aldeia verify B", slug: "aldeia-verify-b", tipoOrganizacao: "aldeia" },
    });

    vendedorA = await db.user.create({
      data: {
        nome: "Vendedor verify A",
        email: "vendedor-verify-a@example.test",
        password: "test-only",
        role: "vendedor",
        aldeiaId: aldeiaA.id,
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    const clienteB = await db.user.create({
      data: {
        nome: "Cliente verify B",
        email: "cliente-verify-b@example.test",
        password: "test-only",
        role: "user",
        saldo: 0,
      },
      select: { id: true },
    });
    const eventoB = await db.evento.create({
      data: {
        nome: "Evento verify B",
        slug: "evento-verify-b",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeiaB.id,
      },
    });
    const jogoB = await db.jogo.create({
      data: {
        nome: "Rifa verify B",
        tipo: "rifa",
        configuracao: JSON.stringify({}),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: eventoB.id,
      },
    });
    hashAldeiaB = "a".repeat(64);
    await db.participacao.create({
      data: {
        jogoId: jogoB.id,
        userId: clienteB.id,
        valorPago: 1,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        hashParticipacao: hashAldeiaB,
        dadosParticipacao: JSON.stringify({ numero: 1 }),
      },
    });

    const eventoA = await db.evento.create({
      data: {
        nome: "Evento verify A",
        slug: "evento-verify-a",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeiaA.id,
      },
    });
    const jogoA = await db.jogo.create({
      data: {
        nome: "Rifa verify A",
        tipo: "rifa",
        configuracao: JSON.stringify({}),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: eventoA.id,
      },
    });
    const clienteA = await db.user.create({
      data: {
        nome: "Cliente A",
        email: "cliente-a-verify@example.test",
        password: "test-only",
        role: "user",
        saldo: 0,
      },
      select: { id: true },
    });
    hashAldeiaA = "c".repeat(64);
    await db.participacao.create({
      data: {
        jogoId: jogoA.id,
        userId: clienteA.id,
        valorPago: 1,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        hashParticipacao: hashAldeiaA,
        dadosParticipacao: JSON.stringify({ numero: 2 }),
      },
    });

    const jogoScratchA = await db.jogo.create({
      data: {
        nome: "Raspadinha verify A",
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [{ nome: "Prémio reservado", valorDinheiroAlternative: 25 }] }),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: eventoA.id,
      },
    });
    const seed = "seed-verify-scratch";
    const resultado = "Prémio reservado";
    const uniqueSalt = "salt-verify-scratch";
    const generatedAt = new Date().toISOString();
    hashScratchA = createHash("sha256")
      .update(`${seed}:${resultado}:${uniqueSalt}:${generatedAt}`)
      .digest("hex");
    await db.participacao.create({
      data: {
        jogoId: jogoScratchA.id,
        userId: clienteA.id,
        vendedorId: vendedorA.id,
        valorPago: 1,
        metodoPagamento: "dinheiro",
        estadoPagamento: "concluido",
        hashRaspe: hashScratchA,
        seedRaspe: seed,
        resultadoRaspe: resultado,
        ganhador: true,
        premioEntregue: false,
        revelado: false,
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => ({ nome: resultado, valorDinheiroAlternative: 25 })),
          winningPrize: { nome: resultado, valorDinheiroAlternative: 25 },
          hasWin: true,
          uniqueSalt,
          generatedAt,
        }),
      },
    });
    const permission = await db.permission.upsert({
      where: { key: "EXECUTE_VENDA" },
      create: { key: "EXECUTE_VENDA", description: "Executar vendas" },
      update: {},
    });
    await db.userPermission.create({
      data: {
        userId: vendedorA.id,
        permissionId: permission.id,
        aldeiaId: aldeiaA.id,
        allow: true,
      },
    });
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  async function verificar(hash: string) {
    const request = new NextRequest("http://localhost/api/participacoes/verificar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hash }),
    });
    return POST(request);
  }

  it("não confirma a existência de hash pertencente a outra aldeia", async () => {
    auth.user = {
      id: vendedorA.id,
      email: vendedorA.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };

    const response = await verificar(hashAldeiaB);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      valido: false,
      mensagem: "Hash não encontrado no sistema",
    });
  });

  it("devolve exactamente a mesma resposta para hash inexistente", async () => {
    auth.user = {
      id: vendedorA.id,
      email: vendedorA.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };

    const response = await verificar("b".repeat(64));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      valido: false,
      mensagem: "Hash não encontrado no sistema",
    });
  });

  it("não devolve o email do cliente no campo telefone a um operador autorizado", async () => {
    auth.user = {
      id: vendedorA.id,
      email: vendedorA.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };

    const response = await verificar(hashAldeiaA);
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.participacao.cliente).toBe("Cliente A");
    expect(payload.participacao.telefone).toBeNull();
    expect(payload.participacao).not.toHaveProperty("email");
  });

  it("valida o hash da raspadinha sem revelar o resultado ao operador antes da revelação", async () => {
    auth.user = {
      id: vendedorA.id,
      email: vendedorA.email,
      role: "vendedor",
      aldeiaId: aldeiaA.id,
    };
    const response = await verificar(hashScratchA);
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.valido).toBe(true);
    expect(payload.participacao.resultado).toBeNull();
    expect(payload.participacao.dadosVerificacao).toBeNull();
    expect(payload.participacao.premioEntregue).toBe(false);
    expect(payload.mensagem).toContain("reservado");
  });
});
