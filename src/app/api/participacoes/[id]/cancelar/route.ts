import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { estornar } from '@/lib/ledger';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const motivo = typeof body.motivo === 'string' && body.motivo.trim() ? body.motivo.trim() : 'Cancelamento de participação';
    const result = await prisma.$transaction(async (tx) => {
      const participacao = await tx.participacao.findUnique({ where: { id }, select: { id: true, userId: true, valorPagoCents: true, estadoPagamento: true, metodoPagamento: true } });
      if (!participacao) throw new Error('PARTICIPACAO_NAO_ENCONTRADA');
      if (!participacao.userId) throw new Error('PARTICIPACAO_SEM_UTILIZADOR');
      if (participacao.userId !== user.id && user.role !== 'super_admin' && user.role !== 'aldeia_admin') throw new Error('SEM_PERMISSAO');
      if (participacao.estadoPagamento === 'reembolsado') return { already: true as const, participacao };
      const original = await tx.transacao.findFirst({ where: { userId: participacao.userId, referencia: participacao.id, tipoMovimento: 'NORMAL', valorCents: { not: 0 } }, orderBy: { createdAt: 'asc' } });
      let estorno = null;
      if (original) { estorno = await estornar(tx, { originalId: original.id, motivo, adminId: user.id }); }
      else if (participacao.metodoPagamento === 'saldo' && participacao.valorPagoCents > 0) {
        await tx.user.update({ where: { id: participacao.userId }, data: { saldoCents: { increment: participacao.valorPagoCents } } });
        const mov = await tx.transacao.create({ data: { userId: participacao.userId, valorCents: participacao.valorPagoCents, tipo: 'pagamento_jogo', tipoMovimento: 'ESTORNO', descricao: motivo, referencia: participacao.id, clientRequestId: `estorno-part:${participacao.id}`, estado: 'concluido' } });
        estorno = { movimento: mov, duplicate: false };
      }
      const updated = await tx.participacao.update({
        where: { id: participacao.id },
        data: { estadoPagamento: estorno ? 'reembolsado' : 'falhou' },
      });
      return { already: false as const, participacao: updated, estorno };
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Erro';
    const status = msg === 'PARTICIPACAO_NAO_ENCONTRADA' ? 404 : msg === 'SEM_PERMISSAO' ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
