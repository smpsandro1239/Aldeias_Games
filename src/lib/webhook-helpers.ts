import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";

const WEBHOOK_LEASE_MS = 5 * 60 * 1000;

/**
 * Claims a webhook event and returns the unique fencing token for this
 * acquisition. A null result means the event was already completed.
 *
 * Every retry/reclaim receives a new token. Completion is conditional on
 * that token, so a worker whose lease was replaced cannot overwrite the
 * newer worker's state.
 */
export async function claimWebhookEvent(
  provider: string,
  eventId: string,
  tipo?: string,
  metadata?: Record<string, unknown>
): Promise<string | null> {
  const leaseToken = randomUUID();
  const now = new Date();
  const retryData = {
    status: "processing",
    leaseToken,
    updatedAt: now,
    ...(tipo ? { tipo } : {}),
    ...(metadata ? { metadata: metadata as any } : {}),
  };

  try {
    await prisma.webhookEvent.create({
      data: {
        provider,
        eventId,
        tipo: tipo || null,
        status: "processing",
        leaseToken,
        metadata: (metadata || undefined) as any,
      },
    });
    return leaseToken;
  } catch (error: unknown) {
    if (
      !error ||
      typeof error !== "object" ||
      !("code" in error) ||
      (error as { code: string }).code !== "P2002"
    ) {
      throw error;
    }
  }

  // A failed/legacy received event can be reclaimed with compare-and-swap.
  const retried = await prisma.webhookEvent.updateMany({
    where: { provider, eventId, status: { in: ["failed", "received"] } },
    data: retryData,
  });
  if (retried.count === 1) return leaseToken;

  // A processing lease can only be reclaimed after its last heartbeat/update
  // is older than the lease duration. The new token fences the previous owner.
  const staleBefore = new Date(now.getTime() - WEBHOOK_LEASE_MS);
  const reclaimed = await prisma.webhookEvent.updateMany({
    where: {
      provider,
      eventId,
      status: "processing",
      updatedAt: { lt: staleBefore },
    },
    data: retryData,
  });
  if (reclaimed.count === 1) return leaseToken;

  const existing = await prisma.webhookEvent.findFirst({
    where: { provider, eventId },
    select: { status: true },
  });
  if (existing?.status === "completed") return null;
  if (existing?.status === "processing") {
    throw new Error("WEBHOOK_EVENT_IN_PROGRESS");
  }
  throw new Error("WEBHOOK_EVENT_CLAIM_CONFLICT");
}

/**
 * Completes an event only while this worker still owns its lease.
 * Returns false if ownership was lost or the event no longer exists.
 */
export async function completeWebhookEvent(
  provider: string,
  eventId: string,
  leaseToken: string,
  status: "completed" | "failed",
  metadata?: Record<string, unknown>
): Promise<boolean> {
  const updated = await prisma.webhookEvent.updateMany({
    where: { provider, eventId, status: "processing", leaseToken },
    data: {
      status,
      leaseToken: null,
      ...(metadata ? { metadata: metadata as any } : {}),
    },
  });
  return updated.count === 1;
}
