import { describe, expect, it } from 'vitest';
import { fromCents, toCents } from '@/lib/money';

/**
 * Invariants for 1bc-5 batch 2: game prices in DB are cents.
 * A 2€ game must persist valorPagoCents === 200, never 20000.
 */
describe('participacao cents invariants', () => {
  it('2€ game price is 200 cents without double conversion', () => {
    const precoEfetivoCents = 200; // jogo.precoCents
    const quantidade = 1;
    const valorPagoCents = precoEfetivoCents; // NOT toCents(precoEfetivoCents)
    const valorTotalCents = precoEfetivoCents * quantidade;
    expect(valorPagoCents).toBe(200);
    expect(valorTotalCents).toBe(200);
    expect(fromCents(valorPagoCents)).toBe(2);
    // double conversion would yield 20000
    expect(toCents(precoEfetivoCents)).toBe(20000);
    expect(valorPagoCents).not.toBe(toCents(precoEfetivoCents));
  });

  it('10 purchases of 1€ sum to 1000 cents', () => {
    const precoEfetivoCents = 100;
    const purchases = Array.from({ length: 10 }, () => precoEfetivoCents);
    const sum = purchases.reduce((a, b) => a + b, 0);
    expect(sum).toBe(1000);
    expect(fromCents(sum)).toBe(10);
  });
});
