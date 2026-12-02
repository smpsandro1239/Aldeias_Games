// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";

describe.skipIf(!process.env.DATABASE_URL?.startsWith("postgresql://"))(
  "PostgreSQL — unicidade de pedidos RGPD pendentes",
  () => {
    beforeAll(async () => { await prisma.$connect(); });
    afterAll(async () => { await prisma.$disconnect(); });

    it("permite apenas um pedido pendente por utilizador, mesmo em inserções concorrentes", async () => {
      const suffix = randomUUID();
      const user = await prisma.user.create({
        data: {
          email: `rgpd-unique-${suffix}@example.invalid`,
          password: "not-a-real-password-hash",
          nome: `RGPD uniqueness ${suffix}`,
        },
        select: { id: true },
      });

      try {
        const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
          SELECT indexname
          FROM pg_indexes
          WHERE schemaname = 'public'
            AND indexname = 'direito_esquecimento_one_pending_per_user'
        `;
        expect(indexes).toHaveLength(1);

        const attempts = await Promise.allSettled([
          prisma.direitoEsquecimento.create({ data: { userId: user.id, estado: "pendente" } }),
          prisma.direitoEsquecimento.create({ data: { userId: user.id, estado: "pendente" } }),
        ]);
        const fulfilled = attempts.filter((result) => result.status === "fulfilled");
        const rejected = attempts.filter((result) => result.status === "rejected");

        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "P2002" });
        expect(await prisma.direitoEsquecimento.count({ where: { userId: user.id, estado: "pendente" } })).toBe(1);

        // A regra é parcial: um pedido já processado não impede um novo pedido pendente.
        await prisma.direitoEsquecimento.updateMany({
          where: { userId: user.id, estado: "pendente" },
          data: { estado: "processado", processadoEm: new Date() },
        });
        await expect(prisma.direitoEsquecimento.create({
          data: { userId: user.id, estado: "pendente" },
        })).resolves.toMatchObject({ estado: "pendente", userId: user.id });
      } finally {
        await prisma.direitoEsquecimento.deleteMany({ where: { userId: user.id } });
        await prisma.user.delete({ where: { id: user.id } });
      }
    });
  },
);
