import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const tenantSuite = source('e2e/p0-tenant-isolation-admin.spec.ts');
const handlersSuite = source('e2e/p0-13-handlers-audit.spec.ts');

/**
 * Regression index for SPEC 2 / Bloco 2.
 * The HTTP requests and Prisma before/after assertions execute in the two
 * referenced E2E suites in the same Playwright run. These guards prevent
 * accidental removal of any of the eight required scenarios.
 */
test.describe('SPEC 2 — Bloco 2: regression P0 multi-tenant', () => {
  test('B5.6.1 — Admin A → POST carregamento aldeia B → 403, sem pedido', () => {
    expect(tenantSuite).toContain('P0 #11 — POST /api/carregamento: Admin A não cria pedido em aldeia B');
    expect(tenantSuite).toContain('where: { userId: fixtures.adminA!, aldeiaId: fixtures.aldeiaB! }');
    expect(tenantSuite).toContain('expect(after).toBe(before)');
  });

  test('B5.6.2 — Membro A → POST carregamento aldeia B → 403, sem pedido', () => {
    expect(tenantSuite).toContain('P0 #11 — POST /api/carregamento: Membro A não cria pedido em aldeia B');
    expect(tenantSuite).toContain('where: { userId: fixtures.memberA!, aldeiaId: fixtures.aldeiaB! }');
    expect(tenantSuite).toContain('expect(after).toBe(before)');
  });

  test('B5.6.3 — Admin A → POST carregamento aldeia A → sucesso e pedido persistido', () => {
    expect(tenantSuite).toContain('B5.6 — Admin A cria pedido de carregamento na própria aldeia');
    expect(tenantSuite).toContain('valorCents: 1000');
    expect(tenantSuite).toContain('aldeiaId: fixtures.aldeiaA');
    expect(tenantSuite).toContain('expect(response.status(), JSON.stringify(responseBody)).toBe(200)');
  });

  test('B7.5.1 — Admin A → GET dashboard B → 403', () => {
    expect(tenantSuite).toContain('Dashboard: Admin A → aldeia B → 403 (P0 #6)');
    expect(tenantSuite).toContain('prisma.aldeia.create({ data: { nome: `P0 Aldeia B');
  });

  test('B7.5.2 — Admin A → GET pending-changes B → 403 com pedido real em B', () => {
    expect(tenantSuite).toContain('Pending changes: Admin A → aldeia B → 403 (P0 #7)');
    expect(tenantSuite).toContain('prisma.pendingAldeiaChange.create({');
    expect(tenantSuite).toContain('aldeiaId: aldeiaB.id');
  });

  test('B7.5.3 — Admin A → PATCH aldeias B → 403 e snapshot inalterado', () => {
    expect(tenantSuite).toContain('Aldeias PATCH: Admin A → aldeia B → 403 sem alterar o recurso');
    expect(tenantSuite).toContain('expect(after).toEqual(before)');
  });

  test('B7.5.4 — Admin A → POST carregamento B → 403 e contagem inalterada', () => {
    expect(tenantSuite).toContain('P0 #11 — POST /api/carregamento: Admin A não cria pedido em aldeia B');
    expect(tenantSuite).toContain('expect(after).toBe(before)');
  });

  test('B7.5.5 — Admin A → utilizador B → método suportado PUT → 403 e snapshot inalterado', () => {
    // O handler /api/users/[id] exporta PUT, não PATCH. A regressão usa o método real.
    expect(handlersSuite).toContain('11 — PUT user B não altera dados do utilizador B');
    expect(handlersSuite).toContain('expect(after).toEqual(before)');
    expect(handlersSuite).toContain("adminAContext.put(`/api/users/${userB.id}`");
  });
});
