// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { setupTestDatabase, teardownTestDatabase, getPrisma } from "../helpers/test-db";

const mocks = vi.hoisted(() => ({
  user: null as any,
  now: "2026-12-09T12:00:00.000Z",
  officialResult: { numero: 9 as number | null, fonte: "api" as const, data: "2026-12-11" as string | null },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
}));
vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: async () => null,
}));
vi.mock("@/lib/euromillions-api", () => ({
  getLatestFirstNumber: async () => mocks.officialResult,
}));
vi.mock("@/lib/time", () => ({
  getOfficialTime: async () => new Date(mocks.now),
  getNextFriday: () => new Date("2026-12-11T21:30:00.000Z"),
  getBloqueioData: (date: Date) => new Date(date.getTime() - 60 * 60 * 1000),
}));

describe("A6 — Euromilhões: fronteira monetária e fluxo financeiro", () => {
  let prisma: any;
  let grelhaPOST: any;
  let fecharPUT: any;
  let sortearPUT: any;
  let participacaoPOST: any;
  let recorrentePOST: any;
  let eventoId: string;
  let aldeiaA: any;
  let aldeiaB: any;
  let adminA: any;
  let adminB: any;
  let jogadorJ: any;
  let jogoId: string;
  let grelhaId: string;
  let grelha550Id: string;
  let participacaoId: string;

  const request = (url: string, body: unknown = {}, method = "POST") =>
    new NextRequest(url, {
      method,
      headers: { "content-type": "application/json", "Idempotency-Key": `a6-${crypto.randomUUID()}` },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    await setupTestDatabase();
    prisma = await getPrisma();
    grelhaPOST = (await import("@/app/api/euromilhoes/grelhas/route")).POST;
    fecharPUT = (await import("@/app/api/euromilhoes/grelhas/[id]/fechar/route")).PUT;
    sortearPUT = (await import("@/app/api/euromilhoes/grelhas/[id]/sortear/route")).PUT;
    participacaoPOST = (await import("@/app/api/participacoes/route")).POST;
    recorrentePOST = (await import("@/app/api/euromilhoes/recorrentes/route")).POST;

    const suffix = crypto.randomUUID();
    aldeiaA = await prisma.aldeia.create({ data: { nome: `A6 Aldeia A ${suffix}`, slug: `a6-a-${suffix}` } });
    aldeiaB = await prisma.aldeia.create({ data: { nome: `A6 Aldeia B ${suffix}`, slug: `a6-b-${suffix}` } });
    adminA = await prisma.user.create({
      data: { nome: "A6 Admin A", email: `a6-admin-a-${suffix}@audit.test`, password: "test-hash", role: "aldeia_admin", aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 0 },
    });
    adminB = await prisma.user.create({
      data: { nome: "A6 Admin B", email: `a6-admin-b-${suffix}@audit.test`, password: "test-hash", role: "aldeia_admin", aldeiaId: aldeiaB.id, emailVerificado: true, saldoCents: 0 },
    });
    jogadorJ = await prisma.user.create({
      data: { nome: "A6 Jogador J", email: `a6-jogador-${suffix}@audit.test`, password: "test-hash", role: "user", aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 2000 },
    });
    const evento = await prisma.evento.create({
      data: {
        nome: `A6 Evento ${suffix}`, slug: `a6-evento-${suffix}`,
        dataInicio: new Date("2026-12-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo", publico: true, aldeiaId: aldeiaA.id,
      },
    });
    const jogo = await prisma.jogo.create({
      data: {
        nome: `A6 Euromilhões ${suffix}`, tipo: "euromilhoes",
        configuracao: JSON.stringify({ maxNumeros: 50, cashbackPercent: 0 }),
        precoCents: 200, stockInicial: 50, stockAtual: 50,
        totalParticipacoes: 0, totalAngariado: 0,
        estado: "aberto", eventoId: evento.id,
      },
    });
    jogoId = jogo.id;
    eventoId = evento.id;
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    await teardownTestDatabase();
  });

  describe("A6.1 — Criar grelha", () => {
    it("converte 5 euros em 500 cêntimos e 5,50 euros em 550 cêntimos", async () => {
      mocks.user = adminA;
      const first = await grelhaPOST(request("http://test/api/euromilhoes/grelhas", { jogoId, premioValor: 5 }));
      const firstBody = await first.json();
      expect(first.status).toBe(201);
      grelhaId = firstBody.data.id;
      expect(firstBody.data.premioValorCents).toBe(500);
      expect((await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelhaId } })).premioValorCents).toBe(500);

      const second = await grelhaPOST(request("http://test/api/euromilhoes/grelhas", { jogoId, premioValor: 5.5 }));
      const secondBody = await second.json();
      expect(second.status).toBe(201);
      grelha550Id = secondBody.data.id;
      expect(secondBody.data.premioValorCents).toBe(550);
      expect((await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha550Id } })).premioValorCents).toBe(550);
    });
  });

  describe("A6.1b — Jogo recorrente", () => {
    it("persiste o prémio da grelha recorrente em cêntimos, não em euros", async () => {
      mocks.user = adminA;
      const response = await recorrentePOST(request("http://test/api/euromilhoes/recorrentes", {
        eventoId,
        nome: "A6 Recorrente",
        preco: 2,
        stockInicial: 10,
        premioValor: 5,
      }));
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(201);
      expect(body.grelha.premioValorCents).toBe(500);
      const persisted = await prisma.grelhaEuromilhoes.findUniqueOrThrow({
        where: { id: body.grelha.id },
      });
      expect(persisted.premioValorCents).toBe(500);
    });
  });

  describe("A6.2 — Comprar grelha", () => {
    it("debita 200 cêntimos e mantém o saldo em 1800 cêntimos", async () => {
      mocks.user = jogadorJ;
      const response = await participacaoPOST(request("http://test/api/participacoes", {
        jogoId,
        dadosParticipacao: { numeros: [9] },
        quantidade: 1,
        metodoPagamento: "saldo",
        grelhaId,
      }));
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(201);
      participacaoId = body.participacao.id;
      const [player, participation, grid] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id } }),
        prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
        prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelhaId } }),
      ]);
      expect(player.saldoCents).toBe(1800);
      expect(participation.valorPagoCents).toBe(200);
      expect(participation.estadoPagamento).toBe("concluido");
      expect(JSON.parse(grid.numerosOcupados)).toEqual([9]);
    });
  });

  describe("A6.3 — Fechar + sortear", () => {
    it("fecha, sorteia e credita exactamente 500 cêntimos sem segunda conversão", async () => {
      mocks.user = adminA;
      const close = await fecharPUT(request(`http://test/api/euromilhoes/grelhas/${grelhaId}/fechar`, {}, "PUT"), { params: Promise.resolve({ id: grelhaId }) });
      expect(close.status, await close.clone().text()).toBe(200);
      expect((await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelhaId } })).estado).toBe("preenchida");

      mocks.now = "2026-12-12T12:00:00.000Z";
      const draw = await sortearPUT(request(`http://test/api/euromilhoes/grelhas/${grelhaId}/sortear`, {}, "PUT"), { params: Promise.resolve({ id: grelhaId }) });
      const drawBody = await draw.json();
      expect(draw.status, JSON.stringify(drawBody)).toBe(200);
      const [player, ledger, notification] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id } }),
        prisma.transacao.findMany({ where: { userId: jogadorJ.id, tipo: "premio_dinheiro", referencia: `SORTEIO-${grelhaId}` } }),
        prisma.notificacao.findFirst({ where: { userId: jogadorJ.id, titulo: "Parabéns! Ganhaste o Euromilhões!" } }),
      ]);
      expect(player.saldoCents).toBe(2300);
      expect(ledger).toHaveLength(1);
      expect(ledger[0].valorCents).toBe(500);
      expect(notification?.mensagem).toMatch(/5,00\s?€/);
      expect(drawBody.sorteio.premioCreditado).toBe(500);
    });
  });

  describe("A6.4 — Cross-tenant", () => {
    it("Admin B recebe 403 ao fechar ou sortear grelha da Aldeia A", async () => {
      mocks.user = adminB;
      const close = await fecharPUT(request(`http://test/api/euromilhoes/grelhas/${grelhaId}/fechar`, {}, "PUT"), { params: Promise.resolve({ id: grelhaId }) });
      expect(close.status).toBe(403);
      const draw = await sortearPUT(request(`http://test/api/euromilhoes/grelhas/${grelhaId}/sortear`, {}, "PUT"), { params: Promise.resolve({ id: grelhaId }) });
      expect(draw.status).toBe(403);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id } })).saldoCents).toBe(2300);
      expect(await prisma.transacao.count({ where: { userId: jogadorJ.id, referencia: `SORTEIO-${grelhaId}` } })).toBe(1);
    });
  });
});
