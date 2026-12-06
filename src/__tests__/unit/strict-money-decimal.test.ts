import { describe, expect, it } from "vitest";
import {
  BIGINT_CENTS_MAX,
  BIGINT_CENTS_MIN,
  parseEurosToCentsStrict,
  StrictMoneyConversionError,
} from "../../../scripts/refactor-money/strict-decimal";

describe("parseEurosToCentsStrict", () => {
  it.each([
    ["0", 0n],
    ["12", 1200n],
    ["12.3", 1230n],
    ["12.34", 1234n],
    ["-12.34", -1234n],
    ["0.01", 1n],
    [0.1, 10n],
    [1.2, 120n],
  ])("converts %s to exact cents", (value, expected) => {
    expect(parseEurosToCentsStrict(value)).toBe(expected);
  });

  it("preserves NULL only for explicitly nullable fields", () => {
    expect(parseEurosToCentsStrict(null, { nullable: true })).toBeNull();
    expect(() => parseEurosToCentsStrict(null)).toThrowError(
      expect.objectContaining({ code: "NULL_NOT_ALLOWED" }),
    );
  });

  it.each(["", "   "])("rejects empty input %j", (value) => {
    expect(() => parseEurosToCentsStrict(value)).toThrowError(
      expect.objectContaining({ code: "EMPTY" }),
    );
  });

  it.each(["1.005", "1.230", "0.001", "-0.009"])(
    "rejects scale above two decimal places: %s",
    (value) => {
      expect(() => parseEurosToCentsStrict(value)).toThrowError(
        expect.objectContaining({ code: "SCALE_EXCEEDED" }),
      );
    },
  );

  it.each(["1e2", "1E-2", "+1.00", "1,25", " 1.00", "1.00 "])(
    "rejects ambiguous decimal representation: %s",
    (value) => {
      expect(() => parseEurosToCentsStrict(value)).toThrowError(
        expect.objectContaining({ code: "INVALID_DECIMAL" }),
      );
    },
  );

  it("rejects binary floating-point residue instead of guessing intended cents", () => {
    expect(() => parseEurosToCentsStrict(0.1 + 0.2)).toThrowError(
      expect.objectContaining({ code: "SCALE_EXCEEDED" }),
    );
  });

  it("rejects non-finite and non-numeric inputs", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => parseEurosToCentsStrict(value)).toThrowError(
        expect.objectContaining({ code: "NON_FINITE" }),
      );
    }
    for (const value of [true, {}, undefined]) {
      expect(() => parseEurosToCentsStrict(value)).toThrowError(
        expect.objectContaining({ code: "INVALID_TYPE" }),
      );
    }
  });

  it("accepts both signed BIGINT cent boundaries exactly", () => {
    expect(parseEurosToCentsStrict("92233720368547758.07")).toBe(BIGINT_CENTS_MAX);
    expect(parseEurosToCentsStrict("-92233720368547758.08")).toBe(BIGINT_CENTS_MIN);
  });

  it("rejects values outside signed BIGINT cents range", () => {
    expect(() => parseEurosToCentsStrict("92233720368547758.08")).toThrowError(
      expect.objectContaining({ code: "BIGINT_OVERFLOW" }),
    );
    expect(() => parseEurosToCentsStrict("-92233720368547758.09")).toThrowError(
      expect.objectContaining({ code: "BIGINT_OVERFLOW" }),
    );
  });
});
