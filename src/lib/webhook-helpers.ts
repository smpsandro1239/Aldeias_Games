import { prisma } from "@/lib/db";

/**
 * Claims a webhook event for processing.
 *
 * Completed events are acknowledged as duplicates. Failed/received events can
 * be retried atomically. A processing lease older than five minutes can be
 * reclaimed after a crashed worker; an active lease throws so the provider
 * retries instead of receiving a false 200 and permanently losing the event.
 */

export async function claimWebhookEvent(
  provider: string,
  eventId: string,
  tipo?: string,
  metadata?: Record<string, unknown>
): Promise<boolean> {
  try {
    await prisma.webhookEvent.create({
      data: {
        provider,
        eventId,
        tipo: tipo || null,
        status: "processing",
        metadata: (metadata || undefined) as any,
      },
    });
    return true;
  } catch (error: unknown) {
    // Unique constraint violation = duplicate event
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      const retryData = {
        status: "processing",
        updatedAt: new Date(),
        ...(tipo ? { tipo } : {}),
        ...(metadata ? { metadata: metadata as any } : {}),
      };

      // Falhas anteriores e eventos legados recebidos podem ser reclamados
      // imediatamente por compare-and-swap.
      const retried = await prisma.webhookEvent.updateMany({
        where: { provider, eventId, status: { in: ["failed", "received"] } },
        data: retryData,
      });
      if (retried.count === 1) return true;

      // Se o worker anterior caiu depois do claim, a lease expira. O limite é
      // superior ao timeout máximo normal do processamento serverless.
      const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
      const reclaimed = await prisma.webhookEvent.updateMany({
        where: {
          provider,
          eventId,
          status: "processing",
          updatedAt: { lt: staleBefore },
        },
        data: retryData,
      });
      if (reclaimed.count === 1) return true;

      const existing = await prisma.webhookEvent.findFirst({
        where: { provider, eventId },
        select: { status: true },
      });
      if (existing?.status === "completed") return false;
      if (existing?.status === "processing") {
        throw new Error("WEBHOOK_EVENT_IN_PROGRESS");
      }
      throw new Error("WEBHOOK_EVENT_CLAIM_CONFLICT");
    }
    throw error;
  }
}

/**
 * Marks a webhook event as completed or failed.
 */
export async function completeWebhookEvent(
  provider: string,
  eventId: string,
  status: "completed" | "failed",
  metadata?: Record<string, unknown>
): Promise<void> {
  await prisma.webhookEvent.updateMany({
    where: { provider, eventId },
    data: {
      status,
      ...(metadata ? { metadata: metadata as any } : {}),
    },
  });
}
