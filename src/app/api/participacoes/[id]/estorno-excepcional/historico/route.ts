import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    if (!['vendedor', 'aldeia_admin', 'super_admin'].includes(user.role)) {
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
    }

    const { id: participacaoId } = await params;
    const participacao = await prisma.participacao.findUnique({
      where: { id: participacaoId },
      select: { id: true, jogo: { select: { evento: { select: { aldeiaId: true } } } } },
    });
    if (!participacao) return NextResponse.json({ error: 'Participação não encontrada' }, { status: 404 });

    const aldeiaId = participacao.jogo.evento?.aldeiaId;
    const denied = aldeiaScopeDenied(user, aldeiaId);
    if (denied) return denied;

    const estornos = await prisma.estornoExcepcional.findMany({
      where: { participacaoId },
      orderBy: { criadoEm: 'desc' },
    });
    if (estornos.length === 0) return NextResponse.json({ error: 'Estorno excepcional não encontrado' }, { status: 404 });

    const ids = estornos.map((item) => item.id);
    const userIds = [...new Set(estornos.flatMap((item) =>
      [item.criadoPorId, item.responsavelResolucaoId, item.encerradoPorId].filter((value): value is string => Boolean(value))
    ))];

    const [users, transicoes, notificacoes, acks] = await Promise.all([
      prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, nome: true, email: true, role: true },
      }),
      prisma.estornoExcepcionalTransicao.findMany({
        where: { estornoId: { in: ids } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.notificacao.findMany({
        where: { tipo: 'alerta', titulo: 'Estorno excepcional após resultado' },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.auditLog.findMany({
        where: { action: 'EXCEPTIONAL_REFUND_NOTIFICATION_ACKNOWLEDGED', aldeiaId: aldeiaId ?? undefined },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const usersById = new Map(users.map((item) => [item.id, item]));
    const relevantNotifications = notificacoes.filter((item) => {
      const metadata = item.dadosAdicionais;
      return !!metadata && typeof metadata === 'object' && !Array.isArray(metadata) &&
        ids.includes(String((metadata as Record<string, unknown>).estornoId ?? ''));
    });
    const relevantAcks = acks.filter((item) => {
      const metadata = item.metadata;
      return !!metadata && typeof metadata === 'object' && !Array.isArray(metadata) &&
        ids.includes(String((metadata as Record<string, unknown>).estornoId ?? ''));
    });

    return NextResponse.json({
      items: estornos.map((estorno) => ({
        ...estorno,
        criador: usersById.get(estorno.criadoPorId) ?? null,
        responsavelResolucao: estorno.responsavelResolucaoId
          ? usersById.get(estorno.responsavelResolucaoId) ?? null : null,
        encerradoPor: estorno.encerradoPorId
          ? usersById.get(estorno.encerradoPorId) ?? null : null,
        transicoes: transicoes.filter((item) => item.estornoId === estorno.id),
        notificacoes: relevantNotifications.filter((item) => {
          const metadata = item.dadosAdicionais as Record<string, unknown> | null;
          return metadata?.estornoId === estorno.id;
        }),
        acks: relevantAcks.filter((item) => {
          const metadata = item.metadata as Record<string, unknown> | null;
          return metadata?.estornoId === estorno.id;
        }),
      })),
    });
  } catch (error) {
    console.error('Erro ao consultar histórico de estorno excepcional:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
