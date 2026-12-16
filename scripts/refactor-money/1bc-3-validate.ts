import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

interface FieldMetadata {
  model: string;
  tableName: string;
  columnName: string;
  newColumnName: string;
  currentType: "Float" | "Float?";
  targetType: "Int" | "Int?";
}
interface SchemaMetadata { fields: FieldMetadata[]; }

const prisma = new PrismaClient();
const schemaName = "money_migration_validation";
const quote = (value: string) => '"' + value.replace(/"/g, '""') + '"';
const qualified = (table: string) => `${quote(schemaName)}.${quote(table)}`;
const values: Record<string, number | null> = {
  "users.saldo": 100.5, "users.comissaoTotal": 0,
  "transacoes.valor": 25.99, "vendedor_cashbox.saldo": 50,
  "vendedor_cashbox_transactions.valor": 10.5, "vaults.saldo": 1000,
  "vault_transactions.valor": 200, "participacoes.valorPago": 2.5,
  "jogos.preco": 5, "pedidos_deposito_cofre.valor": 100,
  "comissoes.bonusMeta": null, "jogos.custoQuadrado": null,
  "jogos.valorPremioVaca": null, "jogos.custoPremioDinheiro": null,
  "jogos.valorCompraVaca": null, "premios.valorDinheiroAlternative": null,
  "vendas.valor": 15, "vendas.comissao": 1.5,
  "PedidoCarregamento.valor": 50, "EntregaSaldo.valor": 20,
  "grelhas_euromilhoes.premioValor": null, "planos.precoMensal": 9.99
};

async function validate(): Promise<void> {
  const metadata = JSON.parse(readFileSync(
    resolve(process.cwd(), "scripts/refactor-money/schema-metadata.json"), "utf8"
  )) as SchemaMetadata;
  const migrationPath = resolve(process.cwd(),
    "prisma/migrations/00000003_migrate_float_to_cents/migration.sql");
  if (metadata.fields.length !== 22) throw new Error(`Metadata count: expected 22, got ${metadata.fields.length}`);
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

  let schemaCreated = false;
  try {
    await prisma.$executeRawUnsafe(`CREATE SCHEMA ${quote(schemaName)}`);
    schemaCreated = true;

    const grouped = new Map<string, FieldMetadata[]>();
    for (const field of metadata.fields) {
      const group = grouped.get(field.tableName) ?? [];
      group.push(field);
      grouped.set(field.tableName, group);
    }

    for (const [tableName, fields] of grouped) {
      const definitions = fields.map((field) =>
        `${quote(field.columnName)} DOUBLE PRECISION ${field.currentType === "Float" ? "NOT NULL" : "NULL"}`
      );
      await prisma.$executeRawUnsafe(
        `CREATE TABLE ${qualified(tableName)} (${definitions.join(", ")})`
      );
      const columns = fields.map((field) => quote(field.columnName)).join(", ");
      const fixtureValues = fields.map((field) => {
        const value = values[`${field.tableName}.${field.columnName}`];
        if (value === undefined) throw new Error(`Missing fixture for ${field.tableName}.${field.columnName}`);
        return value === null ? "NULL" : String(value);
      });
      const row = `(${fixtureValues.join(", ")})`;
      if (tableName === "users") {
        await prisma.$executeRawUnsafe(
          `INSERT INTO ${qualified(tableName)} (${columns}) VALUES ${row}, (0, 0)`
        );
      } else {
        await prisma.$executeRawUnsafe(
          `INSERT INTO ${qualified(tableName)} (${columns}) VALUES ${row}`
        );
      }
    }

    const databaseUrl = new URL(process.env.DATABASE_URL);
    databaseUrl.searchParams.delete("schema");
    const psql = spawnSync("psql", [
      databaseUrl.toString(), "-v", "ON_ERROR_STOP=1", "-f", migrationPath
    ], {
      encoding: "utf8",
      env: { ...process.env, PGOPTIONS: `-c search_path=${schemaName}` }
    });
    if (psql.error) throw psql.error;
    if (psql.status !== 0) {
      throw new Error(`psql migration failed (exit ${psql.status}): ${psql.stderr || psql.stdout}`);
    }

    for (const field of metadata.fields) {
      const rows = await prisma.$queryRawUnsafe<Array<{ value: number | null }>>(
        `SELECT ${quote(field.newColumnName)} AS value FROM ${qualified(field.tableName)} ORDER BY 1 DESC NULLS LAST`
      );
      const fixture = values[`${field.tableName}.${field.columnName}`];
      const expected = field.tableName === "users"
        ? (field.columnName === "saldo" ? [10050, 0] : [0, 0])
        : [fixture === null ? null : Math.round((fixture as number) * 100)];
      const actual = rows.map((row) => row.value);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(`${field.model}.${field.newColumnName}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
      }
      console.log(`[1bc-3] PASS ${field.model}.${field.newColumnName}: ${JSON.stringify(actual)}`);
    }

    const nullable = await prisma.$queryRawUnsafe<Array<{ table_name: string; column_name: string; is_nullable: string }>>(
      `SELECT table_name, column_name, is_nullable FROM information_schema.columns
       WHERE table_schema = '${schemaName}' AND is_nullable = 'YES'`
    );
    const nullableExpected = metadata.fields.filter((field) => field.targetType === "Int?");
    if (nullable.length !== 7) throw new Error(`Nullable count: expected 7, got ${nullable.length}`);
    for (const field of nullableExpected) {
      if (!nullable.some((column) => column.table_name === field.tableName &&
          column.column_name === field.newColumnName && column.is_nullable === "YES")) {
        throw new Error(`Nullable constraint lost: ${field.tableName}.${field.newColumnName}`);
      }
    }

    const required = await prisma.$queryRawUnsafe<Array<{ table_name: string; column_name: string; is_nullable: string }>>(
      `SELECT table_name, column_name, is_nullable FROM information_schema.columns
       WHERE table_schema = '${schemaName}' AND is_nullable = 'NO'`
    );
    const requiredExpected = metadata.fields.filter((field) => field.targetType === "Int");
    if (required.length !== 15) throw new Error(`NOT NULL count: expected 15, got ${required.length}`);
    for (const field of requiredExpected) {
      if (!required.some((column) => column.table_name === field.tableName &&
          column.column_name === field.newColumnName && column.is_nullable === "NO")) {
        throw new Error(`NOT NULL constraint lost: ${field.tableName}.${field.newColumnName}`);
      }
    }
    console.log("[1bc-3] PASS: 22 fields, both User fixtures, 7 nullable, 15 NOT NULL");
  } finally {
    if (schemaCreated) {
      await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quote(schemaName)} CASCADE`);
      console.log("[1bc-3] Isolated schema cleaned");
    }
  }
}

validate()
  .catch((error: unknown) => {
    console.error(`[1bc-3] Validation failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  })
  .finally(async () => { await prisma.$disconnect(); });
