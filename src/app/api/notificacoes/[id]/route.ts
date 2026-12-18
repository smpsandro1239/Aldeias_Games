import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';

function isExceptionalRefundNotification(notification: {
  tipo: string;
  titulo: string;
  dadosAdicionais: unknown;
}): notification is typeof notification & { dadosAdicionais: Record<string, unknown> } {
  const metadata = notification.dadosAdicionais;
  return notification.tipo === 'alerta' &&
    notification.titulo === 'Estorno excepcional após resultado' &&
    metadata !== null &&
    typeof metadata === 'object' &&
    !Array.isArray(metadata) &&
    typeof (metadata as Record<string, unknown>).participacaoId === 'string' &&
    typeof (metadata as Record<string, unknown>).actorId === 'string';
}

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

    if (isExceptionalRefundNotification(notificacao)) {
      const metadata = notificacao.dadosAdicionais as Record<string, unknown>;
      const updated = await prisma.$transaction(async (tx) => {
        const claimed = await tx.notificacao.updateMany({
          where: { id, userId: user.id, lida: false },
          data: { lida: true },
        });

        if (claimed.count === 1) {
          await tx.auditLog.create({
            data: {
              userId: user.id,
              aldeiaId: typeof metadata.aldeiaId === 'string' ? metadata.aldeiaId : null,
              action: 'EXCEPTIONAL_REFUND_NOTIFICATION_ACKNOWLEDGED',
              resource: 'notificacao',
              resourceId: id,
              metadata: {
                estornoId: typeof metadata.estornoId === 'string' ? metadata.estornoId : null,
                participacaoId: metadata.participacaoId as string,
                notificationId: id,
                refundActorId: metadata.actorId as string,
                reasonCode: typeof metadata.reasonCode === 'string' ? metadata.reasonCode : null,
                evidenceReference: typeof metadata.evidenceReference === 'string' ? metadata.evidenceReference : null,
              },
            },
          });
        }

        return tx.notificacao.findUnique({ where: { id } });
      });

      return NextResponse.json({ success: true, data: updated });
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
    if (isExceptionalRefundNotification(notificacao)) {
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
