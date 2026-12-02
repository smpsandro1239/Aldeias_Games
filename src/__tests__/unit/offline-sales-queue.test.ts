import { describe, expect, it } from "vitest";
import {
  countOfflineSalesRequiringReconciliation,
  mergeOfflineSalesAfterSync,
  isSyncableOfflineSale,
  preserveConcurrentOfflineSales,
  selectOfflineSalesForOperator,
  withOfflineSalesLock,
} from "@/features/vendedor/use-offline-sales";

describe("offline POS queue operator isolation", () => {
  const sales = [
    { id: "a1", operatorId: "operator-a", idempotencyKey: "key-a" },
    { id: "b1", operatorId: "operator-b", idempotencyKey: "key-b" },
    { id: "legacy", idempotencyKey: "legacy-key" },
  ];


  it("counts legacy and malformed records that must be reconciled", () => {
    expect(countOfflineSalesRequiringReconciliation([
      { id: "assigned", operatorId: "operator-a", jogoId: "game-a", quantidade: 1, metodoPagamento: "dinheiro", timestamp: 1 },
      { id: "legacy", jogoId: "game-b", quantidade: 1, metodoPagamento: "dinheiro", timestamp: 2 },
      { id: "broken", operatorId: "operator-a", jogoId: "game-c", quantidade: "1", metodoPagamento: "dinheiro", timestamp: 3 },
      null,
      "unreadable",
    ])).toBe(4);
  });

  it("only syncs cash sales with positive quantities and finite timestamps", () => {
    const cashSale = {
      id: "cash-1",
      operatorId: "operator-a",
      jogoId: "game-a",
      quantidade: 1,
      metodoPagamento: "dinheiro",
      timestamp: 100,
      idempotencyKey: "cash-key",
    };
    expect(isSyncableOfflineSale(cashSale)).toBe(true);
    expect(isSyncableOfflineSale({ ...cashSale, metodoPagamento: "mbway" })).toBe(false);
    expect(isSyncableOfflineSale({ ...cashSale, metodoPagamento: "stripe" })).toBe(false);
    expect(isSyncableOfflineSale({ ...cashSale, quantidade: 0 })).toBe(false);
    expect(isSyncableOfflineSale({ ...cashSale, timestamp: Number.POSITIVE_INFINITY })).toBe(false);
    expect(countOfflineSalesRequiringReconciliation([
      cashSale,
      { ...cashSale, id: "mbway-1", metodoPagamento: "mbway" },
      { ...cashSale, id: "zero-quantity", quantidade: 0 },
      { ...cashSale, id: "invalid-time", timestamp: Number.NaN },
    ])).toBe(3);
  });

  it("flags an unreadable or non-array queue root for manual reconciliation", () => {
    expect(countOfflineSalesRequiringReconciliation({ corrupted: true })).toBe(1);
    expect(countOfflineSalesRequiringReconciliation("invalid-json")).toBe(1);
  });

  it("only exposes sales owned by the active operator", () => {
    expect(selectOfflineSalesForOperator(sales, "operator-a")).toEqual([sales[0]]);
    expect(selectOfflineSalesForOperator(sales, "operator-b")).toEqual([sales[1]]);
    expect(selectOfflineSalesForOperator(sales, "")).toEqual([]);
  });

  it("preserves other operators and legacy entries when a queue snapshot is synced", () => {
    const latest = [
      ...sales,
      { id: "a2", operatorId: "operator-a", idempotencyKey: "key-a2" },
    ];
    const remaining = preserveConcurrentOfflineSales(latest, [sales[0]]);
    expect(remaining).toEqual([sales[1], sales[2], latest[3]]);
  });


  it("preserves malformed and unknown entries instead of deleting possible offline sales", () => {
    const malformed = { jogoId: "game-unknown", quantidade: 1 };
    const latest = [sales[0], malformed, null, "legacy-raw"];
    expect(preserveConcurrentOfflineSales(latest, [sales[0]])).toEqual([
      malformed,
      null,
      "legacy-raw",
    ]);
  });

  it("matches legacy queue entries by their stable id when idempotencyKey is absent", () => {
    const legacy = { id: "legacy-sale-id", operatorId: "operator-a" };
    expect(preserveConcurrentOfflineSales([legacy], [
      { id: "legacy-sale-id", operatorId: "operator-a", idempotencyKey: "legacy-sale-id" },
    ])).toEqual([]);
  });

  it("does not treat an identical idempotency key from another operator as the same sale", () => {
    const latest = [
      { id: "a1", operatorId: "operator-a", idempotencyKey: "shared-key" },
      { id: "b1", operatorId: "operator-b", idempotencyKey: "shared-key" },
    ];
    expect(preserveConcurrentOfflineSales(latest, [latest[0]])).toEqual([latest[1]]);
  });

  it("serializes queue mutations through the same exclusive cross-tab lock", async () => {
    let tail: Promise<void> = Promise.resolve();
    let active = 0;
    let maximumActive = 0;
    const requestedNames: string[] = [];
    const lockManager = {
      request: async (name: string, _options: { mode: "exclusive" }, callback: () => Promise<number>) => {
        requestedNames.push(name);
        const previous = tail;
        let release!: () => void;
        tail = new Promise<void>((resolve) => { release = resolve; });
        await previous;
        try {
          return await callback();
        } finally {
          release();
        }
      },
    };

    const mutate = () => withOfflineSalesLock(async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return active;
    }, lockManager as unknown as LockManager);

    await Promise.all([mutate(), mutate(), mutate()]);

    expect(maximumActive).toBe(1);
    expect(requestedNames).toEqual([
      "aldeias_offline_sales:exclusive",
      "aldeias_offline_sales:exclusive",
      "aldeias_offline_sales:exclusive",
    ]);
  });

  it("fails closed when the browser has no cross-tab lock manager", async () => {
    await expect(withOfflineSalesLock(async () => "should-not-run", null)).rejects.toThrow(
      "bloqueios seguros entre separadores",
    );
  });


  it("does not reinsert a failed local result after another tab confirmed and removed the sale", () => {
    const confirmedElsewhere = {
      id: "shared-sale",
      operatorId: "operator-a",
      idempotencyKey: "shared-key",
    };
    expect(mergeOfflineSalesAfterSync(
      [],
      [confirmedElsewhere],
      [confirmedElsewhere],
    )).toEqual([]);
  });

  it("retains a failed sale only while it still exists in the shared queue", () => {
    const failed = { id: "failed", operatorId: "operator-a", idempotencyKey: "failed-key" };
    const newSale = { id: "new", operatorId: "operator-a", idempotencyKey: "new-key" };
    expect(mergeOfflineSalesAfterSync([failed, newSale], [failed], [failed])).toEqual([
      failed,
      newSale,
    ]);
  });

});
