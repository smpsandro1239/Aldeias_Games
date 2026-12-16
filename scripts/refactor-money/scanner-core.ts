import {
  parseEurosToCentsStrict,
  StrictMoneyConversionError,
} from "./strict-decimal";

export const INT32_CENTS_MIN = -2147483648n;
export const INT32_CENTS_MAX = 2147483647n;
export const MAX_SAMPLE_IDS_PER_ERROR = 10;

export interface MoneyScanField {
  model: string;
  field: string;
  nullable: boolean;
}

export interface MoneyScanReport extends MoneyScanField {
  totalRows: number;
  nullValues: number;
  convertible: number;
  invalidValues: number;
  int32Overflow: number;
  errorsByCode: Record<string, number>;
  sampleIdsByCode: Record<string, string[]>;
  minCents: string | null;
  maxCents: string | null;
}

export function createMoneyScanReport(config: MoneyScanField): MoneyScanReport {
  return {
    ...config,
    totalRows: 0,
    nullValues: 0,
    convertible: 0,
    invalidValues: 0,
    int32Overflow: 0,
    errorsByCode: {},
    sampleIdsByCode: {},
    minCents: null,
    maxCents: null,
  };
}

function addInvalid(report: MoneyScanReport, id: string, code: string): void {
  report.invalidValues += 1;
  report.errorsByCode[code] = (report.errorsByCode[code] ?? 0) + 1;
  const samples = report.sampleIdsByCode[code] ?? [];
  if (samples.length < MAX_SAMPLE_IDS_PER_ERROR) {
    samples.push(id);
    report.sampleIdsByCode[code] = samples;
  }
}

/**
 * Classifica um valor legado sem o alterar. Nunca arredonda nem escreve na BD.
 * O destino aprovado da fase 1bc é Int, pelo que também valida o limite
 * signed de 32 bits depois da conversão estrita para cêntimos.
 */
export function inspectMoneyValue(
  report: MoneyScanReport,
  id: string,
  value: unknown,
): void {
  report.totalRows += 1;

  if (value === null && report.nullable) {
    report.nullValues += 1;
    return;
  }

  let cents: bigint | null;
  try {
    cents = parseEurosToCentsStrict(value, { nullable: report.nullable });
  } catch (error) {
    const code =
      error instanceof StrictMoneyConversionError
        ? error.code
        : "UNEXPECTED_CONVERSION_ERROR";
    addInvalid(report, id, code);
    return;
  }

  if (cents === null) {
    report.nullValues += 1;
    return;
  }

  if (cents < INT32_CENTS_MIN || cents > INT32_CENTS_MAX) {
    report.int32Overflow += 1;
    addInvalid(report, id, "INT32_OVERFLOW");
    return;
  }

  report.convertible += 1;
  if (report.minCents === null || cents < BigInt(report.minCents)) {
    report.minCents = cents.toString();
  }
  if (report.maxCents === null || cents > BigInt(report.maxCents)) {
    report.maxCents = cents.toString();
  }
}
