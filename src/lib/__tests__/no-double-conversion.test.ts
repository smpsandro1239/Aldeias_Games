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
