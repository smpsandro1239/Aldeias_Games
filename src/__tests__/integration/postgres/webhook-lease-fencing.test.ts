// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import {
  claimWebhookEvent,
  completeWebhookEvent,
} from "@/lib/webhook-helpers";

describe.skipIf(!process.env.DATABASE_URL?.startsWith("postgresql://"))(
  "PostgreSQL 16 — concorrência e fencing de leases dos webhooks",
  () => {
    beforeAll(async () => {
      await prisma.$connect();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    it("permite um único worker adquirir a lease e impede o worker obsoleto de concluir", async () => {
      const provider = "stripe";
      const eventId = `evt_lease_${process.pid}_${randomUUID()}`;

      try {
        const claims = await Promise.allSettled([
          claimWebhookEvent(provider, eventId),
          claimWebhookEvent(provider, eventId),
        ]);

        const acquired = claims.filter(
          (result): result is PromiseFulfilledResult<string> =>
            result.status === "fulfilled" && typeof result.value === "string",
        );
        const rejected = claims.filter((result) => result.status === "rejected");

        expect(acquired).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
          message: "WEBHOOK_EVENT_IN_PROGRESS",
        });

        const oldToken = acquired[0].value;

        // Force lease expiry in PostgreSQL itself (Prisma @updatedAt would
        // otherwise refresh the timestamp during a normal model update).
        await prisma.$executeRaw`
          UPDATE "webhook_events"
          SET "updatedAt" = NOW() - INTERVAL '6 minutes'
          WHERE "provider" = ${provider} AND "eventId" = ${eventId}
        `;

        const newToken = await claimWebhookEvent(provider, eventId);
        expect(newToken).toEqual(expect.any(String));
        expect(newToken).not.toBe(oldToken);

        expect(await completeWebhookEvent(
          provider,
          eventId,
          oldToken,
          "completed",
        )).toBe(false);

        const current = await prisma.webhookEvent.findUniqueOrThrow({
          where: { provider_eventId: { provider, eventId } },
        });
        expect(current.status).toBe("processing");
        expect(current.leaseToken).toBe(newToken);

        expect(await completeWebhookEvent(
          provider,
          eventId,
          newToken!,
          "completed",
        )).toBe(true);
      } finally {
        await prisma.webhookEvent.deleteMany({
          where: { provider, eventId },
        });
      }
    });
  },
);
