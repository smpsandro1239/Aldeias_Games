// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    webhookEvent: {
      create: vi.fn(),
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

import { claimWebhookEvent, completeWebhookEvent } from "@/lib/webhook-helpers";
import { prisma } from "@/lib/db";

type MockFn = ReturnType<typeof vi.fn>;
const mockPrisma = {
  create: prisma.webhookEvent.create as unknown as MockFn,
  updateMany: prisma.webhookEvent.updateMany as unknown as MockFn,
  findFirst: prisma.webhookEvent.findFirst as unknown as MockFn,
};

describe("Webhook idempotency — fencing token", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.findFirst.mockResolvedValue({ status: "completed" });
  });

  it("creates an event with a unique lease token", async () => {
    mockPrisma.create.mockResolvedValue({});
    const token = await claimWebhookEvent("stripe", "evt_123", "participacao");
    expect(token).toEqual(expect.any(String));
    expect(mockPrisma.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        provider: "stripe",
        eventId: "evt_123",
        tipo: "participacao",
        status: "processing",
        leaseToken: token,
      }),
    });
  });

  it("returns null for a completed duplicate", async () => {
    const error = Object.assign(new Error("unique"), { code: "P2002" });
    mockPrisma.create.mockRejectedValue(error);
    mockPrisma.findFirst.mockResolvedValue({ status: "completed" });
    await expect(claimWebhookEvent("stripe", "evt_duplicate")).resolves.toBeNull();
    expect(mockPrisma.updateMany).toHaveBeenCalledTimes(2);
  });

  it("reclaims failed event with a new fencing token", async () => {
    const error = Object.assign(new Error("unique"), { code: "P2002" });
    mockPrisma.create.mockRejectedValue(error);
    mockPrisma.updateMany.mockResolvedValueOnce({ count: 1 });
    const token = await claimWebhookEvent("stripe", "evt_retry", "participacao");
    expect(token).toEqual(expect.any(String));
    expect(mockPrisma.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { provider: "stripe", eventId: "evt_retry", status: { in: ["failed", "received"] } },
      data: expect.objectContaining({ status: "processing", leaseToken: token }),
    }));
  });

  it("does not reclaim an active lease", async () => {
    const error = Object.assign(new Error("unique"), { code: "P2002" });
    mockPrisma.create.mockRejectedValue(error);
    mockPrisma.findFirst.mockResolvedValue({ status: "processing" });
    await expect(claimWebhookEvent("stripe", "evt_busy")).rejects.toThrow("WEBHOOK_EVENT_IN_PROGRESS");
  });

  it("rethrows non-unique database errors", async () => {
    mockPrisma.create.mockRejectedValue(new Error("Connection refused"));
    await expect(claimWebhookEvent("stripe", "evt_error")).rejects.toThrow("Connection refused");
  });

  it("supports MB WAY and metadata", async () => {
    mockPrisma.create.mockResolvedValue({});
    const token = await claimWebhookEvent("mbway", "tx_abc", "carregamento_saldo", { amount: 100 });
    expect(token).toEqual(expect.any(String));
    expect(mockPrisma.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        provider: "mbway",
        eventId: "tx_abc",
        tipo: "carregamento_saldo",
        leaseToken: token,
        metadata: { amount: 100 },
      }),
    });
  });

  it("completes only when provider, event and lease token match", async () => {
    mockPrisma.updateMany.mockResolvedValue({ count: 1 });
    const completed = await completeWebhookEvent("stripe", "evt_123", "owner-token", "completed");
    expect(completed).toBe(true);
    expect(mockPrisma.updateMany).toHaveBeenCalledWith({
      where: { provider: "stripe", eventId: "evt_123", status: "processing", leaseToken: "owner-token" },
      data: { status: "completed", leaseToken: null },
    });
  });

  it("rejects completion from a stale worker", async () => {
    mockPrisma.updateMany.mockResolvedValue({ count: 0 });
    await expect(completeWebhookEvent("stripe", "evt_123", "stale-token", "completed")).resolves.toBe(false);
  });

  it("stores failure metadata while clearing the owned lease", async () => {
    mockPrisma.updateMany.mockResolvedValue({ count: 1 });
    await completeWebhookEvent("mbway", "tx_xyz", "owner-token", "failed", { error: "timeout" });
    expect(mockPrisma.updateMany).toHaveBeenCalledWith({
      where: { provider: "mbway", eventId: "tx_xyz", status: "processing", leaseToken: "owner-token" },
      data: { status: "failed", leaseToken: null, metadata: { error: "timeout" } },
    });
  });
});
