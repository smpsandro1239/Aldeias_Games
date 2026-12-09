// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import {
  buildPreSaleCommit,
  isValidPreSaleCommit,
  persistPreSaleCommit,
} from "@/lib/sorteio-commit";

const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
}));
vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: async () => null,
}));
vi.mock("@/lib/rbac/resolvePermissions", () => ({
  resolvePermissions: async () => ({ hasPermission: () => true }),
}));

import { POST as postParticipacao } from "@/app/api/participacoes/route";

describe.skipIf(!process.env.DATABASE_URL?.startsWith("postgresql://"))(
  "PostgreSQL 16 — pré-compromisso nos produtores recorrentes",
  () => {
    const suffix = randomUUID();
    const previousCronSecret = process.env.CRON_SECRET;
    const gameIds: string[] = [];
    const eventIds: string[] = [];
    let createRecurring: any;
    let processRecurringGames: any;
    let processRecurringEvents: any;
    let closeSorteio: any;
    let revealSorteio: any;
    let admin: any;
    let aldeia: any;
    let evento: any;

    const request = (body?: unknown, headers: Record<string, string> = {}) => ({
      json: async () => body,
      headers: new Headers({ "idempotency-key": randomUUID(), ...headers }),
      url: "http://localhost/api/participacoes",
    }) as any;

    const createGame = async (data: any) => {
      const game = await prisma.jogo.create({
        data: {
          nome: `Jogo template ${suffix}`,
          tipo: "rifa",
          configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 100 }),
          precoCents: 200,
          stockInicial: 100,
          stockAtual: 100,
          estado: "aberto",
          eventoId: evento.id,
          aldeiaId: aldeia.id,
          modoSorteio: "app",
          ...data,
        },
      });
      gameIds.push(game.id);
      return game;
    };

    const assertValidCommit = async (jogoId: string) => {
      const [jogo, sorteio] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } }),
        prisma.sorteio.findUnique({ where: { jogoId } }),
      ]);
      expect(isValidPreSaleCommit(jogo, sorteio)).toBe(true);
      expect(jogo.hashSorteio).toBeTruthy();
      expect(jogo.seedSorteio).toBeTruthy();
      expect(sorteio?.fase).toBe("pendente");
      return { jogo, sorteio };
    };

    beforeAll(async () => {
      await prisma.$connect();
      process.env.CRON_SECRET = `p0-10-${suffix}`;

      const jogosRecorrentes = await import("@/app/api/jogos/recorrentes/route");
      const eventosRecorrentes = await import("@/app/api/eventos/process-recurring/route");
      const sorteios = await import("@/app/api/sorteios/route");
      createRecurring = jogosRecorrentes.POST;
      processRecurringGames = jogosRecorrentes.PUT;
      processRecurringEvents = eventosRecorrentes.POST;
      closeSorteio = sorteios.PATCH;
      revealSorteio = sorteios.POST;

      aldeia = await prisma.aldeia.create({
        data: {
          nome: `Aldeia P0-10 ${suffix}`,
          slug: `aldeia-p0-10-${suffix}`,
          tipoOrganizacao: "aldeia",
          telefone: "912345678",
          email: `p010-${suffix}@teste.invalid`,
          morada: "Rua P0-10, 1",
        },
      });

      admin = await prisma.user.create({
        data: {
          nome: `Admin P0-10 ${suffix}`,
          email: `admin-p0-10-${suffix}@teste.invalid`,
          password: "$2b$10$fakehash",
          role: "aldeia_admin",
          aldeiaId: aldeia.id,
          saldoCents: 10000,
        },
      });
      mocks.user = admin;

      evento = await prisma.evento.create({
        data: {
          nome: `Evento P0-10 ${suffix}`,
          slug: `evento-p0-10-${suffix}`,
          aldeiaId: aldeia.id,
          dataInicio: new Date(Date.now() - 86400000),
          dataFim: new Date(Date.now() + 30 * 86400000),
        },
      });
      eventIds.push(evento.id);
    });

    afterAll(async () => {
      mocks.user = null;
      if (gameIds.length) {
        await prisma.auditLog.deleteMany({ where: { resourceId: { in: gameIds } } });
        await prisma.participacao.deleteMany({ where: { jogoId: { in: gameIds } } });
        const sorteiosParaLimpar = await prisma.sorteio.findMany({
          where: { jogoId: { in: gameIds } },
          select: { id: true },
        });
        if (sorteiosParaLimpar.length) {
          await prisma.vencedorSorteio.deleteMany({
            where: { sorteioId: { in: sorteiosParaLimpar.map((item: any) => item.id) } },
          });
        }
        await prisma.sorteio.deleteMany({ where: { jogoId: { in: gameIds } } });
        await prisma.jogo.deleteMany({ where: { id: { in: gameIds } } });
      }
      if (eventIds.length) await prisma.evento.deleteMany({ where: { id: { in: eventIds } } });
      if (admin?.id) await prisma.user.deleteMany({ where: { id: admin.id } });
      if (aldeia?.id) await prisma.aldeia.deleteMany({ where: { id: aldeia.id } });
      await prisma.$disconnect();
      if (previousCronSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previousCronSecret;
    });

    it("fecha e revela um compromisso publicado antes da primeira venda", async () => {
      const jogo = await createGame({ nome: `Rifa commit reveal ${suffix}` });
      const commit = buildPreSaleCommit(jogo.id);
      await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
        jogoId: jogo.id,
        userId: admin.id,
        aldeiaId: aldeia.id,
        jogoNome: jogo.nome,
        commit,
      }));
      await prisma.participacao.create({
        data: {
          jogoId: jogo.id,
          dadosParticipacao: JSON.stringify({ numero: 1 }),
          nomeCliente: "Comprador de teste",
          emailCliente: `comprador-${suffix}@teste.invalid`,
          valorPagoCents: 200,
          metodoPagamento: "saldo",
          estadoPagamento: "concluido",
        },
      });

      const close = await closeSorteio(request({ jogoId: jogo.id, action: "commit" }));
      expect(close.status).toBe(200);
      expect((await close.json()).hash).toBe(commit.hashSorteio);

      const reveal = await revealSorteio(request({ jogoId: jogo.id, clientSeed: "" }));
      expect(reveal.status).toBe(200);
      const revealBody = await reveal.json();
      expect(revealBody.seedRevelada).toBe(commit.serverSeed);

      const [jogoFinal, sorteioFinal] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.sorteio.findUniqueOrThrow({ where: { jogoId: jogo.id } }),
      ]);
      expect(jogoFinal.isFinalizado).toBe(true);
      expect(sorteioFinal.fase).toBe("revelado");
      expect(sorteioFinal.hash).toBe(commit.hashSorteio);
      expect(sorteioFinal.seed).toBe(commit.serverSeed);
    });

    it("POST /api/jogos/recorrentes publica o compromisso na mesma transação e não expõe a seed", async () => {
      const response = await createRecurring(
        request({
          eventoId: evento.id,
          tipoJogo: "rifa",
          frequencia: "semanal",
          diaSemana: new Date().getDay(),
          hora: 9,
        }),
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      gameIds.push(body.jogo.id);
      expect(body.jogo.hashSorteio).toBeTruthy();
      expect(body.jogo.seedSorteio).toBeUndefined();
      await assertValidCommit(body.jogo.id);
    });

    it("bloqueia a venda PostgreSQL quando o compromisso pré-venda está ausente", async () => {
      const jogoSemCommit = await createGame({
        nome: `Rifa sem compromisso ${suffix}`,
      });
      const saldoAntes = (await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).saldoCents;

      const response = await postParticipacao(request({
        jogoId: jogoSemCommit.id,
        dadosParticipacao: { numeros: [1] },
        quantidade: 1,
        metodoPagamento: "saldo",
      }));
      expect(response.status).toBe(409);
      expect((await response.json()).code).toBe("PRE_COMMIT_REQUIRED");

      const [jogoDepois, participacoes, utilizadorDepois] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogoSemCommit.id } }),
        prisma.participacao.count({ where: { jogoId: jogoSemCommit.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: admin.id } }),
      ]);
      expect(jogoDepois.stockAtual).toBe(jogoSemCommit.stockAtual);
      expect(participacoes).toBe(0);
      expect(utilizadorDepois.saldoCents).toBe(saldoAntes);
    });

    it("recusa gerar compromisso depois de existir participação paga", async () => {
      const legacyGame = await createGame({
        nome: `Rifa legacy sem precommit ${suffix}`,
      });
      await prisma.participacao.create({
        data: {
          jogoId: legacyGame.id,
          userId: admin.id,
          dadosParticipacao: JSON.stringify({ numero: 1 }),
          valorPagoCents: 200,
          metodoPagamento: "saldo",
          estadoPagamento: "concluido",
        },
      });
      const [before, sorteiosBefore, auditBefore] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: legacyGame.id } }),
        prisma.sorteio.count({ where: { jogoId: legacyGame.id } }),
        prisma.auditLog.count({ where: { resourceId: legacyGame.id } }),
      ]);

      const response = await closeSorteio(
        request({ jogoId: legacyGame.id, action: "commit" }),
      );
      expect(response.status).toBe(409);
      expect((await response.json()).code).toBe("PRE_COMMIT_REQUIRED");

      const [after, sorteiosAfter, auditAfter] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: legacyGame.id } }),
        prisma.sorteio.count({ where: { jogoId: legacyGame.id } }),
        prisma.auditLog.count({ where: { resourceId: legacyGame.id } }),
      ]);
      expect(after.estado).toBe(before.estado);
      expect(after.hashSorteio).toBe(before.hashSorteio);
      expect(after.seedSorteio).toBe(before.seedSorteio);
      expect(after.updatedAt.toISOString()).toBe(before.updatedAt.toISOString());
      expect(sorteiosAfter).toBe(sorteiosBefore);
      expect(auditAfter).toBe(auditBefore);
    });

    it("PUT /api/jogos/recorrentes cria compromisso novo e não duplica a ocorrência", async () => {
      const parent = await createGame({
        nome: `Jogo recorrente pai ${suffix}`,
        recorrente: true,
        frequenciaRecorrencia: "semanal",
        proximaDataCriacao: new Date(Date.now() - 60000),
        configuracao: JSON.stringify({ frequencia: "semanal", numeroInicial: 1, numeroFinal: 100 }),
      });
      const parentCommit = buildPreSaleCommit(parent.id);
      await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
        jogoId: parent.id,
        userId: admin.id,
        aldeiaId: aldeia.id,
        jogoNome: parent.nome,
        commit: parentCommit,
      }));

      const first = await processRecurringGames(
        request(undefined, { authorization: `Bearer ${process.env.CRON_SECRET}` }),
      );
      expect(first.status).toBe(200);
      const firstBody = await first.json();
      const child = await prisma.jogo.findFirstOrThrow({ where: { jogoPaiId: parent.id } });
      gameIds.push(child.id);
      const childCommit = await assertValidCommit(child.id);
      expect(childCommit.jogo.seedSorteio).not.toBe(parentCommit.serverSeed);
      expect(childCommit.sorteio?.hash).not.toBe(parentCommit.hashSorteio);

      const second = await processRecurringGames(
        request(undefined, { authorization: `Bearer ${process.env.CRON_SECRET}` }),
      );
      expect(second.status).toBe(200);
      expect(await prisma.jogo.count({ where: { jogoPaiId: parent.id } })).toBe(1);
      expect(firstBody.jogos).toContain(child.id);
    });

    it("POST /api/eventos/process-recurring cria evento e jogos com compromisso por ocorrência", async () => {
      const template = await prisma.evento.create({
        data: {
          nome: `Template P0-10 ${suffix}`,
          slug: `template-p0-10-${suffix}`,
          aldeiaId: aldeia.id,
          dataInicio: new Date(Date.now() - 2 * 3600000),
          dataFim: new Date(Date.now() + 14 * 86400000),
          isTemplate: true,
          frequenciaRecorrencia: "semanal",
          diaSemanaRecorrencia: new Date().getDay(),
          proximaData: new Date(Date.now() - 60000),
          maxOcorrencias: 3,
          ocorrenciasCriadas: 0,
        },
      });
      eventIds.push(template.id);
      const templateGame = await createGame({
        nome: `Rifa do template ${suffix}`,
        eventoId: template.id,
      });
      const templateCommit = buildPreSaleCommit(templateGame.id);
      await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
        jogoId: templateGame.id,
        userId: admin.id,
        aldeiaId: aldeia.id,
        jogoNome: templateGame.nome,
        commit: templateCommit,
      }));

      const first = await processRecurringEvents(
        request(undefined, { "x-cron-secret": `p0-10-${suffix}` }),
      );
      expect(first.status).toBe(200);
      const firstBody = await first.json();
      const createdForTemplate = firstBody.createdEvents.filter((event: any) => event.templateId === template.id);
      expect(createdForTemplate).toHaveLength(1);
      const createdEventId = createdForTemplate[0].id;
      eventIds.push(createdEventId);

      const createdGame = await prisma.jogo.findFirstOrThrow({ where: { eventoId: createdEventId } });
      gameIds.push(createdGame.id);
      const childCommit = await assertValidCommit(createdGame.id);
      expect(childCommit.jogo.seedSorteio).not.toBe(templateGame.seedSorteio);
      expect(childCommit.sorteio?.hash).not.toBe(templateCommit.hashSorteio);

      const second = await processRecurringEvents(
        request(undefined, { "x-cron-secret": `p0-10-${suffix}` }),
      );
      expect(second.status).toBe(200);
      expect((await second.json()).createdEvents.filter((event: any) => event.templateId === template.id)).toHaveLength(0);
    });
  },
);
