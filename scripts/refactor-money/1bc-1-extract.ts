import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { MONEY_SCAN_FIELDS } from "./money-fields";

const ROOT = process.cwd();
const SCHEMA_PATH = resolve(ROOT, "prisma/schema.prisma");
const OUTPUT_PATH = resolve(ROOT, "scripts/refactor-money/schema-metadata.json");

const NEW_NAMES: Record<string, string> = {
  "user.saldo": "saldoCents", "user.comissaoTotal": "comissaoTotalCents",
  "transacao.valor": "valorCents", "vendedorCashbox.saldo": "saldoCents",
  "vendedorCashboxTransaction.valor": "valorCents", "vault.saldo": "saldoCents",
  "vaultTransaction.valor": "valorCents", "participacao.valorPago": "valorPagoCents",
  "jogo.preco": "precoCents", "pedidoDepositoCofre.valor": "valorCents",
  "comissao.bonusMeta": "bonusMetaCents", "jogo.custoQuadrado": "custoQuadradoCents",
  "jogo.valorPremioVaca": "valorPremioVacaCents",
  "jogo.custoPremioDinheiro": "custoPremioDinheiroCents",
  "jogo.valorCompraVaca": "valorCompraVacaCents",
  "premio.valorDinheiroAlternative": "valorDinheiroAlternativeCents",
  "venda.valor": "valorCents", "venda.comissao": "comissaoCents",
  "pedidoCarregamento.valor": "valorCents", "entregaSaldo.valor": "valorCents",
  "grelhaEuromilhoes.premioValor": "premioValorCents", "plano.precoMensal": "precoMensalCents",
};

interface ModelBlock { name: string; body: string; }
interface ExtractedField {
  model: string; tableName: string; columnName: string; newColumnName: string;
  modelHasMap: boolean; columnHasMap: boolean; currentType: string; targetType: "Int" | "Int?";
}

function extractModels(schema: string): ModelBlock[] {
  const models: ModelBlock[] = [];
  const start = /^model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/gm;
  let match: RegExpExecArray | null;
  while ((match = start.exec(schema)) !== null) {
    const bodyStart = start.lastIndex;
    let depth = 1;
    let cursor = bodyStart;
    while (cursor < schema.length && depth > 0) {
      if (schema[cursor] === "{") depth += 1;
      if (schema[cursor] === "}") depth -= 1;
      cursor += 1;
    }
    if (depth !== 0) throw new Error("Bloco model " + match[1] + " não terminado.");
    models.push({ name: match[1], body: schema.slice(bodyStart, cursor - 1) });
    start.lastIndex = cursor;
  }
  return models;
}

function extractField(model: ModelBlock, fieldName: string) {
  const lines = model.body.split(/\r?\n/);
  const matches = lines.filter((line) => {
    const trimmed = line.trim();
    return trimmed.length > 0 && !trimmed.startsWith("//") &&
      new RegExp("^" + fieldName + "\\s+").test(trimmed);
  });
  if (matches.length !== 1) {
    throw new Error("Esperada exactamente uma declaração de " + model.name + "." + fieldName + "; encontradas: " + matches.length + ".");
  }
  const line = matches[0].trim();
  const declaration = line.match(new RegExp("^" + fieldName + "\\s+([A-Za-z][A-Za-z0-9_]*)(\\?)?(?:\\s|$)"));
  if (!declaration) throw new Error("Não foi possível interpretar " + model.name + "." + fieldName + ": " + line);
  const mapMatch = line.match(/@map\("([^"]+)"\)/);
  return { type: declaration[1] + (declaration[2] ?? ""), columnName: mapMatch?.[1] ?? fieldName, columnHasMap: Boolean(mapMatch) };
}

function main(): void {
  const schema = readFileSync(SCHEMA_PATH, "utf8");
  const models = extractModels(schema);
  const errors: string[] = [];
  const fields: ExtractedField[] = [];
  for (const target of MONEY_SCAN_FIELDS) {
    const model = models.find((item) => item.name.toLowerCase() === target.model.toLowerCase());
    if (!model) { errors.push("Model não encontrado: " + target.model); continue; }
    let extracted: ReturnType<typeof extractField>;
    try { extracted = extractField(model, target.field); }
    catch (error) { errors.push(error instanceof Error ? error.message : String(error)); continue; }
    if (extracted.type !== "Float" && extracted.type !== "Float?") {
      errors.push(model.name + "." + target.field + ": tipo esperado Float/Float?, encontrado " + extracted.type);
      continue;
    }
    const tableMap = model.body.match(/^\s*@@map\("([^"]+)"\)/m);
    const key = target.model + "." + target.field;
    const newColumnName = NEW_NAMES[key];
    if (!newColumnName) { errors.push("Novo nome não definido para " + key); continue; }
    fields.push({ model: model.name, tableName: tableMap?.[1] ?? model.name, columnName: extracted.columnName,
      newColumnName, modelHasMap: Boolean(tableMap), columnHasMap: extracted.columnHasMap,
      currentType: extracted.type, targetType: extracted.type === "Float?" ? "Int?" : "Int" });
  }
  const identities = fields.map((field) => field.model + "." + field.columnName);
  const duplicates = identities.filter((value, index) => identities.indexOf(value) !== index);
  if (fields.length !== 22) errors.push("Número de campos extraídos: " + fields.length + "; esperado: 22.");
  if (duplicates.length) errors.push("Campos duplicados: " + Array.from(new Set(duplicates)).join(", "));
  if (fields.some((field) => !field.tableName.trim())) errors.push("Existe tableName vazio.");
  if (fields.some((field) => !field.currentType.startsWith("Float"))) errors.push("Existe campo cujo tipo actual não é Float.");
  if (errors.length) {
    console.error("[1bc-1] Extração abortada; ficheiro JSON não foi escrito.");
    errors.forEach((error) => console.error(" - " + error));
    process.exitCode = 1; return;
  }
  const output = { generatedAt: new Date().toISOString(), fields };
  writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2) + "\n", "utf8");
  console.log("[1bc-1] Metadados extraídos: " + fields.length + " campos.");
  console.log(JSON.stringify(output, null, 2));
}

main();