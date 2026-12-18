// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), refundFind: vi.fn(), userFind: vi.fn(), updateMany: vi.fn(),
  transitionCreate: vi.fn(), auditCreate: vi.fn(), refundFindUnique: vi.fn(), transaction: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: mocks.auth }));
vi.mock('@/lib/db', () => ({ prisma: {
  estornoExcepcional: { findFirst: mocks.refundFind },
  user: { findUnique: mocks.userFind },
  $transaction: mocks.transaction,
} }));

import { PATCH } from '@/app/api/participacoes/[id]/estorno-excepcional/estado/route';

const base = {
  id: 'refund-1', participacaoId: 'participation-1', aldeiaId: 'village-1',
  estado: 'ABERTA', responsavelResolucaoId: null, medidasCorretivas: null,
};

function req(body: unknown) {
  return new NextRequest('http://localhost/api/participacoes/participation-1/estorno-excepcional/estado', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

describe('PATCH máquina de estados do estorno excepcional', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ id: 'admin-1', role: 'aldeia_admin', aldeiaId: 'village-1' });
    mocks.refundFind.mockResolvedValue({ ...base });
    mocks.userFind.mockResolvedValue({ id: 'resolver-1', aldeiaId: 'village-1', deletedAt: null });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.transitionCreate.mockResolvedValue({ id: 'transition-1' });
    mocks.auditCreate.mockResolvedValue({ id: 'audit-1' });
    mocks.refundFindUnique.mockResolvedValue({ ...base, estado: 'EM_ANALISE' });
    mocks.transaction.mockImplementation(async (callback: (tx: any) => unknown) => callback({
      estornoExcepcional: {
        updateMany: mocks.updateMany,
        findUniqueOrThrow: mocks.refundFindUnique,
      },
      estornoExcepcionalTransicao: { create: mocks.transitionCreate },
      auditLog: { create: mocks.auditCreate },
    }));
  });

  it('permite ABERTA → EM_ANALISE a admin aldeia com CAS, transição e AuditLog', async () => {
    const response = await PATCH(req({ paraEstado: 'EM_ANALISE' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(200);
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'refund-1', estado: 'ABERTA' },
    }));
    expect(mocks.transitionCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ deEstado: 'ABERTA', paraEstado: 'EM_ANALISE', atorId: 'admin-1' }),
    }));
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'EXCEPTIONAL_REFUND_STATE_CHANGED' }),
    }));
  });

  it('rejeita salto ABERTA → ENCERRADA com 409', async () => {
    const response = await PATCH(req({ paraEstado: 'ENCERRADA' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(409);
  });

  it('rejeita vendedor a tentar alterar estado com 403', async () => {
    mocks.auth.mockResolvedValue({ id: 'seller-1', role: 'vendedor', aldeiaId: 'village-1' });
    const response = await PATCH(req({ paraEstado: 'EM_ANALISE' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(403);
  });

  it('exige responsável e medidas correctivas para RESOLVIDA', async () => {
    mocks.refundFind.mockResolvedValue({ ...base, estado: 'EM_CORRECCAO' });
    const response = await PATCH(req({ paraEstado: 'RESOLVIDA' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(422);
    expect((await response.json()).missing).toEqual(['responsavelResolucaoId', 'medidasCorretivas']);
  });

  it('permite EM_CORRECCAO → RESOLVIDA com responsável e medidas correctivas', async () => {
    mocks.refundFind.mockResolvedValue({ ...base, estado: 'EM_CORRECCAO' });
    const response = await PATCH(req({
      paraEstado: 'RESOLVIDA',
      responsavelResolucaoId: 'resolver-1',
      medidasCorretivas: 'Corrigir a origem e validar o processo.',
    }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(200);
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'refund-1', estado: 'EM_CORRECCAO' },
      data: expect.objectContaining({
        estado: 'RESOLVIDA',
        responsavelResolucaoId: 'resolver-1',
        medidasCorretivas: 'Corrigir a origem e validar o processo.',
      }),
    }));
  });

  it('exige autorização de encerramento', async () => {
    mocks.auth.mockResolvedValue({ id: 'root', role: 'super_admin', aldeiaId: null });
    mocks.refundFind.mockResolvedValue({ ...base, estado: 'RESOLVIDA', responsavelResolucaoId: 'resolver-1', medidasCorretivas: 'Corrigido' });
    const response = await PATCH(req({ paraEstado: 'ENCERRADA' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(422);
    expect((await response.json()).missing).toEqual(['autorizacaoEncerramento']);
  });

  it('exige responsável de resolução previamente registado para encerrar', async () => {
    mocks.auth.mockResolvedValue({ id: 'root', role: 'super_admin', aldeiaId: null });
    mocks.refundFind.mockResolvedValue({ ...base, estado: 'RESOLVIDA', medidasCorretivas: 'Corrigido' });
    const response = await PATCH(req({ paraEstado: 'ENCERRADA', autorizacaoEncerramento: 'Aprovado' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(422);
    expect((await response.json()).missing).toContain('responsavelResolucaoId');
  });

  it('exige medidas correctivas previamente registadas para encerrar', async () => {
    mocks.auth.mockResolvedValue({ id: 'root', role: 'super_admin', aldeiaId: null });
    mocks.refundFind.mockResolvedValue({ ...base, estado: 'RESOLVIDA', responsavelResolucaoId: 'resolver-1' });
    const response = await PATCH(req({ paraEstado: 'ENCERRADA', autorizacaoEncerramento: 'Aprovado' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(422);
    expect((await response.json()).missing).toContain('medidasCorretivas');
  });

  it('não permite encerrar fora de RESOLVIDA', async () => {
    const response = await PATCH(req({ paraEstado: 'ENCERRADA', autorizacaoEncerramento: 'Aprovado' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(409);
  });

  it('rejeita reabertura por admin aldeia', async () => {
    mocks.refundFind.mockResolvedValue({ ...base, estado: 'RESOLVIDA' });
    const response = await PATCH(req({ paraEstado: 'EM_CORRECCAO', justificacao: 'Nova evidência' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(403);
  });

  it('permite reabertura por super_admin com justificação', async () => {
    mocks.auth.mockResolvedValue({ id: 'root', role: 'super_admin', aldeiaId: null });
    mocks.refundFind.mockResolvedValue({ ...base, estado: 'RESOLVIDA' });
    const response = await PATCH(req({ paraEstado: 'EM_CORRECCAO', justificacao: 'Nova evidência' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(200);
    expect(mocks.transitionCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ paraEstado: 'EM_CORRECCAO', justificacao: 'Nova evidência' }),
    }));
  });

  it('devolve 409 se o compare-and-set não alterar exactamente um registo', async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    const response = await PATCH(req({ paraEstado: 'EM_ANALISE' }), { params: Promise.resolve({ id: 'participation-1' }) });
    expect(response.status).toBe(409);
  });
});
