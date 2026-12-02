import { describe, expect, it } from "vitest";
import {
  preserveConcurrentOfflineSales,
  selectOfflineSalesForOperator,
} from "@/features/vendedor/use-offline-sales";

describe("offline POS queue operator isolation", () => {
  const sales = [
    { id: "a1", operatorId: "operator-a", idempotencyKey: "key-a" },
    { id: "b1", operatorId: "operator-b", idempotencyKey: "key-b" },
    { id: "legacy", idempotencyKey: "legacy-key" },
  ];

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
});
