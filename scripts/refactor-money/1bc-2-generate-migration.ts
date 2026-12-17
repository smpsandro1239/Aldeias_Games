import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

interface FieldMetadata {
  model: string;
  tableName: string;
  columnName: string;
  newColumnName: string;
  currentType: "Float" | "Float?";
  targetType: "Int" | "Int?";
}
interface SchemaMetadata { generatedAt: string; fields: FieldMetadata[]; }

const ROOT = process.cwd();
const METADATA_PATH = resolve(ROOT, "scripts/refactor-money/schema-metadata.json");
const OUTPUT_PATH = resolve(ROOT, "prisma/migrations/00000003_migrate_float_to_cents/migration.sql");
const EXPECTED_FIELDS = 22;
const EXPECTED_REQUIRED = 15;
const EXPECTED_NULLABLE = 7;

function quoteIdentifier(identifier: string): string {
  if (!identifier || identifier.includes("\0")) {
    throw new Error("Identificador SQL vazio ou inválido.");
  }
  return '"' + identifier.replace(/"/g, '""') + '"';
}

function loadMetadata(): SchemaMetadata {
  if (!existsSync(METADATA_PATH)) {
    throw new Error("schema-metadata.json não encontrado: " + METADATA_PATH);
  }
  const parsed = JSON.parse(readFileSync(METADATA_PATH, "utf8")) as SchemaMetadata;
  if (!parsed || !Array.isArray(parsed.fields)) {
    throw new Error("Formato de schema-metadata.json inválido.");
  }
  if (parsed.fields.length !== EXPECTED_FIELDS) {
    throw new Error("Esperados 22 campos; encontrados " + parsed.fields.length + ".");
  }
  const identities = new Set<string>();
  for (const [index, field] of parsed.fields.entries()) {
    for (const key of ["model", "tableName", "columnName", "newColumnName"] as const) {
      if (typeof field[key] !== "string" || !field[key].trim()) {
        throw new Error("Campo " + index + ": " + key + " vazio ou inválido.");
      }
    }
    const identity = field.tableName + "\0" + field.columnName;
    if (identities.has(identity)) {
      throw new Error("Campo duplicado (tableName + columnName): " + field.tableName + "." + field.columnName);
    }
    identities.add(identity);
    if (field.currentType !== "Float" && field.currentType !== "Float?") {
      throw new Error("Tipo actual inesperado em " + field.model + "." + field.columnName + ".");
    }
    const expectedTarget = field.currentType === "Float?" ? "Int?" : "Int";
    if (field.targetType !== expectedTarget) {
      throw new Error("targetType inconsistente em " + field.model + "." + field.columnName + ".");
    }
    if (field.columnName === field.newColumnName) {
      throw new Error("Rename sem alteração de nome em " + field.model + "." + field.columnName + ".");
    }
  }
  const required = parsed.fields.filter((field) => field.targetType === "Int").length;
  const nullable = parsed.fields.filter((field) => field.targetType === "Int?").length;
  if (required !== EXPECTED_REQUIRED || nullable !== EXPECTED_NULLABLE) {
    throw new Error("Nullability inesperada: " + required + " Int e " + nullable + " Int?.");
  }
  return parsed;
}

function generateMigration(metadata: SchemaMetadata): string {
  const statements: string[] = [
    "-- Generated from scripts/refactor-money/schema-metadata.json.",
    "-- Converts monetary Float values (euros) to integer cents.",
    "-- Nullable source columns remain nullable; required columns remain NOT NULL.",
    ""
  ];
  for (const field of metadata.fields) {
    const table = quoteIdentifier(field.tableName);
    const oldColumn = quoteIdentifier(field.columnName);
    const newColumn = quoteIdentifier(field.newColumnName);
    statements.push(
      "ALTER TABLE " + table + " RENAME COLUMN " + oldColumn + " TO " + newColumn + ";"
    );
    statements.push(
      "ALTER TABLE " + table + " ALTER COLUMN " + newColumn +
      " TYPE INTEGER USING ROUND(" + newColumn + " * 100)::INTEGER;"
    );
    if (field.targetType === "Int") {
      statements.push(
        "ALTER TABLE " + table + " ALTER COLUMN " + newColumn + " SET NOT NULL;"
      );
    }
    statements.push("");
  }
  return statements.join("\n").trimEnd() + "\n";
}

function main(): void {
  const metadata = loadMetadata();
  const sql = generateMigration(metadata);
  mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
  writeFileSync(OUTPUT_PATH, sql, "utf8");
  console.log("[1bc-2] Migration gerada: " + OUTPUT_PATH);
  console.log("[1bc-2] " + metadata.fields.length + " renames, " +
    metadata.fields.length + " conversões INTEGER (" + EXPECTED_REQUIRED +
    " NOT NULL; " + EXPECTED_NULLABLE + " nullable).");
}

main();
