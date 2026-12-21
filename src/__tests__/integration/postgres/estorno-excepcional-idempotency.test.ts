// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';

const auth = vi.hoisted(() => ({ user: null as { id: string; role: string; aldeiaId: string | null } | null }));
vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: async () => auth.user }));

import { POST as postExceptionalRefund } from '@/app/api/participacoes/[id]/estorno-excepcional/route';

const enabled = process.env.DATABASE_URL?.startsWith('postgresql://') === true;
describe.skipIf(!enabled)('PostgreSQL 16 — response replay do estorno excepcional', () => {
  const prefix = `refund-replay-${process.pid}-${Date.now()}`;
  let aldeiaId = '';
  let rootId = '';
  const buyerIds: string[] = [];
  const participationIds: string[] = [];

  const validBody = {
    reasonCode: 'erro_tecnico_comprovado',
    reasonDetails: 'Falha técnica comprovada após o resultado oficial.',
    evidenceReference: 'INC-REPLAY-2026',
  };

  async function fixture(label: string) {
    const buyer = await prisma.user.create({ data: {
      nome: `Buyer ${label} ${prefix}`,
      email: `buyer-${label}-${prefix}@teste.invalid`,
      password: 'not-used', role: 'user', aldeiaId, saldoCents: 0,
    }});
    buyerIds.push(buyer.id);
    const evento = await prisma.evento.create({ data: {
      nome: `Evento ${label} ${prefix}`, slug: `${prefix}-${label}`,
      dataInicio: new Date('2026-01-01T00:00:00Z'),
      dataFim: new Date('2028-01-01T00:00:00Z'), aldeiaId,
    }});
    const jogo = await prisma.jogo.create({ data: {
      nome: `Rifa ${label} ${prefix}`, tipo: 'rifa', configuracao: '{}',
      precoCents: 500, stockInicial: 1, stockAtual: 0, estado: 'fechado',
      isFinalizado: true, eventoId: evento.id, aldeiaId, modoSorteio: 'app',
    }});
    await prisma.sorteio.create({ data: {
      jogoId: jogo.id, seed: `seed-${label}`, hash: `hash-${label}`,
      resultado: 'A/1', fase: 'revelado', revealedAt: new Date(),
    }});
    const participation = await prisma.participacao.create({ data: {
      dadosParticipacao: JSON.stringify({ numeros: [1] }), valorPagoCents: 500,
      metodoPagamento: 'saldo', estadoPagamento: 'concluido', jogoId: jogo.id,
      userId: buyer.id,
    }});
    participationIds.push(participation.id);
    await prisma.transacao.create({ data: {
      userId: buyer.id, valorCents: -500, tipo: 'pagamento_jogo',
      tipoMovimento: 'NORMAL', referencia: participation.id,
      descricao: 'Pagamento original de fixture de replay',
    }});
    return { buyer, participation };
  }

  function request(participationId: string, key: string, body: unknown = validBody) {
    return new NextRequest(`http://localhost/api/participacoes/${participationId}/estorno-excepcional`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
  }

  async function invoke(participationId: string, key: string, body: unknown = validBody) {
    return postExceptionalRefund(request(participationId, key, body), {
      params: Promise.resolve({ id: participationId }),
    });
  }

  beforeAll(async () => {
    await prisma.$connect();
    const aldeia = await prisma.aldeia.create({ data: {
      nome: `Aldeia ${prefix}`, slug: prefix,
    }});
    aldeiaId = aldeia.id;
    const root = await prisma.user.create({ data: {
      nome: `Root ${prefix}`, email: `root-${prefix}@teste.invalid`,
      password: 'not-used', role: 'super_admin',
    }});
    rootId = root.id;
    auth.user = { id: rootId, role: 'super_admin', aldeiaId: null };
  });

  afterAll(async () => {
    auth.user = null;
    if (aldeiaId) {
      await prisma.auditLog.deleteMany({ where: { aldeiaId } });
      await prisma.notificacao.deleteMany({ where: { userId: { in: buyerIds } } });
      await prisma.estornoExcepcional.deleteMany({ where: { participacaoId: { in: participationIds } } });
      await prisma.transacao.deleteMany({ where: { userId: { in: buyerIds } } });
      await prisma.participacao.deleteMany({ where: { id: { in: participationIds } } });
      await prisma.sorteio.deleteMany({ where: { jogo: { aldeiaId } } });
      await prisma.jogo.deleteMany({ where: { aldeiaId } });
      await prisma.evento.deleteMany({ where: { aldeiaId } });
      await prisma.user.deleteMany({ where: { id: { in: [...buyerIds, rootId] } } });
      await prisma.aldeia.deleteMany({ where: { id: aldeiaId } });
    }
    await prisma.$disconnect();
  });

  it('repete exactamente status e body originais sem novo movimento, auditoria ou crédito', async () => {
    const { buyer, participation } = await fixture('replay');
    const key = `${prefix}-same-key-replay`;
    const first = await invoke(participation.id, key);
    const firstBody = await first.json();
    const countBefore = await prisma.transacao.count({ where: { userId: buyer.id } });
    const auditBefore = await prisma.auditLog.count({ where: { resourceId: participation.id } });
    const second = await invoke(participation.id, key, { ...validBody, reasonDetails: 'Payload diferente mas mesma chave de idempotência.' });
    expect(second.status).toBe(first.status);
    expect(await second.json()).toEqual(firstBody);
    expect(await prisma.transacao.count({ where: { userId: buyer.id } })).toBe(countBefore);
    expect(await prisma.auditLog.count({ where: { resourceId: participation.id } })).toBe(auditBefore);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).saldoCents).toBe(500);
  });

  it('mantém { already: true } para uma chave diferente após o estorno', async () => {
    const { participation } = await fixture('different-key');
    const first = await invoke(participation.id, `${prefix}-key-one`);
    expect(first.status).toBe(200);
    const second = await invoke(participation.id, `${prefix}-key-two`);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({
      success: true, data: { already: true, participacaoId: participation.id },
    });
    expect(await prisma.estornoExcepcional.count({ where: { participacaoId: participation.id } })).toBe(1);
  });

  it('serializa pedidos simultâneos com a mesma chave e devolve replay ao concorrente', async () => {
    const { participation } = await fixture('concurrent');
    const key = `${prefix}-concurrent-key`;
    const responses = await Promise.all([
      invoke(participation.id, key),
      invoke(participation.id, key),
      invoke(participation.id, key),
    ]);
    const statuses = responses.map((response) => response.status);
    expect(statuses).toEqual([200, 200, 200]);
    const bodies = await Promise.all(responses.map((response) => response.json()));
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
    expect(await prisma.estornoExcepcional.count({ where: { participacaoId: participation.id } })).toBe(1);
    expect(await prisma.auditLog.count({
      where: { action: 'PARTICIPATION_EXCEPTIONAL_REFUND_AFTER_RESULT', resourceId: participation.id },
    })).toBe(1);
    expect(await prisma.transacao.count({
      where: { referencia: participation.id, tipoMovimento: 'REEMBOLSO' },
    })).toBe(1);
  });

  it('não cacheia 4xx de validação: a mesma chave pode ser usada num retry válido', async () => {
    const { participation } = await fixture('validation');
    const key = `${prefix}-validation-key`;
    const invalid = await invoke(participation.id, key, { ...validBody, reasonDetails: 'curto' });
    expect(invalid.status).toBe(400);
    expect(await prisma.estornoExcepcional.count({ where: { participacaoId: participation.id } })).toBe(0);
    const valid = await invoke(participation.id, key);
    expect(valid.status).toBe(200);
    expect((await valid.json()).data.already).toBe(false);
    expect(await prisma.estornoExcepcional.count({ where: { participacaoId: participation.id } })).toBe(1);
  });
});
