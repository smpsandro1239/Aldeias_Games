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
  const replacements: Map<string, number> = new Map();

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
      const field = fields.find((f) =>
        f.model === currentModel &&
        new RegExp(`^\\s+${f.columnName}\\s+Float\\??`).test(line)
      );
      if (field) {
        const newLine = line.replace(
          new RegExp(`^(\\s+)${field.columnName}(\\s+)Float(\\?)?`),
          `$1${field.newColumnName}$2Int$3`
        );
        updatedLines.push(newLine);
        const key = `${field.model}.${field.columnName}`;
        replacements.set(key, (replacements.get(key) || 0) + 1);
        continue;
      }
    }
    updatedLines.push(line);
  }

  const missing = fields.filter((f) => !replacements.has(`${f.model}.${f.columnName}`));
  if (replacements.size !== 22 || missing.length > 0) {
    throw new Error(
      `Esperado 22 campos substituídos, obtido ${replacements.size}.\n` +
      `Campos NÃO substituídos:\n${missing.map((f) => `  - ${f.model}.${f.columnName}`).join("\n")}`
    );
  }
  for (const [key, count] of replacements) {
    if (count !== 1) throw new Error(`${key} substituído ${count}x (esperado 1)`);
  }

  writeFileSync(schemaPath, updatedLines.join("\n"), "utf-8");

  // Verificação obrigatória: ficheiro foi realmente escrito
  const verify = readFileSync(schemaPath, "utf-8");
  const missingAfterWrite: string[] = [];
  for (const f of fields) {
    if (!verify.includes(f.newColumnName)) {
      missingAfterWrite.push(`${f.model}.${f.newColumnName}`);
    }
    if (verify.match(new RegExp(`\\\\b${f.columnName}\\\\s+Float`))) {
      missingAfterWrite.push(`${f.model}.${f.columnName} ainda Float`);
    }
  }
  if (missingAfterWrite.length > 0) {
    throw new Error(
      `ESCRITA FALHOU. Campos não persistidos:\\n` +
      missingAfterWrite.map((m) => `  - ${m}`).join("\\n") +
      `\\n schemaPath=${schemaPath}` +
      `\\n cwd=${process.cwd()}` +
      `\\n fileSize=${verify.length} bytes`
    );
  }
  console.log("[1bc-4] Escrita verificada: 22 substituições persistidas");
}

function main(): void {
  const metadata = JSON.parse(readFileSync(metadataPath, "utf-8")) as SchemaMetadata;
  if (!Array.isArray(metadata.fields) || metadata.fields.length !== 22) {
    throw new Error("1bc-4 exige exactamente 22 campos no metadata.");
  }
  refactorSchema(schemaPath, metadata.fields);
}

main();
