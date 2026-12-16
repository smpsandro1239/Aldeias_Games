import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

function walkDir(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) files.push(...walkDir(full));
    else if (full.endsWith('.ts') || full.endsWith('.tsx')) files.push(full);
  }
  return files;
}

const directPattern = /toCents\(\s*[\w.]+Cents\s*\)/g;
const centsAssignment = /(?:\b(?:const|let|var)\s+(\w+)\s*=\s*(?!fromCents\s*\()[\w.]+Cents\b(?!\s*\/\s*100)|(?:^|[;{}])\s*(\w+)\s*=\s*(?!fromCents\s*\()[\w.]+Cents\b(?!\s*\/\s*100))/gm;

function findDoubleConversions(content: string): string[] {
  const offenders = [...content.matchAll(directPattern)].map((match) => match[0]);
  const variables = new Set<string>();
  let assignment: RegExpExecArray | null;
  centsAssignment.lastIndex = 0;
  while ((assignment = centsAssignment.exec(content)) !== null) {
    variables.add(assignment[1] ?? assignment[2]);
  }
  for (const variable of variables) {
    const usage = new RegExp(`toCents\\(\\s*${variable}\\s*\\)`, 'g');
    for (const match of content.matchAll(usage)) {
      offenders.push(`toCents(${variable}) [variável originada em *Cents]`);
    }
  }
  return offenders;
}

describe('No double conversion of *Cents fields', () => {
  test('toCents() must not be applied directly or indirectly to *Cents fields', () => {
    const srcFiles = walkDir(join(process.cwd(), 'src'));
    const offenders: string[] = [];

    for (const file of srcFiles) {
      if (file.includes('money.ts') || file.includes('.test.')) continue;
      const content = readFileSync(file, 'utf-8');
      for (const match of findDoubleConversions(content)) {
        const line = content.slice(0, content.indexOf(match)).split('\n').length;
        offenders.push(`  ${file.replace(process.cwd(), '')}:${line} → ${match}`);
      }
    }

    if (offenders.length > 0) {
      throw new Error(
        `Dupla conversão detectada em ${offenders.length} sítio(s):\n${offenders.join('\n')}\n\n` +
        'toCents() só deve ser aplicado a valores em euros, não a campos *Cents.',
      );
    }
    expect(offenders).toHaveLength(0);
  });
});

describe('No-double-conversion detector patterns', () => {
  test('detecta toCents(x.valorCents)', () => expect(findDoubleConversions('toCents(x.valorCents)')).toHaveLength(1));
  test('detecta toCents(grelha.premioValorCents)', () => expect(findDoubleConversions('toCents(grelha.premioValorCents)')).toHaveLength(1));
  test('não sinaliza toCents(valor)', () => expect(findDoubleConversions('toCents(valor)')).toHaveLength(0));
  test('detecta toCents(user.saldoCents)', () => expect(findDoubleConversions('toCents(user.saldoCents)')).toHaveLength(1));
  test('detecta variável intermédia declarada a partir de *Cents', () => expect(findDoubleConversions('const premio = grelha.premioValorCents; toCents(premio)')).toHaveLength(1));
  test('detecta variável intermédia reassigned a partir de *Cents', () => expect(findDoubleConversions('let premio = 0; premio = grelha.premioValorCents; toCents(premio)')).toHaveLength(1));
  test('não confunde fromCents() com atribuição directa de cêntimos', () => expect(findDoubleConversions('const euros = fromCents(user.saldoCents); toCents(euros)')).toHaveLength(0));
  test('não confunde divisão de cêntimos por 100 com variável em cêntimos', () => expect(findDoubleConversions('let euros = topupCents / 100; toCents(euros)')).toHaveLength(0));
});
