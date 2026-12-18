import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { releaseParticipationCommission } from '@/lib/commission-lifecycle';
import { checkRateLimit, rateLimitConfigs, getClientIdentifier, createRateLimitResponse } from '@/lib/rate-limit';

interface Context {
  params: Promise<{ id: string }>
}

function readScratchGrid(raw: string | null): unknown[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const grid = (parsed as Record<string, unknown>).grid;
    return Array.isArray(grid) && grid.length === 9 ? grid : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    const user = await getFullUserFromRequest(request);

    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const revealRateLimit = await checkRateLimit(
      `participacao-reveal:${getClientIdentifier(request)}:${user.id}`,
      rateLimitConfigs.api,
    );
    if (!revealRateLimit.allowed) {
      return createRateLimitResponse(revealRateLimit.resetTime);
    }

    const participacao = await prisma.participacao.findUnique({
      where: { id },
      include: { jogo: { select: { tipo: true } } },
    });

    if (!participacao) return NextResponse.json({ error: 'Não encontrada' }, { status: 404 });

    const expectedJogoId = request.nextUrl.searchParams.get('jogoId');
    if (expectedJogoId && expectedJogoId !== participacao.jogoId) {
      return NextResponse.json({ error: 'Participação não pertence a este jogo' }, { status: 404 });
    }

    const isScratch = participacao.jogo.tipo === 'raspadinha';
    const isOwner = participacao.userId === user.id;
    const verifiedEmailMatch =
      isScratch &&
      user.role === 'user' &&
      user.emailVerificado === true &&
      participacao.emailCliente === user.email;

    if (isScratch && user.role !== 'user') {
      return NextResponse.json(
        { error: 'A revelação da raspadinha só pode ser feita pelo jogador autenticado.' },
        { status: 403 }
      );
    }

    if (!isOwner && !verifiedEmailMatch) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    if (isScratch && participacao.estadoPagamento !== 'concluido') {
      return NextResponse.json(
        { error: 'Só é possível revelar uma raspadinha depois da confirmação integral do pagamento.' },
        { status: 409 }
      );
    }

    const grid = isScratch ? readScratchGrid(participacao.dadosParticipacao) : null;
    if (isScratch && !grid) {
      return NextResponse.json(
        { error: 'A raspadinha não contém um resultado íntegro para revelar.' },
        { status: 409 }
      );
    }

    if (participacao.revelado) {
      return NextResponse.json({ success: true, alreadyRevealed: true, grid });
    }

    // Revalidar ownership no próprio UPDATE para impedir TOCTOU.
    const ownershipWhere = isOwner
      ? { userId: user.id }
      : { emailCliente: user.email };
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.participacao.updateMany({
      where: {
        id,
        estadoPagamento: 'concluido',
        revelado: false,
        ...ownershipWhere,
      },
      data: {
        revelado: true,
        dataRevelacao: new Date(),
      },
      });
      if (updated.count === 1) {
        await releaseParticipationCommission(tx, participacao.id, user.id);
        await tx.auditLog.create({
          data: {
            userId: user.id,
            action: 'PARTICIPACAO_REVELADA',
            resource: 'participacao',
            resourceId: participacao.id,
            metadata: {
              jogoId: participacao.jogoId,
              tipoJogo: participacao.jogo.tipo,
            },
          },
        });
      }
      return updated;
    });

    if (result.count !== 1) {
      const current = await prisma.participacao.findFirst({
        where: {
          id,
          estadoPagamento: 'concluido',
          revelado: true,
          ...ownershipWhere,
        },
        select: { id: true },
      });
      if (current) {
        return NextResponse.json({ success: true, alreadyRevealed: true, grid });
      }
      return NextResponse.json(
        { error: 'A participação deixou de estar disponível para revelação.' },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true, grid });
  } catch (error) {
    console.error('Erro ao revelar participação:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
