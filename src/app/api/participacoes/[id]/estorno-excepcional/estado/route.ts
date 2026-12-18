import { NextRequest, NextResponse } from 'next/server';
import { EstornoExcepcionalEstado } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';

type Context = { params: Promise<{ id: string }> };
const VALID_STATES = Object.values(EstornoExcepcionalEstado);

export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const { id: participacaoId } = await params;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        typeof body.paraEstado !== 'string' || !VALID_STATES.includes(body.paraEstado as EstornoExcepcionalEstado)) {
      return NextResponse.json({ error: 'paraEstado inválido' }, { status: 400 });
    }

    const estorno = await prisma.estornoExcepcional.findFirst({
      where: { participacaoId },
      orderBy: { criadoEm: 'desc' },
    });
    if (!estorno) return NextResponse.json({ error: 'Estorno excepcional não encontrado' }, { status: 404 });

    const denied = aldeiaScopeDenied(user, estorno.aldeiaId);
    if (denied) return denied;

    const paraEstado = body.paraEstado as EstornoExcepcionalEstado;
    const deEstado = estorno.estado;
    const normalTransitions: Record<string, string[]> = {
      ABERTA: ['EM_ANALISE'],
      EM_ANALISE: ['EM_CORRECCAO'],
      EM_CORRECCAO: ['RESOLVIDA'],
      RESOLVIDA: ['ENCERRADA', 'EM_CORRECCAO'],
    };
    if (!normalTransitions[deEstado]?.includes(paraEstado)) {
      return NextResponse.json({ error: 'Transição de estado inválida', deEstado, paraEstado }, { status: 409 });
    }

    const reopening = deEstado === 'RESOLVIDA' && paraEstado === 'EM_CORRECCAO';
    const closing = paraEstado === 'ENCERRADA';
    const resolving = paraEstado === 'RESOLVIDA';

    if (closing && user.role !== 'super_admin') {
      return NextResponse.json({ error: 'Só o super administrador pode encerrar um estorno' }, { status: 403 });
    }
    if (reopening && user.role !== 'super_admin') {
      return NextResponse.json({ error: 'Só o super administrador pode reabrir um estorno resolvido' }, { status: 403 });
    }
    if (!closing && !reopening && !['aldeia_admin', 'super_admin'].includes(user.role)) {
      return NextResponse.json({ error: 'Apenas administradores podem alterar o estado' }, { status: 403 });
    }

    const missing: string[] = [];
    const responsavelResolucaoId = typeof body.responsavelResolucaoId === 'string'
      ? body.responsavelResolucaoId.trim() : '';
    const medidasCorretivas = typeof body.medidasCorretivas === 'string' ? body.medidasCorretivas.trim() : '';
    const autorizacaoEncerramento = typeof body.autorizacaoEncerramento === 'string'
      ? body.autorizacaoEncerramento.trim() : '';
    const justificacao = typeof body.justificacao === 'string' ? body.justificacao.trim() : '';

    if (resolving && !responsavelResolucaoId) missing.push('responsavelResolucaoId');
    if (resolving && !medidasCorretivas) missing.push('medidasCorretivas');
    if (closing) {
      if (!estorno.responsavelResolucaoId) missing.push('responsavelResolucaoId');
      if (!estorno.medidasCorretivas) missing.push('medidasCorretivas');
      if (!autorizacaoEncerramento) missing.push('autorizacaoEncerramento');
    }
    if (reopening && !justificacao) missing.push('justificacao');
    if (missing.length) {
      return NextResponse.json({ error: 'Campos obrigatórios em falta', missing }, { status: 422 });
    }

    if (resolving) {
      const responsible = await prisma.user.findUnique({
        where: { id: responsavelResolucaoId },
        select: { id: true, aldeiaId: true, deletedAt: true },
      });
      if (!responsible || responsible.deletedAt || responsible.aldeiaId !== estorno.aldeiaId) {
        return NextResponse.json({ error: 'Responsável de resolução inválido para esta aldeia' }, { status: 422 });
      }
    }

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const changed = await tx.estornoExcepcional.updateMany({
        where: { id: estorno.id, estado: deEstado },
        data: {
          estado: paraEstado,
          estadoAtualizadoEm: now,
          estadoAtualizadoPorId: user.id,
          ...(resolving ? {
            responsavelResolucaoId,
            medidasCorretivas,
            resolvidoEm: now,
          } : {}),
          ...(closing ? {
            encerradoEm: now,
            encerradoPorId: user.id,
            autorizacaoEncerramento,
          } : {}),
        },
      });
      if (changed.count !== 1) throw new Error('ESTORNO_ESTADO_CONFLITO');

      const transicao = await tx.estornoExcepcionalTransicao.create({
        data: {
          estornoId: estorno.id,
          deEstado,
          paraEstado,
          atorId: user.id,
          atorRole: user.role,
          justificacao: justificacao || null,
          metadata: {
            ...(resolving ? { responsavelResolucaoId, medidasCorretivas } : {}),
            ...(closing ? { autorizacaoEncerramento } : {}),
            ...(reopening ? { reabertura: true } : {}),
          },
        },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: estorno.aldeiaId,
          action: 'EXCEPTIONAL_REFUND_STATE_CHANGED',
          resource: 'estorno_excepcional',
          resourceId: estorno.id,
          metadata: {
            estornoId: estorno.id,
            participacaoId,
            deEstado,
            paraEstado,
            atorRole: user.role,
            justificacao: justificacao || null,
            ...(resolving ? { responsavelResolucaoId, medidasCorretivas } : {}),
            ...(closing ? { autorizacaoEncerramento } : {}),
          },
        },
      });
      return { transicao, estorno: await tx.estornoExcepcional.findUniqueOrThrow({ where: { id: estorno.id } }) };
    });

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof Error && error.message === 'ESTORNO_ESTADO_CONFLITO') {
      return NextResponse.json({ error: 'O estado do estorno foi alterado por outro pedido' }, { status: 409 });
    }
    console.error('Erro ao alterar estado do estorno excepcional:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
