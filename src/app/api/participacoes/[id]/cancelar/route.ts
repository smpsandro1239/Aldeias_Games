import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { estornar } from '@/lib/ledger';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const motivo = typeof body.motivo === 'string' && body.motivo.trim() ? body.motivo.trim().slice(0, 500) : 'Cancelamento de participação';

    const result = await prisma.$transaction(async (tx) => {
      const p = await tx.participacao.findUnique({
        where: { id },
        select: {
          id: true, userId: true, vendedorId: true, valorPagoCents: true,
          estadoPagamento: true, metodoPagamento: true, grelhaId: true,
          jogo: { select: {
            id: true, nome: true, tipo: true, estado: true, isFinalizado: true, dataFecho: true,
            evento: { select: { aldeiaId: true } },
            sorteio: { select: { fase: true, revealedAt: true } },
          } },
        },
      });
      if (!p) throw new Error('PARTICIPACAO_NAO_ENCONTRADA');
      const isParticipantOwner = p.userId === user.id || p.vendedorId === user.id;
      if (!isParticipantOwner) {
        if (user.role !== 'super_admin' && user.role !== 'aldeia_admin') throw new Error('SEM_PERMISSAO');
        const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', p.jogo.evento.aldeiaId ?? undefined);
        if (denied || (user.role === 'aldeia_admin' && user.aldeiaId !== p.jogo.evento.aldeiaId)) throw new Error('SEM_PERMISSAO');
      } else if (user.role === 'vendedor' && p.vendedorId === user.id && user.aldeiaId !== p.jogo.evento.aldeiaId) {
        throw new Error('SEM_PERMISSAO');
      }
      if (p.estadoPagamento === 'reembolsado') return { already: true as const, participacao: p };
      if (p.estadoPagamento !== 'concluido') throw new Error('PARTICIPACAO_NAO_PAGA');

      const now = new Date();
      let elegivel = false;
      if (p.jogo.tipo === 'raspadinha') {
        // A atribuição do resultado ocorre na emissão; não existe desistência normal após a compra.
        elegivel = false;
      } else if (p.jogo.tipo === 'euromilhoes') {
        if (p.grelhaId) {
          const grelha = await tx.grelhaEuromilhoes.findUnique({
            where: { id: p.grelhaId },
            select: { estado: true, bloqueioData: true, dataResultadoOficial: true },
          });
          elegivel = Boolean(grelha && grelha.estado !== 'sorteada' && grelha.bloqueioData && grelha.bloqueioData > now && !grelha.dataResultadoOficial);
        }
      } else {
        elegivel = p.jogo.estado === 'aberto' && !p.jogo.isFinalizado &&
          (!p.jogo.dataFecho || p.jogo.dataFecho > now) &&
          p.jogo.sorteio?.fase !== 'revelado' && !p.jogo.sorteio?.revealedAt;
      }
      if (!elegivel) throw new Error('CANCELAMENTO_FORA_DO_PRAZO');

      let estorno: { movimento?: { id: string }; duplicate: boolean };
      if (p.metodoPagamento === 'saldo') {
        const payerIds = [p.userId, p.vendedorId].filter((value): value is string => Boolean(value));
        const originals = await tx.transacao.findMany({
          where: { userId: { in: payerIds }, referencia: p.id, tipo: 'pagamento_jogo', tipoMovimento: 'NORMAL', valorCents: { lt: 0 } },
          select: { id: true, valorCents: true },
        });
        if (originals.length !== 1 || originals[0].valorCents !== -p.valorPagoCents) {
          throw new Error('MOVIMENTO_ORIGINAL_NAO_ENCONTRADO_OU_AMBIGUO');
        }
        estorno = await estornar(tx, { originalId: originals[0].id, motivo, adminId: user.id });
      } else if (p.metodoPagamento === 'dinheiro') {
        if (!p.vendedorId) throw new Error('VENDEDOR_CAIXA_NAO_IDENTIFICADO');
        const cashbox = await tx.vendedorCashbox.findUnique({ where: { userId: p.vendedorId }, select: { id: true } });
        if (!cashbox) throw new Error('CAIXA_VENDEDOR_NAO_ENCONTRADA');
        const originalCash = await tx.vendedorCashboxTransaction.findFirst({
          where: { cashboxId: cashbox.id, tipo: 'RECEBIDO_DO_JOGADOR', referencia: p.id, valorCents: p.valorPagoCents },
          select: { id: true },
        });
        if (!originalCash) throw new Error('MOVIMENTO_CAIXA_ORIGINAL_NAO_ENCONTRADO');
        const cashClaim = await tx.vendedorCashbox.updateMany({
          where: { id: cashbox.id, saldoCents: { gte: p.valorPagoCents } },
          data: { saldoCents: { decrement: p.valorPagoCents } },
        });
        if (cashClaim.count !== 1) throw new Error('SALDO_CAIXA_INSUFICIENTE_PARA_REEMBOLSO');
        const refundCash = await tx.vendedorCashboxTransaction.create({ data: {
          cashboxId: cashbox.id, tipo: 'PAGO_AO_JOGADOR', valorCents: -p.valorPagoCents,
          descricao: `Reembolso de participação ${p.id}: ${motivo}`, referencia: p.id, criadoPorId: user.id,
        }, select: { id: true } });
        estorno = { movimento: refundCash, duplicate: false };
      } else {
        // Stripe/MB WAY/transferência exigem reembolso no fornecedor; não creditar carteira como substituto.
        throw new Error('REEMBOLSO_EXTERNO_NAO_IMPLEMENTADO');
      }

      const commission = p.vendedorId ? await tx.transacao.findFirst({
        where: { userId: p.vendedorId, tipo: 'comissao', referencia: `COMISSAO:POS:${p.id}` },
      }) : null;
      if (commission && commission.estado === 'pendente' && commission.valorCents > 0) {
        const claimed = await tx.transacao.updateMany({
          where: { id: commission.id, estado: 'pendente' },
          data: { estado: 'anulada' },
        });
        if (claimed.count !== 1) throw new Error('COMISSAO_ALTERADA_CONCORRENTEMENTE');
        await tx.transacao.create({ data: {
          userId: commission.userId, valorCents: -commission.valorCents, tipo: 'comissao',
          tipoMovimento: 'COMPENSACAO', movimentoOriginalId: commission.id,
          clientRequestId: `anulacao-comissao:${commission.id}`, referencia: commission.referencia,
          estado: 'anulada', descricao: `Anulação da comissão por reembolso da participação ${p.id}`,
          dadosAdicionais: { motivo, participacaoId: p.id, movimentoOriginalId: commission.id },
        } });
        await tx.user.update({ where: { id: commission.userId }, data: { comissaoTotalCents: { decrement: commission.valorCents } } });
        await tx.auditLog.create({ data: {
          userId: user.id, aldeiaId: p.jogo.evento.aldeiaId,
          action: 'VENDOR_COMMISSION_REVERSED_BEFORE_RESULT', resource: 'transacao', resourceId: commission.id,
          metadata: { participacaoId: p.id, commissionCents: commission.valorCents, motivo },
        } });
        await tx.notificacao.create({ data: {
          userId: commission.userId, tipo: 'alerta', titulo: 'Comissão anulada',
          mensagem: `A comissão da participação no jogo "${p.jogo.nome}" foi anulada devido a um reembolso antes do resultado.`,
          dadosAdicionais: { participacaoId: p.id, commissionTransactionId: commission.id },
        } });
      } else if (commission && commission.estado !== 'anulada') {
        throw new Error('COMISSAO_NAO_ELEGIVEL_PARA_ANULACAO');
      }

      const claimed = await tx.participacao.updateMany({
        where: { id: p.id, estadoPagamento: 'concluido' },
        data: { estadoPagamento: 'reembolsado' },
      });
      if (claimed.count !== 1) throw new Error('PARTICIPACAO_ALTERADA_CONCORRENTEMENTE');
      return { already: false as const, participacao: { id: p.id, estadoPagamento: 'reembolsado' }, estorno };
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Erro';
    const status = msg === 'PARTICIPACAO_NAO_ENCONTRADA' ? 404 : msg === 'SEM_PERMISSAO' ? 403 : ['CANCELAMENTO_FORA_DO_PRAZO', 'COMISSAO_NAO_ELEGIVEL_PARA_ANULACAO', 'REEMBOLSO_EXTERNO_NAO_IMPLEMENTADO', 'SALDO_CAIXA_INSUFICIENTE_PARA_REEMBOLSO', 'MOVIMENTO_ORIGINAL_NAO_ENCONTRADO_OU_AMBIGUO'].includes(msg) ? 409 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
