// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect } from "vitest";
import { NextRequest } from "next/server";
import crypto from "crypto";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-verificacao-publica-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
let fixtureSequence = 0;

function nextFixtureToken(): string {
  fixtureSequence += 1;
  return `${TEST_PREFIX}-${fixtureSequence}`;
}

describe("Real DB: Verificação pública de raspadinhas (/verificar-publico)", () => {
  let prisma: any;
  let POST: typeof import("@/app/api/verificar-publico/route").POST;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();
    ({ POST } = await import("@/app/api/verificar-publico/route"));
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  function generateHash(seed: string, resultado: string, salt: string, timestamp: string) {
    return crypto.createHash("sha256").update(`${seed}:${resultado}:${salt}:${timestamp}`).digest("hex");
  }

  async function seedParticipacaoComHash(ganhador = true) {
    const token = nextFixtureToken();
    const aldeia = await prisma.aldeia.create({
      data: {
        nome: `Aldeia VP ${token}`,
        slug: `${token}-aldeia`,
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: `${token}@aldeia.pt`,
        morada: "Rua VP, 1",
      },
    });
    const evento = await prisma.evento.create({
      data: {
        nome: `Evento VP ${token}`,
        slug: `${token}-evento`,
        aldeiaId: aldeia.id,
        dataInicio: new Date(),
        dataFim: new Date(Date.now() + 86400000),
      },
    });
    const jogo = await prisma.jogo.create({
      data: {
        nome: `Raspadinha VP ${token}`,
        tipo: "raspadinha",
        preco: 2,
        stockInicial: 100,
        stockAtual: 100,
        eventoId: evento.id,
        aldeiaId: aldeia.id,
        configuracao: JSON.stringify({ probabilidadeVitoria: 0.3 }),
      },
    });
    const user = await prisma.user.create({
      data: {
        nome: "VP User",
        email: `${token}-user@teste.pt`,
        password: "$2a$10$fakehash",
        role: "user",
        saldo: 0,
      },
    });

    const rngSeed = crypto.randomBytes(32).toString("hex");
    const uniqueSalt = crypto.randomBytes(32).toString("hex");
    const timestamp = new Date().toISOString();
    const resultadoStr = ganhador ? "5 Euro" : "sem_premio";
    const hash = generateHash(rngSeed, resultadoStr, uniqueSalt, timestamp);

    const participacao = await prisma.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: user.id,
        referenciaPagamento: `${token}-participacao`,
        valorPago: 2,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        dataPagamento: new Date(),
        seedRaspe: rngSeed,
        hashRaspe: hash,
        resultadoRaspe: resultadoStr,
        dadosParticipacao: JSON.stringify({
          grid: [],
          hasWin: ganhador,
          generatedAt: timestamp,
          uniqueSalt,
        }),
        ganhador,
        revelado: false,
      },
    });

    return { aldeia, jogo, user, participacao, hash, rngSeed, uniqueSalt, timestamp, resultadoStr };
  }

  async function verifyPublic(hash: string) {
    const request = new NextRequest("http://localhost/api/verificar-publico", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hash }),
    });
    return POST(request);
  }

  it("hash autêntico devolve valido=true com dados da participação", async () => {
    const { aldeia, participacao, hash } = await seedParticipacaoComHash(true);

    const found = await prisma.participacao.findFirst({
      where: { OR: [{ hashRaspe: hash }, { hashParticipacao: hash }] },
      include: {
        jogo: {
          select: { id: true, nome: true, tipo: true, preco: true, aldeia: { select: { nome: true } } },
        },
      },
    });

    expect(found).toBeTruthy();
    expect(found.id).toBe(participacao.id);
    expect(found.jogo.tipo).toBe("raspadinha");
    expect(found.jogo.aldeia.nome).toBe(aldeia.nome);

    // Reconstrói o hash com os dados guardados (igual à rota verificar-publico)
    const dados = JSON.parse(found.dadosParticipacao);
    const novoHash = generateHash(found.seedRaspe, found.resultadoRaspe, dados.uniqueSalt, dados.generatedAt);
    expect(novoHash).toBe(hash);
    expect(found.ganhador).toBe(true);

    const beforeReveal = await verifyPublic(hash);
    expect(beforeReveal.status).toBe(200);
    const hidden = await beforeReveal.json();
    expect(hidden.valido).toBe(true);
    expect(hidden.participacao.resultado).toBeNull();
    expect(hidden.participacao.ganhador).toBe(false);

    await prisma.participacao.update({
      where: { id: participacao.id },
      data: { revelado: true },
    });
    const afterReveal = await verifyPublic(hash);
    const revealed = await afterReveal.json();
    expect(revealed.valido).toBe(true);
    expect(revealed.participacao.resultado).toBe("5 Euro");
    expect(revealed.participacao.ganhador).toBe(true);
  });

  it("hash modificado (adulteração) deixa de corresponder", async () => {
    const { hash } = await seedParticipacaoComHash(true);
    const tampered = hash.slice(0, -1) + (hash.endsWith("a") ? "b" : "a");

    const response = await verifyPublic(tampered);
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.valido).toBe(false);
  });

  it("resultadoRaspe 'sem_premio' é consistente com ganhador=false", async () => {
    const { participacao, resultadoStr } = await seedParticipacaoComHash(false);
    const found = await prisma.participacao.findUnique({ where: { id: participacao.id } });
    expect(found.resultadoRaspe).toBe("sem_premio");
    expect(resultadoStr).toBe("sem_premio");
    expect(found.ganhador).toBe(false);
  });

  it("participação inexistente devolve valido=false (hash desconhecido)", async () => {
    const response = await verifyPublic("nao-existe-xyz");
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.valido).toBe(false);
    expect(payload.participacao).toBeUndefined();
  });
});