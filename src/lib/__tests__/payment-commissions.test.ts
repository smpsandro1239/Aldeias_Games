import { describe, expect, it } from "vitest";
import {
  calculateCommission,
  hasCommission,
  PAYMENT_COMMISSIONS,
} from "../payment-commissions";

describe("calculateCommission", () => {
  it("returns 0 for methods without commission", () => {
    expect(calculateCommission(100, "dinheiro")).toBe(0);
    expect(calculateCommission(50, "saldo")).toBe(0);
    expect(calculateCommission(20, "transferencia")).toBe(0);
  });

  it("computes MB WAY commission with percent + fixed in cents", () => {
    // 10€ * 1.5% = 0.15 + 0.25 = 0.40
    expect(calculateCommission(10, "mbway")).toBe(0.4);
    // 100€ * 1.5% = 1.50 + 0.25 = 1.75
    expect(calculateCommission(100, "mbway")).toBe(1.75);
  });

  it("computes Stripe commission with percent + fixed in cents", () => {
    // 10€ * 2.9% = 0.29 + 0.30 = 0.59
    expect(calculateCommission(10, "stripe")).toBe(0.59);
    // 19.99€ * 2.9% ≈ 0.57971 → 58 cents + 30 = 88 cents = 0.88
    expect(calculateCommission(19.99, "stripe")).toBe(0.88);
  });

  it("handles zero amount", () => {
    expect(calculateCommission(0, "mbway")).toBe(0.25);
    expect(calculateCommission(0, "stripe")).toBe(0.3);
  });

  it("rejects negative amounts", () => {
    expect(() => calculateCommission(-1, "mbway")).toThrow(/negative/i);
  });

  it("rejects non-finite amounts", () => {
    expect(() => calculateCommission(Number.NaN, "mbway")).toThrow(TypeError);
    expect(() => calculateCommission(Number.POSITIVE_INFINITY, "stripe")).toThrow(TypeError);
  });
});

describe("hasCommission", () => {
  it("is true when percent or fixed is positive", () => {
    expect(hasCommission("mbway")).toBe(true);
    expect(hasCommission("stripe")).toBe(true);
    expect(hasCommission("dinheiro")).toBe(false);
    expect(hasCommission("saldo")).toBe(false);
  });
});

describe("PAYMENT_COMMISSIONS consistency", () => {
  it("has entries for all methods", () => {
    expect(Object.keys(PAYMENT_COMMISSIONS).sort()).toEqual(
      ["dinheiro", "mbway", "saldo", "stripe", "transferencia", "vendedor"].sort(),
    );
  });
});
