// Os movimentos de reconciliação são sempre valores em cêntimos inteiros.
import { describe, expect, it } from 'vitest';
import {
  calcularSaldoEsperadoCashbox,
  calcularTotalDepositosVault,
} from '@/lib/cofre-reconciliation';

describe('reconciliação financeira do cofre', () => {
  it('inclui pagamentos de prémios na saída de dinheiro da caixa do vendedor', () => {
    const movimentos = [
      { tipo: 'RECEBIDO_DO_JOGADOR', valorCents: 100 },
      { tipo: 'PAGO_AO_JOGADOR', valorCents: 10 },
      { tipo: 'DEPOSITADO_NO_COFRE', valorCents: 40 },
    ];

    expect(calcularSaldoEsperadoCashbox(movimentos)).toBe(5000);
  });

  it('interpreta pagamentos de prémios com o sinal negativo persistido pela rota', () => {
    const movimentos = [
      { tipo: 'RECEBIDO_DO_JOGADOR', valorCents: 100 },
      { tipo: 'PAGO_AO_JOGADOR', valorCents: -10 },
      { tipo: 'DEPOSITADO_NO_COFRE', valorCents: 40 },
    ];

    expect(calcularSaldoEsperadoCashbox(movimentos)).toBe(50);
  });

  it('considera levantamentos da caixa como saída e ignora tipos desconhecidos', () => {
    const movimentos = [
      { tipo: 'RECEBIDO_DO_JOGADOR', valorCents: 100 },
      { tipo: 'LEVANTAMENTO_COFRE', valorCents: 15 },
      { tipo: 'AJUSTE_LEGADO', valorCents: 5 },
    ];

    expect(calcularSaldoEsperadoCashbox(movimentos)).toBe(8500);
  });

  it('normaliza sinais mistos de movimentos legados sem alterar a equação', () => {
    const movimentos = [
      { tipo: 'RECEBIDO_DO_JOGADOR', valorCents: -100 },
      { tipo: 'DEPOSITADO_NO_COFRE', valorCents: -20 },
      { tipo: 'PAGO_AO_JOGADOR', valorCents: 10 },
      { tipo: 'LEVANTAMENTO_COFRE', valorCents: -5 },
    ];

    expect(calcularSaldoEsperadoCashbox(movimentos)).toBe(6500);
  });

  it('não soma levantamentos do cofre no total de depósitos', () => {
    const movimentos = [
      { tipo: 'deposito', valorCents: 100 },
      { tipo: 'deposito', valorCents: -5 },
      { tipo: 'levantamento', valorCents: 30 },
      { tipo: 'transferencia', valorCents: 20 },
    ];

    expect(calcularTotalDepositosVault(movimentos)).toBe(10500);
  });
});
