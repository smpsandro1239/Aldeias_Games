import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

interface FieldMetadata {
  model: string;
  columnName: string;
  newColumnName: string;
  currentType: "Float" | "Float?";
  targetType: "Int" | "Int?";
}
interface SchemaMetadata { fields: FieldMetadata[]; }

const schemaPath = resolve(process.cwd(), "prisma/schema.prisma");
const metadataPath = resolve(process.cwd(), "scripts/refactor-money/schema-metadata.json");

function refactorSchema(schemaPath: string, fields: FieldMetadata[]): void {
  const lines = readFileSync(schemaPath, "utf-8").split("\n");
  let currentModel: string | null = null;
  const updatedLines: string[] = [];
  const found = new Map<string, "legacy" | "migrated">();

  for (const line of lines) {
    const modelMatch = line.match(/^model\s+(\w+)\s*\{/);
    if (modelMatch) {
      currentModel = modelMatch[1];
      updatedLines.push(line);
      continue;
    }
    if (/^\}\s*$/.test(line) && currentModel) {
      currentModel = null;
      updatedLines.push(line);
      continue;
    }

    if (currentModel) {
      const field = fields.find((f) => f.model === currentModel);
      if (field) {
        const oldPattern = new RegExp(`^(\\s+)${field.columnName}(\\s+)Float(\\?)?(\\s*(?:@|//|$).*)$`);
        const newPattern = new RegExp(`^(\\s+)${field.newColumnName}(\\s+)${field.targetType.replace("?", "\\?")}(\\s*(?:@|//|$).*)$`);
        const oldMatch = line.match(oldPattern);
        const newMatch = line.match(newPattern);
        if (oldMatch) {
          const key = `${field.model}.${field.columnName}`;
          if (found.has(key)) throw new Error(`${key} duplicado no schema.`);
          found.set(key, "legacy");
          updatedLines.push(line.replace(oldPattern, `$1${field.newColumnName}$2${field.targetType}$4`));
          continue;
        }
        if (newMatch) {
          const key = `${field.model}.${field.columnName}`;
          if (found.has(key)) throw new Error(`${key} duplicado no schema.`);
          found.set(key, "migrated");
        }
      }
    }
    updatedLines.push(line);
  }

  const missing = fields.filter((f) => !found.has(`${f.model}.${f.columnName}`));
  if (found.size !== fields.length || missing.length > 0) {
    throw new Error(
      `Esperado encontrar ${fields.length} campos (legados ou já migrados), encontrados ${found.size}.\\n` +
      `Campos ausentes ou com tipo/nome inesperado:\\n${missing.map((f) => `  - ${f.model}.${f.columnName} → ${f.newColumnName} ${f.targetType}`).join("\\n")}`
    );
  }

  const migratedCount = [...found.values()].filter((state) => state === "migrated").length;
  const legacyCount = [...found.values()].filter((state) => state === "legacy").length;
  if (legacyCount > 0) {
    writeFileSync(schemaPath, updatedLines.join("\n"), "utf-8");
  }

  const verify = readFileSync(schemaPath, "utf-8");
  const invalid: string[] = [];
  for (const f of fields) {
    const modelBlock = verify.match(new RegExp(`model\\s+${f.model}\\s*\\{([\\s\\S]*?)^\\}`, "m"))?.[1] ?? "";
    const expected = new RegExp(`^\\s+${f.newColumnName}\\s+${f.targetType.replace("?", "\\?")}\\b`, "m");
    if (!expected.test(modelBlock)) invalid.push(`${f.model}.${f.newColumnName} não está com tipo ${f.targetType}`);
    if (new RegExp(`^\\s+${f.columnName}\\s+Float\\??\\b`, "m").test(modelBlock)) {
      invalid.push(`${f.model}.${f.columnName} continua Float`);
    }
  }
  if (invalid.length) throw new Error(`Validação final do schema falhou:\\n${invalid.join("\\n")}`);

  console.log(`[1bc-4] Schema validado: ${fields.length} campos em cents (${legacyCount} convertidos nesta execução, ${migratedCount} já convertidos).`);
}

function main(): void {
  const metadata = JSON.parse(readFileSync(metadataPath, "utf-8")) as SchemaMetadata;
  if (!Array.isArray(metadata.fields) || metadata.fields.length !== 22) {
    throw new Error("1bc-4 exige exactamente 22 campos no metadata.");
  }
  refactorSchema(schemaPath, metadata.fields);
}

main();
