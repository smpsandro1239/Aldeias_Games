// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { matchesPoioWinningCoordinate } from '@/lib/poio-utils';

describe('PostgreSQL integration contract — Poio reveal coordinate formats', () => {
  const winning = { letra: 'A', numero: 1 };

  it('reconhece o formato canónico persistido pela compra dentro de coordenadas', () => {
    expect(matchesPoioWinningCoordinate({ coordenadas: [{ letra: 'A', numero: 1 }] }, winning)).toBe(true);
  });

  it('mantém compatibilidade com coordenadas legacy {x, y}', () => {
    expect(matchesPoioWinningCoordinate({ coordenadas: [{ x: 1, y: 1 }] }, winning)).toBe(true);
  });

  it('mantém compatibilidade com coordenada canónica no root', () => {
    expect(matchesPoioWinningCoordinate({ letra: 'A', numero: 1 }, winning)).toBe(true);
  });
});
