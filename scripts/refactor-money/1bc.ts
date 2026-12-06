import { PrismaClient } from "@prisma/client";
import {
  createMoneyScanReport,
  inspectMoneyValue,
  type MoneyScanField,
} from "./scanner-core";

const FIELDS: MoneyScanField[] = [
  { model: "user", field: "saldo", nullable: false },
  { model: "user", field: "comissaoTotal", nullable: false },
  { model: "transacao", field: "valor", nullable: false },
  { model: "vendedorCashbox", field: "saldo", nullable: false },
  { model: "vendedorCashboxTransaction", field: "valor", nullable: false },
  { model: "vault", field: "saldo", nullable: false },
  { model: "vaultTransaction", field: "valor", nullable: false },
  { model: "participacao", field: "valorPago", nullable: false },
  { model: "jogo", field: "preco", nullable: false },
  { model: "pedidoDepositoCofre", field: "valor", nullable: false },
  { model: "comissao", field: "bonusMeta", nullable: true },
  { model: "jogo", field: "custoQuadrado", nullable: true },
  { model: "jogo", field: "valorPremioVaca", nullable: true },
  { model: "jogo", field: "custoPremioDinheiro", nullable: true },
  { model: "jogo", field: "valorCompraVaca", nullable: true },
  { model: "premio", field: "valorDinheiroAlternative", nullable: true },
  { model: "venda", field: "valor", nullable: false },
  { model: "venda", field: "comissao", nullable: false },
  { model: "pedidoCarregamento", field: "valor", nullable: false },
  { model: "entregaSaldo", field: "valor", nullable: false },
  { model: "grelhaEuromilhoes", field: "premioValor", nullable: true },
  { model: "plano", field: "precoMensal", nullable: false },
];

const DEFAULT_BATCH_SIZE = 500;
const MAX_BATCH_SIZE = 5000;

interface FindManyDelegate {
  findMany(args: {
    where?: { id: { gt: string } };
    orderBy: { id: "asc" };
    take: number;
    select: Record<string, true>;
  }): Promise<Array<{ id: string; [key: string]: unknown }>>;
}

function parseArguments(args: string[]): number {
  if (!args.includes("--dry-run")) {
    throw new Error("Execução bloqueada: indicar explicitamente --dry-run.");
  }

  let batchSize = DEFAULT_BATCH_SIZE;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--dry-run") continue;
    if (arg === "--batch-size") {
      const raw = args[index + 1];
      if (!raw) throw new Error("--batch-size requer um inteiro.");
      batchSize = Number(raw);
      index += 1;
      continue;
    }
    if (arg.startsWith("--batch-size=")) {
      batchSize = Number(arg.slice("--batch-size=".length));
      continue;
    }
    throw new Error(`Argumento não suportado: ${arg}`);
  }

  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH_SIZE) {
    throw new Error(`--batch-size tem de estar entre 1 e ${MAX_BATCH_SIZE}.`);
  }
  return batchSize;
}

function assertLocalDatabaseOnly(): void {
  if (process.env.VERCEL || process.env.VERCEL_ENV === "production") {
    throw new Error("O scanner 1bc não pode ser executado num ambiente Vercel.");
  }

  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) throw new Error("DATABASE_URL não está definida.");

  const url = new URL(rawUrl);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("O scanner 1bc exige PostgreSQL; SQLite não valida o destino PostgreSQL.");
  }

  const host = url.hostname.toLowerCase();
  const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "postgres"]);
  if (!localHosts.has(host)) {
    throw new Error(
      "Por segurança, o scanner só aceita PostgreSQL local/efémero. Não executar contra Neon ou produção.",
    );
  }
}

async function scan(): Promise<void> {
  const batchSize = parseArguments(process.argv.slice(2));
  assertLocalDatabaseOnly();

  const prisma = new PrismaClient();
  const reports = FIELDS.map((field) => createMoneyScanReport(field));

  try {
    await prisma.$transaction(
      async (transaction) => {
        // A própria transacção PostgreSQL é read-only e tem snapshot consistente.
        await transaction.$executeRaw`SET TRANSACTION READ ONLY`;

        const client = transaction as unknown as Record<string, unknown>;
        for (const report of reports) {
          const delegate = client[report.model] as FindManyDelegate | undefined;
          if (!delegate || typeof delegate.findMany !== "function") {
            throw new Error(`Delegate Prisma não encontrado: ${report.model}`);
          }

          let cursor: string | undefined;
          while (true) {
            const query: Parameters<FindManyDelegate["findMany"]>[0] = {
              orderBy: { id: "asc" },
              take: batchSize,
              select: { id: true, [report.field]: true },
              ...(cursor ? { where: { id: { gt: cursor } } } : {}),
            };
            const rows = await delegate.findMany(query);
            if (rows.length === 0) break;

            for (const row of rows) {
              if (typeof row.id !== "string") {
                throw new Error(`Identificador não textual em ${report.model}.`);
              }
              inspectMoneyValue(report, row.id, row[report.field]);
            }

            cursor = rows[rows.length - 1].id;
            if (rows.length < batchSize) break;
          }
        }
      },
      {
        isolationLevel: "RepeatableRead",
        maxWait: 10000,
        timeout: 600000,
      },
    );

    const totals = reports.reduce(
      (sum, report) => ({
        fields: sum.fields + 1,
        rows: sum.rows + report.totalRows,
        convertible: sum.convertible + report.convertible,
        nullValues: sum.nullValues + report.nullValues,
        invalidValues: sum.invalidValues + report.invalidValues,
        int32Overflow: sum.int32Overflow + report.int32Overflow,
      }),
      { fields: 0, rows: 0, convertible: 0, nullValues: 0, invalidValues: 0, int32Overflow: 0 },
    );

    const output = {
      phase: "1bc",
      mode: "DRY_RUN_READ_ONLY",
      database: "PostgreSQL local/efémero",
      batchSize,
      totals,
      fields: reports,
      writesPerformed: 0,
      note: "Não foram alterados dados. Os IDs apresentados são amostras limitadas para remediação; nenhum valor financeiro é incluído.",
    };

    console.log(JSON.stringify(output, null, 2));
    if (totals.invalidValues > 0) {
      process.exitCode = 2;
    }
  } finally {
    await prisma.$disconnect();
  }
}

scan().catch((error: unknown) => {
  console.error("Falha no scanner financeiro 1bc:", error);
  process.exitCode = 1;
});
