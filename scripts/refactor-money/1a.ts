import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const files: Record<string, string> = {
  "src/lib/money.ts": `/**
 * Operações monetárias internas em cêntimos inteiros.
 * A conversão para euros só deve ocorrer nas fronteiras de entrada/saída.
 */

function assertFiniteAmount(value: number): void {
  if (!Number.isFinite(value)) {
    throw new TypeError("O valor monetário tem de ser um número finito.");
  }
}

function assertSafeCents(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError("O valor em cêntimos tem de ser um inteiro seguro.");
  }
}

/** Converte euros para cêntimos, arredondando à unidade monetária mínima. */
export function toCents(value: number | string): number {
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    throw new TypeError("O valor monetário é obrigatório.");
  }

  const amount = typeof value === "string" ? Number(value.trim()) : value;
  assertFiniteAmount(amount);

  const cents = Math.round(
    (amount + Math.sign(amount) * Number.EPSILON * Math.max(1, Math.abs(amount))) * 100,
  );
  assertSafeCents(cents);
  return cents;
}

/** Converte cêntimos inteiros para euros. */
export function fromCents(cents: number): number {
  assertSafeCents(cents);
  return cents / 100;
}

/** Formata cêntimos como moeda EUR segundo a convenção pt-PT. */
export function formatEUR(cents: number): string {
  assertSafeCents(cents);
  return new Intl.NumberFormat("pt-PT", {
    style: "currency",
    currency: "EUR",
  }).format(fromCents(cents));
}

/** Soma montantes já expressos em cêntimos. */
export function addCents(...values: number[]): number {
  const total = values.reduce((sum, value) => {
    assertSafeCents(value);
    return sum + value;
  }, 0);
  assertSafeCents(total);
  return total;
}

/** Subtrai montantes já expressos em cêntimos. */
export function subCents(minuend: number, subtrahend: number): number {
  assertSafeCents(minuend);
  assertSafeCents(subtrahend);
  const result = minuend - subtrahend;
  assertSafeCents(result);
  return result;
}

/** Multiplica cêntimos por um factor e arredonda ao cêntimo mais próximo. */
export function mulCents(cents: number, multiplier: number): number {
  assertSafeCents(cents);
  assertFiniteAmount(multiplier);
  const result = Math.round(cents * multiplier);
  assertSafeCents(result);
  return result;
}

/**
 * True se o valor em euros tiver no máximo duas casas decimais (cêntimos exactos).
 * Rejeita NaN/Infinity. Strings numéricas são aceites após trim.
 */
export function hasExactCents(value: number | string): boolean {
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    return false;
  }
  const amount = typeof value === "string" ? Number(value.trim()) : value;
  if (!Number.isFinite(amount)) return false;
  const cents = amount * 100;
  const nearestCent = Math.round(cents);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(cents)) * 4;
  return Math.abs(cents - nearestCent) <= tolerance;
}
`,
  "src/lib/__tests__/money.test.ts": `import { describe, expect, it } from "vitest";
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
  it("avoids binary floating-point drift for 0.1 + 0.2", () => {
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

  it("accepts exact cent values", () => {
    expect(hasExactCents(10)).toBe(true);
    expect(hasExactCents(10.5)).toBe(true);
    expect(hasExactCents(10.55)).toBe(true);
    expect(hasExactCents("19.99")).toBe(true);
    expect(hasExactCents(0.1 + 0.2)).toBe(true);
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
`,
};

async function main(): Promise<void> {
for (const [path, content] of Object.entries(files)) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
}

console.log("Sub-fase 1a: gerados apenas money.ts e money.test.ts.");

}

main().catch((error: unknown) => {
  console.error("Falha na geração da sub-fase 1a:", error);
  process.exitCode = 1;
});
