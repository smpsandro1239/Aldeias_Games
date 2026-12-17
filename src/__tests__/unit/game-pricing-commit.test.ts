// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { getPrecoEfetivo, syncPoioPrecoFields } from '@/lib/game-pricing';
import {
  shouldPreCommitOnCreate,
  buildPreSaleCommit,
} from '@/lib/sorteio-commit';
import { isValidSha256Hash } from '@/lib/lottery-utils';
import {
  isTipoSorteioCommitReveal,
  EUROMILHOES_TOTAL_NUMEROS,
  RIFA_MAX_NUMEROS_POR_PARTICIPACAO,
} from '@/lib/game-constants';

describe('game-pricing', () => {
  it('poio usa custoQuadrado com prioridade', () => {
    expect(
      getPrecoEfetivo({ tipo: 'poio_da_vaca', preco: 5, custoQuadrado: 3 }),
    ).toBe(3);
  });

  it('poio cai para preco se custoQuadrado ausente', () => {
    expect(
      getPrecoEfetivo({ tipo: 'poio_da_vaca', preco: 4, custoQuadrado: null }),
    ).toBe(4);
  });

  it('rifa usa preco', () => {
    expect(getPrecoEfetivo({ tipo: 'rifa', preco: 2 })).toBe(2);
  });

  it('syncPoio alinha ambos os campos', () => {
    expect(syncPoioPrecoFields({ custoQuadradoCents: 700, precoCents: 200 })).toEqual({
      precoCents: 700,
      custoQuadradoCents: 700,
    });
    expect(syncPoioPrecoFields({ precoCents: 500 })).toEqual({
      precoCents: 500,
      custoQuadradoCents: 500,
    });
  });
});

describe('sorteio pre-commit', () => {
  it('activa pre-commit só para tipos app relevantes', () => {
    expect(shouldPreCommitOnCreate('rifa', 'app')).toBe(true);
    expect(shouldPreCommitOnCreate('poio_da_vaca', undefined)).toBe(true);
    expect(shouldPreCommitOnCreate('raspadinha', 'app')).toBe(false);
    expect(shouldPreCommitOnCreate('rifa', 'externo')).toBe(false);
  });

  it('gera hash sha256 estável por jogoId/timestamp', () => {
    const a = buildPreSaleCommit('jogo-1');
    const b = buildPreSaleCommit('jogo-1');
    expect(isValidSha256Hash(a.hashSorteio)).toBe(true);
    expect(a.hashSorteio).not.toBe(b.hashSorteio); // seeds diferentes
    expect(a.serverSeed).toHaveLength(128);
    expect(a.commitSalt).toHaveLength(64);
  });
});

describe('game-constants', () => {
  it('exporta limites coerentes', () => {
    expect(EUROMILHOES_TOTAL_NUMEROS).toBe(50);
    expect(RIFA_MAX_NUMEROS_POR_PARTICIPACAO).toBe(20);
    expect(isTipoSorteioCommitReveal('tombola')).toBe(true);
    expect(isTipoSorteioCommitReveal('euromilhoes')).toBe(false);
  });
});
