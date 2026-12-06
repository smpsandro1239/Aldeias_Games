export type StrictMoneyErrorCode =
  | "NULL_NOT_ALLOWED"
  | "INVALID_TYPE"
  | "NON_FINITE"
  | "EMPTY"
  | "INVALID_DECIMAL"
  | "SCALE_EXCEEDED"
  | "BIGINT_OVERFLOW";

export class StrictMoneyConversionError extends Error {
  constructor(
    public readonly code: StrictMoneyErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StrictMoneyConversionError";
  }
}

export const BIGINT_CENTS_MIN = -9223372036854775808n;
export const BIGINT_CENTS_MAX = 9223372036854775807n;

export interface StrictMoneyOptions {
  nullable?: boolean;
}

/**
 * Converts a persisted EUR value to integer cents without rounding.
 *
 * Accepted input is a finite number or a decimal string with at most two
 * fractional digits. Exponent notation, whitespace, locale separators and
 * excess scale are rejected deliberately: a backfill must report ambiguous
 * source values rather than infer an intended amount.
 *
 * A null source is preserved only when nullable=true.
 */
export function parseEurosToCentsStrict(
  value: unknown,
  options: StrictMoneyOptions = {},
): bigint | null {
  if (value === null) {
    if (options.nullable) return null;
    throw new StrictMoneyConversionError(
      "NULL_NOT_ALLOWED",
      "NULL is not allowed for this monetary field",
    );
  }

  if (typeof value !== "number" && typeof value !== "string") {
    throw new StrictMoneyConversionError(
      "INVALID_TYPE",
      "Monetary value must be a number or decimal string",
    );
  }

  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new StrictMoneyConversionError(
      "NON_FINITE",
      "Monetary value must be finite",
    );
  }

  const decimal = typeof value === "number" ? String(value) : value;

  if (decimal.length === 0 || decimal.trim().length === 0) {
    throw new StrictMoneyConversionError(
      "EMPTY",
      "Empty or whitespace-only monetary value",
    );
  }

  // No trimming, exponent notation, leading plus sign, comma separator,
  // or more than two fractional digits.
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(decimal);
  if (!match) {
    const fractionMatch = decimal.match(/^-?\d+\.(\d+)$/);
    const fraction = fractionMatch ? fractionMatch[1] : undefined;
    if (fraction && fraction.length > 2) {
      throw new StrictMoneyConversionError(
        "SCALE_EXCEEDED",
        "Monetary value has more than two fractional digits",
      );
    }
    throw new StrictMoneyConversionError(
      "INVALID_DECIMAL",
      "Monetary value is not a plain decimal with at most two fractional digits",
    );
  }

  const [, sign, wholePart, fractionPart = ""] = match;
  const whole = BigInt(wholePart);
  const fraction = BigInt(fractionPart.padEnd(2, "0") || "0");
  const unsignedCents = whole * 100n + fraction;
  const cents = sign === "-" ? -unsignedCents : unsignedCents;

  if (cents < BIGINT_CENTS_MIN || cents > BIGINT_CENTS_MAX) {
    throw new StrictMoneyConversionError(
      "BIGINT_OVERFLOW",
      "Converted cents exceed signed BIGINT range",
    );
  }

  return cents;
}
