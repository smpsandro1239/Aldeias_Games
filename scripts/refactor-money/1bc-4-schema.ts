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

function main(): void {
  const metadata = JSON.parse(readFileSync(metadataPath, "utf8")) as SchemaMetadata;
  if (!Array.isArray(metadata.fields) || metadata.fields.length !== 22) {
    throw new Error("1bc-4 exige exactamente 22 campos no metadata.");
  }

  const lines = readFileSync(schemaPath, "utf8").split(/(?<=\n)/);
  const modelRanges = new Map<string, { start: number; end: number }>();
  for (let i = 0; i < lines.length; i++) {
    const header = lines[i].match(/^\s*model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/);
    if (!header) continue;
    const modelName = header[1];
    let depth = 0;
    let end = -1;
    for (let j = i; j < lines.length; j++) {
      depth += (lines[j].match(/\{/g) ?? []).length;
      depth -= (lines[j].match(/\}/g) ?? []).length;
      if (depth === 0) { end = j; break; }
    }
    if (end < 0) throw new Error("Bloco model sem fecho: " + modelName);
    if (modelRanges.has(modelName)) throw new Error("Model duplicado: " + modelName);
    modelRanges.set(modelName, { start: i + 1, end });
  }

  const edits: Array<{ index: number; value: string; label: string }> = [];
  const seen = new Set<string>();
  for (const field of metadata.fields) {
    const key = field.model + "." + field.columnName;
    if (seen.has(key)) throw new Error("Metadata duplicada: " + key);
    seen.add(key);
    const range = modelRanges.get(field.model);
    if (!range) throw new Error("Model não encontrado: " + field.model);
    const matches: number[] = [];
    for (let i = range.start; i < range.end; i++) {
      const match = lines[i].match(/^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s+)(Float\??)(\s*)(.*)$/);
      if (match && match[2] === field.columnName && match[4] === field.currentType) matches.push(i);
    }
    if (matches.length !== 1) {
      throw new Error(key + ": esperada uma linha " + field.currentType +
        ", encontradas " + matches.length + ".");
    }
    const index = matches[0];
    const match = lines[index].match(/^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s+)(Float\??)(\s*)(.*)$/)!;
    edits.push({
      index,
      value: match[1] + field.newColumnName + match[3] + field.targetType + match[5] + match[6],
      label: key
    });
  }

  const uniqueIndexes = new Set(edits.map((edit) => edit.index));
  if (edits.length !== 22 || uniqueIndexes.size !== 22) {
    throw new Error("Validação de substituições falhou: " + edits.length + "/22, linhas únicas " + uniqueIndexes.size + ".");
  }

  const output = [...lines];
  for (const edit of edits) output[edit.index] = edit.value;
  for (const field of metadata.fields) {
    const range = modelRanges.get(field.model)!;
    const block = output.slice(range.start, range.end).join("");
    const expected = new RegExp("^\\s*" + field.newColumnName + "\\s+" +
      field.targetType.replace("?", "\\?") + "(?=\\s|$)", "m");
    if (!expected.test(block)) {
      throw new Error("Verificação pós-substituição falhou: " + field.model + "." + field.newColumnName);
    }
  }

  writeFileSync(schemaPath, output.join(""), "utf8");
  console.log("[1bc-4] Prisma schema actualizado: 22/22 campos Float → Int (cêntimos).");
  console.log("[1bc-4] 15 Int obrigatórios; 7 Int? nullable.");
}

main();
