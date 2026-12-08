import { describe, expect, it } from 'vitest';
import {
  calcularSaldoEsperadoCashbox,
  calcularTotalDepositosVault,
} from '@/lib/cofre-reconciliation';

describe('reconciliação financeira do cofre', () => {
  it('inclui pagamentos de prémios na saída de dinheiro da caixa do vendedor', () => {
    const movimentos = [
      { tipo: 'RECEBIDO_DO_JOGADOR', valor: 100 },
      { tipo: 'PAGO_AO_JOGADOR', valor: 10 },
      { tipo: 'DEPOSITADO_NO_COFRE', valor: 40 },
    ];

    expect(calcularSaldoEsperadoCashbox(movimentos)).toBe(5000);
  });

  it('interpreta pagamentos de prémios com o sinal negativo persistido pela rota', () => {
    const movimentos = [
      { tipo: 'RECEBIDO_DO_JOGADOR', valor: 100 },
      { tipo: 'PAGO_AO_JOGADOR', valor: -10 },
      { tipo: 'DEPOSITADO_NO_COFRE', valor: 40 },
    ];

    expect(calcularSaldoEsperadoCashbox(movimentos)).toBe(50);
  });

  it('considera levantamentos da caixa como saída e ignora tipos desconhecidos', () => {
    const movimentos = [
      { tipo: 'RECEBIDO_DO_JOGADOR', valor: 100 },
      { tipo: 'LEVANTAMENTO_COFRE', valor: 15 },
      { tipo: 'AJUSTE_LEGADO', valor: 5 },
    ];

    expect(calcularSaldoEsperadoCashbox(movimentos)).toBe(8500);
  });

  it('normaliza sinais mistos de movimentos legados sem alterar a equação', () => {
    const movimentos = [
      { tipo: 'RECEBIDO_DO_JOGADOR', valor: -100 },
      { tipo: 'DEPOSITADO_NO_COFRE', valor: -20 },
      { tipo: 'PAGO_AO_JOGADOR', valor: 10 },
      { tipo: 'LEVANTAMENTO_COFRE', valor: -5 },
    ];

    expect(calcularSaldoEsperadoCashbox(movimentos)).toBe(6500);
  });

  it('não soma levantamentos do cofre no total de depósitos', () => {
    const movimentos = [
      { tipo: 'deposito', valor: 100 },
      { tipo: 'deposito', valor: -5 },
      { tipo: 'levantamento', valor: 30 },
      { tipo: 'transferencia', valor: 20 },
    ];

    expect(calcularTotalDepositosVault(movimentos)).toBe(10500);
  });
});
