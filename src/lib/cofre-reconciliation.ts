export interface MovimentoCashboxReconciliacao {
  tipo: string;
  valorCents: number;
}

export interface MovimentoVaultReconciliacao {
  tipo: string;
  valorCents: number;
}

export function calcularSaldoEsperadoCashbox(movimentos: MovimentoCashboxReconciliacao[]): number {
  return movimentos.reduce((saldo, movimento) => {
    const valor = Math.abs(movimento.valorCentsCents);
    if (movimento.tipo === 'RECEBIDO_DO_JOGADOR') return saldo + valor;
    if (
      movimento.tipo === 'DEPOSITADO_NO_COFRE' ||
      movimento.tipo === 'PAGO_AO_JOGADOR' ||
      movimento.tipo === 'LEVANTAMENTO_COFRE'
    ) return saldo - valor;
    return saldo;
  }, 0);
}

export function calcularTotalDepositosVault(movimentos: MovimentoVaultReconciliacao[]): number {
  return movimentos
    .filter((movimento) => movimento.tipo === 'deposito')
    .reduce((total, movimento) => total + Math.abs(movimento.valorCentsCents), 0);
}
