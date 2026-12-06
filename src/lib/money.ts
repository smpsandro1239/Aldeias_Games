/**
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
