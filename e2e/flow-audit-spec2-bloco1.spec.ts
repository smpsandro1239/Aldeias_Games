import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

/**
 * Bloco 1 é um índice de regressões: os fluxos funcionais são executados
 * pelas suites E2E/PostgreSQL originais no mesmo CI. Estas asserções impedem
 * que a cobertura existente seja removida ou renomeada sem actualizar a SPEC.
 */
test.describe('SPEC 2 — Bloco 1: regressions já cobertas', () => {
  test('B5.1 — GET administrativo mantém teste de contrato e listagem', () => {
    expect(source('src/__tests__/integration/postgres/carregamento-atomicity.test.ts'))
      .toContain('GET /api/admin/pedidos-carregamento');
  });

  test('B5.2 — confirmação administrativa mantém teste concorrente', () => {
    expect(source('src/__tests__/integration/postgres/carregamento-atomicity.test.ts'))
      .toContain('duas confirmações concorrentes produzem uma única confirmação e um único crédito');
  });

  test('B6.1 — Poio commit mantém regressão E2E', () => {
    expect(source('e2e/flow-audit-a3-a8-poio.spec.ts'))
      .toContain('A8.1 — PATCH commit fecha o jogo');
  });

  test('B6.2 — Poio reveal mantém regressão E2E', () => {
    expect(source('e2e/flow-audit-a3-a8-poio.spec.ts'))
      .toContain('A8.2 — POST reveal finaliza o sorteio');
  });

  test('B6.3 — Rifa commit mantém regressão E2E', () => {
    expect(source('e2e/flow-audit-a4-rifa.spec.ts'))
      .toContain('A4.4 — PATCH commit fecha a Rifa');
  });

  test('B6.4 — Rifa reveal mantém regressão E2E', () => {
    expect(source('e2e/flow-audit-a4-rifa.spec.ts'))
      .toContain('A4.5 — POST reveal finaliza o sorteio');
  });

  test('B7.2 — entrega física mantém regressão E2E', () => {
    expect(source('e2e/flow-audit-a4-rifa.spec.ts'))
      .toContain('A4.b.1 — PUT regista entrega física com sucesso');
  });

  test('B7.4 — crédito Euromilhões mantém teste de vencedor e saldo', () => {
    expect(source('src/__tests__/integration/real-db/euromilhoes-correcao.test.ts'))
      .toContain('sorteio da grelha: vencedor corresponde ao número da participação unitária');
  });

  test('B5.2 — confirmação administrativa mantém teste de rejeição e não crédito inválido', () => {
    expect(source('src/__tests__/integration/postgres/carregamento-atomicity.test.ts'))
      .toContain('POST /api/admin/pedidos-carregamento/[id]/confirmar — rejeita pedido legado com valor não positivo');
  });
});
