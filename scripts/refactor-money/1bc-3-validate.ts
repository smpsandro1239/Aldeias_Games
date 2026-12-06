import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
const ROOT = process.cwd();
const metadata = JSON.parse(
  readFileSync(resolve(ROOT, "scripts/refactor-money/schema-metadata.json"), "utf8")
) as SchemaMetadata;
const migration = readFileSync(
  resolve(ROOT, "prisma/migrations/00000003_migrate_float_to_cents/migration.sql"),
  "utf8"
);

const values: Record<string, number | null> = {
  "users.saldo": 100.5,
  "users.comissaoTotal": 0,
  "transacoes.valor": 25.99,
  "vendedor_cashbox.saldo": 50,
  "vendedor_cashbox_transactions.valor": 10.5,
  "vaults.saldo": 1000,
  "vault_transactions.valor": 200,
  "participacoes.valorPago": 2.5,
  "jogos.preco": 5,
  "pedidos_deposito_cofre.valor": 100,
  "comissoes.bonusMeta": null,
  "jogos.custoQuadrado": null,
  "jogos.valorPremioVaca": null,
  "jogos.custoPremioDinheiro": null,
  "jogos.valorCompraVaca": null,
  "premios.valorDinheiroAlternative": null,
  "vendas.valor": 15,
  "vendas.comissao": 1.5,
  "PedidoCarregamento.valor": 50,
  "EntregaSaldo.valor": 20,
  "grelhas_euromilhoes.premioValor": null,
  "planos.precoMensal": 9.99
};

const quote = (value: string) => '"' + value.replace(/"/g, '""') + '"';

async function validate(): Promise<void> {
  if (metadata.fields.length !== 22) {
    throw new Error(`Metadata count: expected 22, got ${metadata.fields.length}`);
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('CREATE SCHEMA "money_migration_validation"');
    await tx.$executeRawUnsafe('SET LOCAL search_path TO "money_migration_validation"');

    const grouped = new Map<string, FieldMetadata[]>();
    for (const field of metadata.fields) {
      const fields = grouped.get(field.tableName) ?? [];
      fields.push(field);
      grouped.set(field.tableName, fields);
    }

    for (const [tableName, fields] of grouped) {
      const columns = fields.map((field) =>
        `${quote(field.columnName)} DOUBLE PRECISION ${field.currentType === "Float" ? "NOT NULL" : "NULL"}`
      );
      await tx.$executeRawUnsafe(`CREATE TABLE ${quote(tableName)} (${columns.join(", ")})`);

      const columnNames = fields.map((field) => quote(field.columnName)).join(", ");
      const rowValues = fields.map((field) => {
        const value = values[`${field.tableName}.${field.columnName}`];
        if (value === undefined) {
          throw new Error(`Missing fixture for ${field.tableName}.${field.columnName}`);
        }
        return value === null ? "NULL" : String(value);
      });

      if (tableName === "users") {
        await tx.$executeRawUnsafe(
          `INSERT INTO ${quote(tableName)} (${columnNames}) VALUES (100.50, 0), (0, 0)`
        );
      } else {
        await tx.$executeRawUnsafe(
          `INSERT INTO ${quote(tableName)} (${columnNames}) VALUES (${rowValues.join(", ")})`
        );
      }
    }

    const executableSql = migration.replace(/^\\s*--.*$/gm, "");
    const statements = executableSql.split(";").map((statement) => statement.trim()).filter(Boolean);
    for (const statement of statements) {
      await tx.$executeRawUnsafe(statement);
    }

    for (const field of metadata.fields) {
      const rows = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT ${quote(field.newColumnName)} AS value FROM ${quote(field.tableName)} ORDER BY 1 DESC NULLS LAST`
      );
      if (!rows.length) {
        throw new Error(`${field.model}.${field.newColumnName}: expected test row, got none`);
      }

      const fixture = values[`${field.tableName}.${field.columnName}`];
      const expected = field.tableName === "users" && field.columnName === "saldo"
        ? [10050, 0]
        : fixture === null
          ? [null]
          : [Math.round((fixture as number) * 100)];
      const actual = rows.map((row) => row.value);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(
          `${field.model}.${field.newColumnName}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
        );
      }
    }

    const nullable = await tx.$queryRawUnsafe<Array<{ column_name: string; is_nullable: string }>>(
      `SELECT column_name, is_nullable FROM information_schema.columns
       WHERE table_schema = 'money_migration_validation'
       AND table_name IN ('comissoes','jogos','premios','grelhas_euromilhoes')
       AND column_name IN ('bonusMetaCents','custoQuadradoCents','valorPremioVacaCents',
         'custoPremioDinheiroCents','valorCompraVacaCents','valorDinheiroAlternativeCents','premioValorCents')
       ORDER BY column_name`
    );
    if (nullable.length !== 7) {
      throw new Error(`Nullable constraint count: expected 7 columns, got ${nullable.length}`);
    }
    for (const column of nullable) {
      if (column.is_nullable !== "YES") {
        throw new Error(`${column.column_name}: expected is_nullable=YES, got ${column.is_nullable}`);
      }
    }

    const required = await tx.$queryRawUnsafe<Array<{ table_name: string; column_name: string; is_nullable: string }>>(
      `SELECT table_name, column_name, is_nullable FROM information_schema.columns
       WHERE table_schema = 'money_migration_validation'
       AND is_nullable = 'NO'
       AND column_name IN ('saldoCents','valorCents','precoCents','valorPagoCents',
         'comissaoTotalCents','precoMensalCents','comissaoCents')
       ORDER BY table_name, column_name`
    );
    const expectedRequired = metadata.fields.filter((field) => field.targetType === "Int");
    if (required.length !== 15) {
      throw new Error(`Non-nullable constraint count: expected 15, got ${required.length}`);
    }
    for (const field of expectedRequired) {
      const found = required.some((column) =>
        column.table_name === field.tableName && column.column_name === field.newColumnName
      );
      if (!found) {
        throw new Error(`${field.tableName}.${field.newColumnName}: expected NOT NULL, got nullable/missing`);
      }
    }

    await tx.$executeRawUnsafe('DROP SCHEMA "money_migration_validation" CASCADE');
  }, { timeout: 120000 });

  console.log("[1bc-3] Validation passed: 22 fields, 7 nullable preserved, 15 non-nullable preserved");
}

validate()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[1bc-3] Validation failed: ${message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
