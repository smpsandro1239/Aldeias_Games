import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const duplicateCentsConversion = /toCents\(\s*(?:[^)]*Cents[^)]*|toCents\s*\()/;

describe('regex guard self-test', () => {
  it('detects all known double-conversion forms without false positives', () => {
    expect('toCents(valorCents)').toMatch(duplicateCentsConversion);
    expect('toCents(valor)').not.toMatch(duplicateCentsConversion);
    expect('toCents(params.valorCents)').toMatch(duplicateCentsConversion);
    expect('toCents(toCents(x))').toMatch(duplicateCentsConversion);
  });
});
describe('cents conversion invariants — production regression guard', () => {
  it('Stripe services pass valorCents directly to Stripe', () => expect(source('src/lib/stripe.ts')).not.toMatch(duplicateCentsConversion));
  it('financial summaries aggregate cents directly', () => expect(source('src/app/api/financeiro/route.ts')).not.toMatch(duplicateCentsConversion));
  it('dashboard endpoints preserve cents', () => {
    expect(source('src/app/api/dashboard/stats/route.ts')).not.toMatch(duplicateCentsConversion);
    expect(source('src/app/api/dashboard/vendedor/route.ts')).not.toMatch(duplicateCentsConversion);
  });
  it('ranking converts cent aggregates to euros exactly once', () => expect(source('src/app/api/ranking/route.ts')).not.toMatch(duplicateCentsConversion));
  it('seller delivery summaries aggregate valorCents directly', () => expect(source('src/app/api/vendedor/entrega-saldo/route.ts')).not.toMatch(duplicateCentsConversion));
  it('vendor commission totals preserve comissaoTotalCents', () => expect(source('src/app/api/admin/vendedores/route.ts')).not.toMatch(duplicateCentsConversion));
  it('vault and analytics aggregates preserve cents', () => {
    expect(source('src/app/api/cofre/reconciliacao/route.ts')).not.toMatch(duplicateCentsConversion);
    expect(source('src/app/api/analytics/dashboard/route.ts')).not.toMatch(duplicateCentsConversion);
  });
});
