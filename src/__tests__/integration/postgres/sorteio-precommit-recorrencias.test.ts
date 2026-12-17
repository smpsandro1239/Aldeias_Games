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
        await prisma.numeroVendido.deleteMany({ where: { jogoId: { in: gameIds } } });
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
      if (admin?.id) {
        await prisma.transacao.deleteMany({ where: { userId: admin.id } });
        await prisma.user.deleteMany({ where: { id: admin.id } });
      }
      if (aldeia?.id) await prisma.aldeia.deleteMany({ where: { id: aldeia.id } });
      await prisma.$disconnect();
      if (previousCronSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previousCronSecret;
    });

    it("fecha e revela um compromisso publicado antes da primeira venda", async () => {
      const jogo = await createGame({ nome: `Rifa commit reveal ${suffix}`, dataSorteio: new Date(Date.now() - 60_000) });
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

      const rejectedReveal = await revealSorteio(request({ jogoId: jogo.id, clientSeed: "wrong-client-seed" }));
      expect(rejectedReveal.status).toBe(400);
      const rejectedAttempt = await prisma.auditLog.findFirstOrThrow({
        where: { resourceId: jogo.id, action: "sorteio.reveal_attempt_rejected" },
        orderBy: { createdAt: "desc" },
      });
      expect((rejectedAttempt.metadata as Record<string, unknown>).reason).toBe("CLIENT_SEED_MISMATCH");
      expect((rejectedAttempt.metadata as Record<string, unknown>).attemptHash).toBeTruthy();

      const reveal = await revealSorteio(request({ jogoId: jogo.id, clientSeed: "" }));
      expect(reveal.status).toBe(200);
      const revealBody = await reveal.json();
      expect(revealBody.seedRevelada).toBe(commit.serverSeed);

      const [jogoFinal, sorteioFinal, revealAudit] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.sorteio.findUniqueOrThrow({ where: { jogoId: jogo.id } }),
        prisma.auditLog.findFirstOrThrow({
          where: { resourceId: jogo.id, action: "sorteio.reveal" },
          orderBy: { createdAt: "desc" },
        }),
      ]);
      const provenance = revealAudit.metadata as Record<string, unknown>;
      expect(jogoFinal.isFinalizado).toBe(true);
      expect(sorteioFinal.fase).toBe("revelado");
      expect(sorteioFinal.hash).toBe(commit.hashSorteio);
      expect(sorteioFinal.seed).toBe(commit.serverSeed);
      expect(provenance.commitAt).toBe(commit.committedAtIso);
      expect(provenance.revealedAt).toBeTruthy();
      expect(provenance.actor).toBe(admin.id);
      expect(provenance.algorithmVersion).toBe("sha256-v1");
    });

    it("POST /api/jogos/recorrentes publica compromisso para Rifa e Poio sem expor a seed", async () => {
      for (const tipoJogo of ["rifa", "poio_da_vaca"] as const) {
        const response = await createRecurring(
          request({
            eventoId: evento.id,
            tipoJogo,
            frequencia: "semanal",
            diaSemana: new Date().getDay(),
            hora: 9,
          }),
        );
        expect(response.status).toBe(200);
        const body = await response.json();
        gameIds.push(body.jogo.id);
        expect(body.jogo.tipo).toBe(tipoJogo);
        expect(body.jogo.hashSorteio).toBeTruthy();
        expect(body.jogo.seedSorteio).toBeUndefined();
        await assertValidCommit(body.jogo.id);
      }
    });

    it("bloqueia vendas PostgreSQL sem compromisso pré-venda para Rifa e Poio, sem efeitos persistidos", async () => {
      for (const tipo of ["rifa", "poio_da_vaca"] as const) {
        const jogoSemCommit = await createGame({
          nome: tipo + " sem compromisso " + suffix,
          tipo,
        });
        const [utilizadorAntes, ledgerAntes, auditAntes] = await Promise.all([
          prisma.user.findUniqueOrThrow({ where: { id: admin.id } }),
          prisma.transacao.count({ where: { userId: admin.id } }),
          prisma.auditLog.count({ where: { resourceId: jogoSemCommit.id } }),
        ]);
        const dadosParticipacao = tipo === "rifa"
          ? { numeros: [1] }
          : { coordenadas: [{ letra: "A", numero: 1 }] };

        const response = await postParticipacao(request({
          jogoId: jogoSemCommit.id,
          dadosParticipacao,
          quantidade: 1,
          metodoPagamento: "saldo",
        }));
        expect(response.status).toBe(409);
        expect((await response.json()).code).toBe("PRE_COMMIT_REQUIRED");

        const [jogoDepois, participacoes, utilizadorDepois, ledgerDepois, auditDepois] = await Promise.all([
          prisma.jogo.findUniqueOrThrow({ where: { id: jogoSemCommit.id } }),
          prisma.participacao.count({ where: { jogoId: jogoSemCommit.id } }),
          prisma.user.findUniqueOrThrow({ where: { id: admin.id } }),
          prisma.transacao.count({ where: { userId: admin.id } }),
          prisma.auditLog.count({ where: { resourceId: jogoSemCommit.id } }),
        ]);
        expect(jogoDepois.stockAtual).toBe(jogoSemCommit.stockAtual);
        expect(jogoDepois.totalParticipacoes).toBe(jogoSemCommit.totalParticipacoes);
        expect(participacoes).toBe(0);
        expect(utilizadorDepois.saldoCents).toBe(utilizadorAntes.saldoCents);
        expect(utilizadorDepois.updatedAt.toISOString()).toBe(utilizadorAntes.updatedAt.toISOString());
        expect(ledgerDepois).toBe(ledgerAntes);
        expect(auditDepois).toBe(auditAntes);
      }
    });

    it("permite venda PostgreSQL de Rifa e Poio quando o compromisso pré-venda é válido", async () => {
      for (const tipo of ["rifa", "poio_da_vaca"] as const) {
        const jogo = await createGame({ nome: tipo + " com compromisso " + suffix, tipo });
        const commit = buildPreSaleCommit(jogo.id);
        await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
          jogoId: jogo.id,
          userId: admin.id,
          aldeiaId: aldeia.id,
          jogoNome: jogo.nome,
          commit,
        }));
        const [utilizadorAntes, ledgerAntes] = await Promise.all([
          prisma.user.findUniqueOrThrow({ where: { id: admin.id } }),
          prisma.transacao.count({ where: { userId: admin.id } }),
        ]);
        const dadosParticipacao = tipo === "rifa"
          ? { numeros: [1] }
          : { coordenadas: [{ letra: "A", numero: 1 }] };

        const response = await postParticipacao(request({
          jogoId: jogo.id,
          dadosParticipacao,
          quantidade: 1,
          metodoPagamento: "saldo",
          dadosCliente: {
            nome: "Comprador " + tipo,
            email: "comprador-" + tipo + "-" + suffix + "@teste.invalid",
            telefone: "912345678",
          },
        }));
        expect(response.status).toBe(201);

        const [jogoDepois, participacoes, utilizadorDepois, ledgerDepois, sorteio] = await Promise.all([
          prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
          prisma.participacao.count({ where: { jogoId: jogo.id, estadoPagamento: "concluido" } }),
          prisma.user.findUniqueOrThrow({ where: { id: admin.id } }),
          prisma.transacao.count({ where: { userId: admin.id } }),
          prisma.sorteio.findUnique({ where: { jogoId: jogo.id } }),
        ]);
        expect(jogoDepois.stockAtual).toBe(jogo.stockAtual - 1);
        expect(jogoDepois.totalParticipacoes).toBe(jogo.totalParticipacoes + 1);
        expect(participacoes).toBe(1);
        expect(utilizadorDepois.saldoCents).toBe(utilizadorAntes.saldoCents - 200);
        expect(ledgerDepois).toBe(ledgerAntes + 1);
        expect(isValidPreSaleCommit(jogoDepois, sorteio)).toBe(true);
      }
    });

    it("recusa gerar compromisso tardio após participação paga em Rifa e Poio", async () => {
      for (const tipo of ["rifa", "poio_da_vaca"] as const) {
        const legacyGame = await createGame({
          nome: tipo + " legacy sem precommit " + suffix,
          tipo,
        });
        const dadosParticipacao = tipo === "rifa"
          ? { numero: 1 }
          : { coordenadas: [{ letra: "A", numero: 1 }] };
        await prisma.participacao.create({
          data: {
            jogoId: legacyGame.id,
            userId: admin.id,
            dadosParticipacao: JSON.stringify(dadosParticipacao),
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
      }
    });

    it("PUT /api/jogos/recorrentes cria compromisso novo para Rifa e Poio sem duplicar ocorrências", async () => {
      const parents: Array<{ jogo: any; commit: ReturnType<typeof buildPreSaleCommit> }> = [];
      for (const tipo of ["rifa", "poio_da_vaca"] as const) {
        const jogo = await createGame({
          nome: tipo + " recorrente pai " + suffix,
          tipo,
          recorrente: true,
          frequenciaRecorrencia: "semanal",
          proximaDataCriacao: new Date(Date.now() - 60000),
          configuracao: JSON.stringify({ frequencia: "semanal", numeroInicial: 1, numeroFinal: 100 }),
        });
        const commit = buildPreSaleCommit(jogo.id);
        await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
          jogoId: jogo.id,
          userId: admin.id,
          aldeiaId: aldeia.id,
          jogoNome: jogo.nome,
          commit,
        }));
        parents.push({ jogo, commit });
      }

      const first = await processRecurringGames(
        request(undefined, { authorization: `Bearer ${process.env.CRON_SECRET}` }),
      );
      expect(first.status).toBe(200);
      const firstBody = await first.json();
      for (const parent of parents) {
        const child = await prisma.jogo.findFirstOrThrow({ where: { jogoPaiId: parent.jogo.id } });
        gameIds.push(child.id);
        const childCommit = await assertValidCommit(child.id);
        expect(childCommit.jogo.seedSorteio).not.toBe(parent.commit.serverSeed);
        expect(childCommit.sorteio?.hash).not.toBe(parent.commit.hashSorteio);
        expect(firstBody.jogos).toContain(child.id);
      }

      const second = await processRecurringGames(
        request(undefined, { authorization: `Bearer ${process.env.CRON_SECRET}` }),
      );
      expect(second.status).toBe(200);
      for (const parent of parents) {
        expect(await prisma.jogo.count({ where: { jogoPaiId: parent.jogo.id } })).toBe(1);
      }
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
      const templateGames: Array<{ jogo: any; commit: ReturnType<typeof buildPreSaleCommit> }> = [];
      for (const tipo of ["rifa", "poio_da_vaca"] as const) {
        const jogo = await createGame({
          nome: tipo + " do template " + suffix,
          tipo,
          eventoId: template.id,
        });
        const commit = buildPreSaleCommit(jogo.id);
        await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
          jogoId: jogo.id,
          userId: admin.id,
          aldeiaId: aldeia.id,
          jogoNome: jogo.nome,
          commit,
        }));
        templateGames.push({ jogo, commit });
      }

      const first = await processRecurringEvents(
        request(undefined, { "x-cron-secret": `p0-10-${suffix}` }),
      );
      expect(first.status).toBe(200);
      const firstBody = await first.json();
      const createdForTemplate = firstBody.createdEvents.filter((event: any) => event.templateId === template.id);
      expect(createdForTemplate).toHaveLength(1);
      const createdEventId = createdForTemplate[0].id;
      eventIds.push(createdEventId);

      for (const templateGame of templateGames) {
        const createdGame = await prisma.jogo.findFirstOrThrow({
          where: { eventoId: createdEventId, jogoPaiId: templateGame.jogo.id },
        });
        gameIds.push(createdGame.id);
        const childCommit = await assertValidCommit(createdGame.id);
        expect(childCommit.jogo.seedSorteio).not.toBe(templateGame.commit.serverSeed);
        expect(childCommit.sorteio?.hash).not.toBe(templateGame.commit.hashSorteio);
      }

      const second = await processRecurringEvents(
        request(undefined, { "x-cron-secret": `p0-10-${suffix}` }),
      );
      expect(second.status).toBe(200);
      expect((await second.json()).createdEvents.filter((event: any) => event.templateId === template.id)).toHaveLength(0);
    });
  },
);
