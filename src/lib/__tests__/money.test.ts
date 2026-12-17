import { describe, expect, it } from "vitest";
import {
  addCents,
  formatEUR,
  fromCents,
  hasExactCents,
  mulCents,
  subCents,
  toCents,
} from "../money";

describe("money utilities", () => {
  it("converts integer euros to cents", () => expect(toCents(10)).toBe(1000));
  it("converts decimal euros to cents", () => expect(toCents(2.5)).toBe(250));
  it("rounds floating-point noise to nearest cent", () => {
    expect(toCents(0.1 + 0.2)).toBe(30);
  });
  it("converts decimal strings", () => expect(toCents("19.99")).toBe(1999));
  it("supports zero", () => expect(toCents(0)).toBe(0));
  it("supports negative adjustments", () => expect(toCents(-1.25)).toBe(-125));
  it("rejects NaN", () => expect(() => toCents(Number.NaN)).toThrow(TypeError));
  it("rejects Infinity", () => expect(() => toCents(Number.POSITIVE_INFINITY)).toThrow(TypeError));
  it("rejects undefined", () => expect(() => toCents(undefined as unknown as number)).toThrow(TypeError));
  it("rejects empty input", () => expect(() => toCents("")).toThrow(TypeError));
  it("rejects whitespace-only input", () => expect(() => toCents("   ")).toThrow(TypeError));
  it("converts cents back to euros", () => expect(fromCents(1234)).toBe(12.34));
  it("formats EUR using pt-PT locale", () => {
    expect(formatEUR(1234)).toContain("12,34");
    expect(formatEUR(1234)).toContain("€");
  });
  it("adds cents without converting through euros", () => expect(addCents(100, 250, 50)).toBe(400));
  it("subtracts cents", () => expect(subCents(1000, 250)).toBe(750));
  it("multiplies cents by a factor", () => expect(mulCents(199, 1.23)).toBe(245));
  it("rejects fractional cents in arithmetic", () => expect(() => addCents(10.5)).toThrow(RangeError));

  it("accepts amounts with at most two decimals", () => {
    expect(hasExactCents(10)).toBe(true);
    expect(hasExactCents(10.5)).toBe(true);
    expect(hasExactCents(10.55)).toBe(true);
    expect(hasExactCents("19.99")).toBe(true);
  });
  it("accepts exact cents despite harmless binary floating-point noise", () => {
    expect(hasExactCents(0.1 + 0.2)).toBe(true);
  });
  it("rejects fractions of a cent beyond floating-point representation noise", () => {
    expect(hasExactCents(10.555)).toBe(false);
    expect(hasExactCents(1.00000000001)).toBe(false);
    expect(hasExactCents("1.00000000001")).toBe(false);
  });
  it("rejects non-finite, empty, and whitespace-only input", () => {
    expect(hasExactCents(Number.NaN)).toBe(false);
    expect(hasExactCents(Number.POSITIVE_INFINITY)).toBe(false);
    expect(hasExactCents("")).toBe(false);
    expect(hasExactCents("   ")).toBe(false);
  });
});
