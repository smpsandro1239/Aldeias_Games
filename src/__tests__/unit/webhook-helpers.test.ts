// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  updateMany: vi.fn(),
  findFirst: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    webhookEvent: {
      create: mocks.create,
      updateMany: mocks.updateMany,
      findFirst: mocks.findFirst,
    },
  },
}));

import { claimWebhookEvent } from "@/lib/webhook-helpers";

const duplicateError = Object.assign(new Error("unique constraint"), { code: "P2002" });

describe("claimWebhookEvent — recuperação de leases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.create.mockResolvedValue({ id: "webhook-1" });
    mocks.updateMany.mockResolvedValue({ count: 0 });
    mocks.findFirst.mockResolvedValue({ status: "completed" });
  });

  it("reclama um evento novo", async () => {
    await expect(claimWebhookEvent("stripe", "evt-new")).resolves.toEqual(expect.any(String));
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        provider: "stripe",
        eventId: "evt-new",
        status: "processing",
      }),
    });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("reclama atomicamente um evento anteriormente falhado", async () => {
    mocks.create.mockRejectedValue(duplicateError);
    mocks.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(claimWebhookEvent("mbway", "evt-failed")).resolves.toEqual(expect.any(String));
    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: {
        provider: "mbway",
        eventId: "evt-failed",
        status: { in: ["failed", "received"] },
      },
      data: expect.objectContaining({ status: "processing", leaseToken: expect.any(String) }),
    });
  });

  it("reconhece como duplicado apenas um evento concluído", async () => {
    mocks.create.mockRejectedValue(duplicateError);
    mocks.findFirst.mockResolvedValue({ status: "completed" });

    await expect(claimWebhookEvent("stripe", "evt-completed")).resolves.toBeNull();
    expect(mocks.updateMany).toHaveBeenCalledTimes(2);
  });

  it("não confirma com HTTP 200 um evento ainda em processamento", async () => {
    mocks.create.mockRejectedValue(duplicateError);
    mocks.findFirst.mockResolvedValue({ status: "processing" });

    await expect(claimWebhookEvent("stripe", "evt-active")).rejects.toThrow(
      "WEBHOOK_EVENT_IN_PROGRESS",
    );
    expect(mocks.updateMany).toHaveBeenCalledTimes(2);
  });

  it("recupera um evento processing cuja lease expirou", async () => {
    mocks.create.mockRejectedValue(duplicateError);
    mocks.updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    await expect(claimWebhookEvent("mbway", "evt-stale")).resolves.toEqual(expect.any(String));
    expect(mocks.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          provider: "mbway",
          eventId: "evt-stale",
          status: "processing",
          updatedAt: { lt: expect.any(Date) },
        }),
      }),
    );
  });
});
