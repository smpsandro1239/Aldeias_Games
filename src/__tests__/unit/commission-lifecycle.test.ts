// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { releaseApostaCommission, releaseParticipationCommission } from '@/lib/commission-lifecycle';

const mocks = vi.hoisted(() => ({
  participationFindUnique: vi.fn(),
  gridFindUnique: vi.fn(),
  apostaFindUnique: vi.fn(),
  commissionFindFirst: vi.fn(),
  commissionUpdateMany: vi.fn(),
  auditCreate: vi.fn(),
  notificationCreate: vi.fn(),
}));

function transaction() {
  return {
    participacao: { findUnique: mocks.participationFindUnique },
    grelhaEuromilhoes: { findUnique: mocks.gridFindUnique },
    aposta: { findUnique: mocks.apostaFindUnique },
    transacao: { findFirst: mocks.commissionFindFirst, updateMany: mocks.commissionUpdateMany },
    auditLog: { create: mocks.auditCreate },
    notificacao: { create: mocks.notificationCreate },
  } as unknown as Prisma.TransactionClient;
}

const commission = { id: 'commission-1', valorCents: 250, estado: 'pendente', dadosAdicionais: { origem: 'pos' } };
const finalRifa = {
  id: 'part-1', vendedorId: 'seller-1', estadoPagamento: 'concluido', revelado: false,
  dataRevelacao: null, resultadoRaspe: null, grelhaId: null,
  jogo: { id: 'game-1', nome: 'Rifa', tipo: 'rifa', isFinalizado: true,
    sorteio: { fase: 'revelado', revealedAt: new Date('2026-12-15T12:00:00Z') },
    evento: { aldeiaId: 'aldeia-1' } },
};

describe('libertação de comissões após resultado', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.commissionFindFirst.mockResolvedValue(commission);
    mocks.commissionUpdateMany.mockResolvedValue({ count: 1 });
    mocks.auditCreate.mockResolvedValue({});
    mocks.notificationCreate.mockResolvedValue({});
  });

  it('liberta uma comissão POS de rifa só com jogo finalizado e sorteio revelado', async () => {
    mocks.participationFindUnique.mockResolvedValue(finalRifa);
    const result = await releaseParticipationCommission(transaction(), 'part-1', 'admin-1');
    expect(result).toMatchObject({ released: true, valorCents: 250 });
    expect(mocks.commissionUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'commission-1', estado: 'pendente', valorCents: 250 },
      data: expect.objectContaining({ estado: 'disponivel' }),
    }));
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(1);
  });

  it('não liberta raspadinha antes da revelação pelo jogador', async () => {
    mocks.participationFindUnique.mockResolvedValue({
      ...finalRifa,
      jogo: { ...finalRifa.jogo, tipo: 'raspadinha', isFinalizado: false, sorteio: null },
    });
    const result = await releaseParticipationCommission(transaction(), 'part-1', 'player-1');
    expect(result).toEqual({ released: false, reason: 'RESULTADO_NAO_FINAL' });
    expect(mocks.commissionFindFirst).not.toHaveBeenCalled();
    expect(mocks.commissionUpdateMany).not.toHaveBeenCalled();
  });

  it('liberta Euromilhões apenas com grelha sorteada e fonte oficial API', async () => {
    mocks.participationFindUnique.mockResolvedValue({ ...finalRifa, jogo: { ...finalRifa.jogo, tipo: 'euromilhoes' }, grelhaId: 'grid-1' });
    mocks.gridFindUnique.mockResolvedValue({ estado: 'sorteada', fonteResultado: 'api', dataResultadoOficial: new Date() });
    const result = await releaseParticipationCommission(transaction(), 'part-1', 'admin-1');
    expect(result).toMatchObject({ released: true });
  });

  it('não liberta Euromilhões com resultado manual ou grelha não sorteada', async () => {
    mocks.participationFindUnique.mockResolvedValue({ ...finalRifa, jogo: { ...finalRifa.jogo, tipo: 'euromilhoes' }, grelhaId: 'grid-1' });
    mocks.gridFindUnique.mockResolvedValue({ estado: 'sorteada', fonteResultado: 'manual', dataResultadoOficial: new Date() });
    const result = await releaseParticipationCommission(transaction(), 'part-1', 'admin-1');
    expect(result).toEqual({ released: false, reason: 'RESULTADO_NAO_FINAL' });
  });

  it('liberta comissão de aposta física após o sorteio', async () => {
    mocks.apostaFindUnique.mockResolvedValue({
      id: 'bet-1', vendedorId: 'seller-1', pago: true,
      jogo: { id: 'game-1', nome: 'Poio', tipo: 'poio_da_vaca', isFinalizado: true,
        sorteio: { fase: 'revelado', revealedAt: new Date() }, evento: { aldeiaId: 'aldeia-1' } },
    });
    const result = await releaseApostaCommission(transaction(), 'bet-1', 'admin-1');
    expect(result).toMatchObject({ released: true, valorCents: 250 });
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(1);
  });
});
