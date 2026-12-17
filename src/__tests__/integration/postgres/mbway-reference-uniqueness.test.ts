// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";

describe.skipIf(!process.env.DATABASE_URL?.startsWith("postgresql://"))(
  "PostgreSQL 16 — unicidade da referência externa MB WAY",
  () => {
    beforeAll(async () => { await prisma.$connect(); });
    afterAll(async () => { await prisma.$disconnect(); });

    it("rejeita duas participações MB WAY com a mesma referência externa", async () => {
      const suffix = randomUUID();
      const reference = `audit-mbway-${suffix}`;
      const aldeia = await prisma.aldeia.create({
        data: {
          nome: `Aldeia MB WAY ${suffix}`,
          slug: `mbway-${suffix}`,
          tipoOrganizacao: "aldeia",
        },
      });
      const evento = await prisma.evento.create({
        data: {
          nome: `Evento MB WAY ${suffix}`,
          slug: `evento-mbway-${suffix}`,
          dataInicio: new Date("2026-01-01T00:00:00.000Z"),
          dataFim: new Date("2027-01-01T00:00:00.000Z"),
          aldeiaId: aldeia.id,
        },
      });
      const jogo = await prisma.jogo.create({
        data: {
          nome: `Jogo MB WAY ${suffix}`,
          tipo: "rifa",
          configuracao: "{}",
          precoCents: 100,
          stockInicial: 2,
          stockAtual: 2,
          estado: "aberto",
          eventoId: evento.id,
          aldeiaId: aldeia.id,
        },
      });

      try {
        const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
          SELECT indexname
          FROM pg_indexes
          WHERE schemaname = 'public'
            AND indexname = 'participacoes_mbway_referencia_unique'
        `;
        expect(indexes).toHaveLength(1);

        const data = {
          dadosParticipacao: "{}",
          valorPagoCents: 100,
          metodoPagamento: "mbway" as const,
          estadoPagamento: "pendente" as const,
          referenciaPagamento: reference,
          jogoId: jogo.id,
        };
        // Disparar as duas inserções em simultâneo: a constraint PostgreSQL,
        // e não apenas uma validação sequencial na aplicação, tem de arbitrar a corrida.
        const attempts = await Promise.allSettled([
          prisma.participacao.create({ data }),
          prisma.participacao.create({ data }),
        ]);

        const fulfilled = attempts.filter(
          (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof prisma.participacao.create>>> =>
            result.status === "fulfilled",
        );
        const rejected = attempts.filter(
          (result): result is PromiseRejectedResult => result.status === "rejected",
        );

        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect(rejected[0].reason).toMatchObject({ code: "P2002" });
        expect(await prisma.participacao.count({
          where: { metodoPagamento: "mbway", referenciaPagamento: reference },
        })).toBe(1);
      } finally {
        await prisma.participacao.deleteMany({ where: { jogoId: jogo.id } });
        await prisma.jogo.delete({ where: { id: jogo.id } });
        await prisma.evento.delete({ where: { id: evento.id } });
        await prisma.aldeia.delete({ where: { id: aldeia.id } });
      }
    });
    it("permite uma sessão Stripe partilhada por várias participações", async () => {
      const suffix = randomUUID();
      const reference = `cs-audit-stripe-${suffix}`;
      const aldeia = await prisma.aldeia.create({
        data: {
          nome: `Aldeia Stripe ${suffix}`,
          slug: `stripe-${suffix}`,
          tipoOrganizacao: "aldeia",
        },
      });
      const evento = await prisma.evento.create({
        data: {
          nome: `Evento Stripe ${suffix}`,
          slug: `evento-stripe-${suffix}`,
          dataInicio: new Date("2026-01-01T00:00:00.000Z"),
          dataFim: new Date("2027-01-01T00:00:00.000Z"),
          aldeiaId: aldeia.id,
        },
      });
      const jogo = await prisma.jogo.create({
        data: {
          nome: `Jogo Stripe ${suffix}`,
          tipo: "rifa",
          configuracao: "{}",
          precoCents: 100,
          stockInicial: 2,
          stockAtual: 2,
          estado: "aberto",
          eventoId: evento.id,
          aldeiaId: aldeia.id,
        },
      });

      try {
        const data = {
          dadosParticipacao: "{}",
          valorPagoCents: 100,
          metodoPagamento: "stripe" as const,
          estadoPagamento: "concluido" as const,
          referenciaPagamento: reference,
          jogoId: jogo.id,
        };
        await prisma.participacao.create({ data });
        await prisma.participacao.create({ data });
        expect(await prisma.participacao.count({
          where: { metodoPagamento: "stripe", referenciaPagamento: reference },
        })).toBe(2);
      } finally {
        await prisma.participacao.deleteMany({ where: { jogoId: jogo.id } });
        await prisma.jogo.delete({ where: { id: jogo.id } });
        await prisma.evento.delete({ where: { id: evento.id } });
        await prisma.aldeia.delete({ where: { id: aldeia.id } });
      }
    });

  },
);
