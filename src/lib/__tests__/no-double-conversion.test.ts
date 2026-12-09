import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

function walkDir(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      files.push(...walkDir(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      files.push(full);
    }
  }
  return files;
}

describe('No double conversion of *Cents fields', () => {
  test('toCents() must not be applied to *Cents fields', () => {
    const srcFiles = walkDir(join(process.cwd(), 'src'));
    const offenders: { file: string; line: number; content: string }[] = [];

    // Detecta chamadas directas como toCents(valorCents) e
    // toCents(params.valorCents), sem sinalizar conversões de euros.
    const pattern = /toCents\(\s*\w+(?:\.\w+)*Cents\s*\)/g;

    for (const file of srcFiles) {
      if (file.includes('money.ts')) continue;
      if (file.includes('no-double-conversion.test.ts')) continue;
      if (file.includes('.test.')) continue;

      const content = readFileSync(file, 'utf-8');
      const lines = content.split('\n');
      const centsVariables = new Set<string>();
      let assignment: RegExpExecArray | null;
      while ((assignment = centsAssignment.exec(content)) !== null) {
        centsVariables.add(assignment[1] ?? assignment[2]);
      }
      for (const variable of centsVariables) {
        const viaVariable = new RegExp(`toCents\\\\(\\\\s*${variable}\\\\s*\\\\)`, 'g');
        let usage: RegExpExecArray | null;
        while ((usage = viaVariable.exec(content)) !== null) {
          const line = content.slice(0, usage.index).split('\\n').length;
          offenders.push({ file: file.replace(process.cwd(), ''), line, content: usage[0] + ` // ${variable} originates from *Cents` });
        }
      }

      lines.forEach((line, idx) => {
        const matches = line.match(pattern);
        if (matches) {
          offenders.push({
            file: file.replace(process.cwd(), ''),
            line: idx + 1,
            content: line.trim(),
          });
        }
      });
    }

    if (offenders.length > 0) {
      const report = offenders
        .map((o) => `  ${o.file}:${o.line} → ${o.content}`)
        .join('\n');
      throw new Error(
        `Dupla conversão detectada em ${offenders.length} sítio(s):\n${report}\n\n` +
        'toCents() só deve ser aplicado a valores em euros, não a campos *Cents.',
      );
    }

    expect(offenders).toHaveLength(0);
  });
});


describe('No-double-conversion detector patterns', () => {
  const directPattern = /toCents\\(\\s*[\\w.]+Cents\\s*\\)/g;
  const assignmentPattern = /(?:\\b(?:const|let|var)\\s+(\\w+)\\s*=\\s*[\\w.]+Cents\\b|(?:^|[;{}])\\s*(\\w+)\\s*=\\s*[\\w.]+Cents\\b)/gm;

  function detects(source: string): boolean {
    if (directPattern.test(source)) return true;
    directPattern.lastIndex = 0;
    const variables = new Set<string>();
    let match: RegExpExecArray | null;
    while ((match = assignmentPattern.exec(source)) !== null) variables.add(match[1] ?? match[2]);
    assignmentPattern.lastIndex = 0;
    return [...variables].some((name) => new RegExp(`toCents\\\\(\\\\s*${name}\\\\s*\\\\)`).test(source));
  }

  test('detecta toCents(x.valorCents)', () => expect(detects('toCents(x.valorCents)')).toBe(true));
  test('detecta toCents(grelha.premioValorCents)', () => expect(detects('toCents(grelha.premioValorCents)')).toBe(true));
  test('não sinaliza toCents(valor)', () => expect(detects('toCents(valor)')).toBe(false));
  test('detecta toCents(user.saldoCents)', () => expect(detects('toCents(user.saldoCents)')).toBe(true));
  test('detecta variável intermédia declarada a partir de *Cents', () => expect(detects('const premio = grelha.premioValorCents; toCents(premio)')).toBe(true));
  test('detecta variável intermédia reassigned a partir de *Cents', () => expect(detects('let premio = 0; premio = grelha.premioValorCents; toCents(premio)')).toBe(true));
});
