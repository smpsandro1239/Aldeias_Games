import { describe, expect, test } from 'vitest';
import { cents, euros } from '../reconcile-game-totals';

describe('reconcile-game-totals: conversões monetárias', () => {
  test('cents converte euros em cêntimos', () => {
    expect(cents(10)).toBe(1000);
    expect(cents(4.5)).toBe(450);
    expect(cents(0)).toBe(0);
    expect(cents(0.01)).toBe(1);
  });

  test('euros converte cêntimos em euros — regressão P0', () => {
    expect(euros(1000)).toBe(10);
    expect(euros(450)).toBe(4.5);
    expect(euros(0)).toBe(0);
    expect(euros(1)).toBe(0.01);
  });

  test('round-trip euros(cents(x)) preserva o valor original', () => {
    expect(euros(cents(10))).toBe(10);
    expect(euros(cents(4.5))).toBe(4.5);
    expect(euros(cents(0))).toBe(0);
  });

  test('euros é o inverso de cents em valores representativos', () => {
    for (const value of [0, 1, 4.5, 10, 30, 100]) {
      expect(euros(cents(value))).toBeCloseTo(value, 2);
    }
  });
});
