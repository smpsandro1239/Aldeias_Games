import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const { id } = await params;

    const notificacao = await prisma.notificacao.findUnique({
      where: { id },
    });

    if (!notificacao) {
      return NextResponse.json({ error: 'Notificação não encontrada' }, { status: 404 });
    }

    if (notificacao.userId !== user.id) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    const updated = await prisma.notificacao.update({
      where: { id },
      data: { lida: true },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error('Erro ao atualizar notificação:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const { id } = await params;

    const notificacao = await prisma.notificacao.findUnique({
      where: { id },
    });

    if (!notificacao) {
      return NextResponse.json({ error: 'Notificação não encontrada' }, { status: 404 });
    }

    if (notificacao.userId !== user.id) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    // Ocorrências financeiras excepcionais integram o trilho de auditoria.
    // Não podem ser apagadas pelo destinatário nem por operações normais da UI.
    const dadosAdicionais = notificacao.dadosAdicionais;
    const isEstornoExcepcional =
      notificacao.tipo === 'alerta' &&
      notificacao.titulo === 'Estorno excepcional após resultado' &&
      dadosAdicionais !== null &&
      typeof dadosAdicionais === 'object' &&
      !Array.isArray(dadosAdicionais) &&
      typeof (dadosAdicionais as Record<string, unknown>).participacaoId === 'string' &&
      typeof (dadosAdicionais as Record<string, unknown>).actorId === 'string';

    if (isEstornoExcepcional) {
      return NextResponse.json({
        error: 'NOTIFICACAO_FINANCEIRA_IMUTAVEL',
        message: 'As notificações de estornos excepcionais não podem ser apagadas; permanecem disponíveis para consulta e auditoria.',
      }, { status: 409 });
    }

    await prisma.notificacao.delete({ where: { id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Erro ao apagar notificação:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
