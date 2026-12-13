export interface FeeCalculationInput {
  valorPagoCents: number;
  feePercentagem: number;
  feeMinimoCents: number;
}

/**
 * Calculates the platform fee in integer cents.
 * The minimum is applied only to positive sponsorship amounts; zero remains zero.
 */
export function calculateFeeCents({
  valorPagoCents,
  feePercentagem,
  feeMinimoCents,
}: FeeCalculationInput): number {
  if (!Number.isSafeInteger(valorPagoCents)) {
    throw new TypeError("valorPagoCents tem de ser um inteiro seguro.");
  }
  if (valorPagoCents < 0) {
    throw new RangeError("valorPagoCents não pode ser negativo.");
  }
  if (!Number.isFinite(feePercentagem) || feePercentagem < 0 || feePercentagem > 100) {
    throw new RangeError("feePercentagem tem de estar entre 0 e 100.");
  }
  if (!Number.isSafeInteger(feeMinimoCents) || feeMinimoCents < 0) {
    throw new RangeError("feeMinimoCents tem de ser um inteiro não negativo.");
  }
  if (valorPagoCents === 0 || feePercentagem === 0 && feeMinimoCents === 0) {
    return 0;
  }
  const percentualCents = Math.round((valorPagoCents * feePercentagem) / 100);
  return Math.min(valorPagoCents, Math.max(percentualCents, feeMinimoCents));
}
