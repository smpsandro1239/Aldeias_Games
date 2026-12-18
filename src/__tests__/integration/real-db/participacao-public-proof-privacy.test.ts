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

describe("GET /api/participacoes/[id]/prova — minimização de PII pública", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let GET: typeof import("@/app/api/participacoes/[id]/prova/route").GET;
  let VERIFY_PUBLIC: typeof import("@/app/api/verificar-publico/route").POST;
  let scratchHash: string;
  let participacaoId: string;
  let raspadinhaId: string;

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ GET } = await import("@/app/api/participacoes/[id]/prova/route"));
    ({ POST: VERIFY_PUBLIC } = await import("@/app/api/verificar-publico/route"));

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

    const jogoRaspadinha = await db.jogo.create({
      data: {
        nome: "Raspadinha prova pública",
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [{ nome: "Prémio secreto", valorDinheiroAlternative: 50 }] }),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
    });
    const uniqueSalt = "salt-secreto";
    const generatedAt = new Date().toISOString();
    const seed = "seed-secreta";
    const resultado = "Prémio secreto";
    scratchHash = createHash("sha256")
      .update(`${seed}:${resultado}:${uniqueSalt}:${generatedAt}`)
      .digest("hex");
    raspadinhaId = (await db.participacao.create({
      data: {
        jogoId: jogoRaspadinha.id,
        userId: buyer.id,
        vendedorId: seller.id,
        nomeCliente: "Nome privado do cliente",
        emailCliente: "cliente-privado-prova@example.test",
        valorPago: 1,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        seedRaspe: seed,
        hashRaspe: scratchHash,
        resultadoRaspe: resultado,
        ganhador: true,
        premioEntregue: false,
        revelado: false,
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => ({ nome: "Prémio secreto", valorDinheiroAlternative: 50 })),
          winningPrize: { nome: "Prémio secreto", valorDinheiroAlternative: 50 },
          hasWin: true,
          uniqueSalt,
          generatedAt,
        }),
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

  it("não revela grid, resultado ou prémio de raspadinha antes da revelação", async () => {
    auth.user = null;
    const response = await GET(
      new NextRequest(`http://localhost/api/participacoes/${raspadinhaId}/prova`),
      { params: Promise.resolve({ id: raspadinhaId }) },
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.tipoProva).toBe("participacao");
    expect(payload.grid).toBeNull();
    expect(payload.resultado).toBeNull();
    expect(payload.ganhador).toBe(false);
    expect(payload.premioValor).toBeNull();
    expect(payload.hash).toBe(scratchHash);
    expect(payload.seedRaspe).toBeNull();
    expect(payload.uniqueSalt).toBeNull();
    expect(payload.generatedAt).toBeNull();
  });

  it("revela a seed individual apenas depois da raspagem para verificação independente", async () => {
    await db.participacao.update({
      where: { id: raspadinhaId },
      data: { revelado: true, dataRevelacao: new Date() },
    });
    const stored = await db.participacao.findUniqueOrThrow({
      where: { id: raspadinhaId },
      select: { dadosParticipacao: true },
    });
    const proofData = JSON.parse(stored.dadosParticipacao);

    const response = await GET(
      new NextRequest(`http://localhost/api/participacoes/${raspadinhaId}/prova`),
      { params: Promise.resolve({ id: raspadinhaId }) },
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.seedRaspe).toBe("seed-secreta");
    expect(payload.uniqueSalt).toBe("salt-secreto");
    expect(payload.generatedAt).toBe(proofData.generatedAt);
    expect(payload.algoritmoVerificacao).toBe("sha256-v1");
    expect(payload.resultado).toBe("Prémio secreto");
    expect(payload.verificavel).toBe(true);
  });

  it("valida publicamente o compromisso sem divulgar o resultado antes da revelação", async () => {
    const response = await VERIFY_PUBLIC(
      new NextRequest("http://localhost/api/verificar-publico", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hash: scratchHash }),
      }),
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.valido).toBe(true);
    expect(payload.participacao.resultado).toBeNull();
    expect(payload.participacao.ganhador).toBe(false);
    expect(payload.participacao.premioEntregue).toBe(false);
    expect(payload.mensagem).toContain("reservado");
    expect(JSON.stringify(payload)).not.toContain("Prémio secreto");
  });
});
