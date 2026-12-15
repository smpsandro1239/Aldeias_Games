import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { checkRateLimit, rateLimitConfigs, createRateLimitResponse } from '@/lib/rate-limit';
import { createLogger, extractRequestContext } from '@/lib/logger';
import {
  buildPreSaleCommit,
  isValidPreSaleCommit,
  persistPreSaleCommit,
  shouldPreCommitOnCreate,
} from '@/lib/sorteio-commit';

type RouteContext = { params: Promise<{ id: string }> };

interface DiagnosticoCompromisso {
  jogoId: string;
  nome: string;
  tipo: string;
  estado: string;
  aldeiaId: string;
  aldeiaNome: string | null;
  requerCompromisso: boolean;
  temCompromisso: boolean;
  compromissoValido: boolean;
  hashSorteio: string | null;
  totalParticipacoes: number;
  participacoesPagas: number;
  podeCriarCompromisso: boolean;
  motivoBloqueio: string | null;
}

function avaliarCompromisso(params: {
  jogo: {
    id: string;
    nome: string;
    tipo: string;
    estado: string;
    modoSorteio: string | null;
    hashSorteio: string | null;
    seedSorteio: string | null;
    clientSeedCommit?: string | null;
    isFinalizado: boolean;
    evento: { aldeiaId: string; aldeia?: { nome: string } | null };
  };
  sorteio: Parameters<typeof isValidPreSaleCommit>[1];
  totalParticipacoes: number;
  participacoesPagas: number;
}): DiagnosticoCompromisso {
  const { jogo, sorteio, totalParticipacoes, participacoesPagas } = params;
  const requerCompromisso = shouldPreCommitOnCreate(jogo.tipo, jogo.modoSorteio);
  const temCompromisso = Boolean(jogo.hashSorteio && jogo.seedSorteio);
  const compromissoValido = isValidPreSaleCommit(jogo, sorteio);

  let podeCriarCompromisso = false;
  let motivoBloqueio: string | null = null;

  if (!requerCompromisso) {
    motivoBloqueio =
      'Este jogo não utiliza o fluxo de compromisso pré-venda (tipo sem commit/reveal ou modo de sorteio externo).';
  } else if (compromissoValido) {
    motivoBloqueio = null;
  } else if (temCompromisso || sorteio) {
    motivoBloqueio =
      'Existe um compromisso parcial ou inconsistente entre o jogo e o registo do sorteio. Não é possível regenerar sem apagar prova existente — requer intervenção técnica.';
  } else if (totalParticipacoes > 0) {
    motivoBloqueio = `O jogo já tem ${totalParticipacoes} participação(ões) registada(s) sem compromisso pré-venda (${participacoesPagas} pagas). Por regras provably-fair, o compromisso tem de existir antes das vendas e não pode ser criado agora. Feche este jogo e crie um novo jogo/evento para vender com compromisso válido.`;
  } else if (jogo.isFinalizado) {
    motivoBloqueio = 'Este jogo já está finalizado.';
  } else if (jogo.estado !== 'aberto') {
    motivoBloqueio = 'Este jogo não está aberto. Reabra-o antes de publicar o compromisso.';
  } else {
    podeCriarCompromisso = true;
  }

  return {
    jogoId: jogo.id,
    nome: jogo.nome,
    tipo: jogo.tipo,
    estado: jogo.estado,
    aldeiaId: jogo.evento.aldeiaId,
    aldeiaNome: jogo.evento.aldeia?.nome ?? null,
    requerCompromisso,
    temCompromisso,
    compromissoValido,
    hashSorteio: jogo.hashSorteio,
    totalParticipacoes,
    participacoesPagas,
    podeCriarCompromisso,
    motivoBloqueio,
  };
}

async function carregarDiagnostico(jogoId: string): Promise<DiagnosticoCompromisso | null> {
  const jogo = await prisma.jogo.findUnique({
    where: { id: jogoId },
    include: {
      evento: { select: { aldeiaId: true, aldeia: { select: { nome: true } } } },
      sorteio: true,
    },
  });
  if (!jogo) return null;

  const [totalParticipacoes, participacoesPagas] = await Promise.all([
    prisma.participacao.count({ where: { jogoId } }),
    prisma.participacao.count({ where: { jogoId, estadoPagamento: 'concluido' } }),
  ]);

  return avaliarCompromisso({
    jogo,
    sorteio: jogo.sorteio,
    totalParticipacoes,
    participacoesPagas,
  });
}

function alcancavel(user: { role: string; aldeiaId: string | null }, aldeiaId: string): boolean {
  if (user.role === 'super_admin') return true;
  return user.aldeiaId === aldeiaId;
}

// GET — diagnóstico do compromisso pré-venda de um jogo (uso administrativo)
export async function GET(request: NextRequest, context: RouteContext) {
  const log = createLogger(extractRequestContext(request));
  try {
    const { id } = await context.params;
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const diagnostico = await carregarDiagnostico(id);
    if (!diagnostico) return NextResponse.json({ error: 'Jogo não encontrado' }, { status: 404 });

    if (!alcancavel(user, diagnostico.aldeiaId)) {
      return NextResponse.json({ error: 'Não autorizado para este jogo' }, { status: 403 });
    }

    return NextResponse.json(diagnostico);
  } catch (error) {
    log.error('Erro ao diagnosticar compromisso do sorteio', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

// POST — publica o compromisso pré-venda num jogo legacy ainda sem vendas.
// Recusa criar compromisso quando já existem participações (provably-fair).
export async function POST(request: NextRequest, context: RouteContext) {
  const log = createLogger(extractRequestContext(request));
  let id = '';
  try {
    ({ id } = await context.params);
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const rateLimit = await checkRateLimit(user.id, rateLimitConfigs.sorteios);
    if (!rateLimit.allowed) return createRateLimitResponse(rateLimit.resetTime);

    const diagnostico = await carregarDiagnostico(id);
    if (!diagnostico) return NextResponse.json({ error: 'Jogo não encontrado' }, { status: 404 });

    if (!alcancavel(user, diagnostico.aldeiaId)) {
      return NextResponse.json({ error: 'Não autorizado para este jogo' }, { status: 403 });
    }

    if (!diagnostico.podeCriarCompromisso) {
      return NextResponse.json(
        {
          error: diagnostico.motivoBloqueio || 'Não é possível criar o compromisso pré-venda para este jogo.',
          code: 'PRE_COMMIT_NOT_CREATABLE',
          jogoId: diagnostico.jogoId,
          diagnostico,
        },
        { status: 409 },
      );
    }

    const commit = buildPreSaleCommit(id);

    await prisma.$transaction(async (tx) => {
      const total = await tx.participacao.count({ where: { jogoId: id } });
      if (total > 0) throw new Error('COMPROMISSO_BLOQUEADO_VENDAS');
      const sorteioExistente = await tx.sorteio.findUnique({ where: { jogoId: id } });
      if (sorteioExistente) throw new Error('COMPROMISSO_INCONSISTENTE');

      await persistPreSaleCommit(tx, {
        jogoId: id,
        userId: user.id,
        aldeiaId: diagnostico.aldeiaId,
        jogoNome: diagnostico.nome,
        commit,
        requestMeta: {
          ip: request.headers.get('x-forwarded-for') ?? undefined,
          userAgent: request.headers.get('user-agent') ?? undefined,
        },
      });
    });

    log.info('Compromisso pré-venda publicado via diagnóstico', { userId: user.id, jogoId: id });

    return NextResponse.json({
      success: true,
      jogoId: id,
      hashSorteio: commit.hashSorteio,
      committedAt: commit.committedAtIso,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'COMPROMISSO_BLOQUEADO_VENDAS') {
      return NextResponse.json(
        {
          error: 'O jogo já tem participações registadas. Não é permitido criar o compromisso depois das vendas.',
          code: 'PRE_COMMIT_NOT_CREATABLE',
          jogoId: id,
        },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === 'COMPROMISSO_INCONSISTENTE') {
      return NextResponse.json(
        {
          error: 'Existe um registo de sorteio inconsistente para este jogo. Requer intervenção técnica.',
          code: 'PRE_COMMIT_INVALID',
          jogoId: id,
        },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === 'PRE_SALE_COMMIT_FAILED') {
      return NextResponse.json(
        {
          error: 'O compromisso já foi publicado ou o jogo foi alterado por outra operação. Actualize o diagnóstico.',
          code: 'PRE_COMMIT_ALREADY_EXISTS',
          jogoId: id,
        },
        { status: 409 },
      );
    }
    log.error('Erro ao publicar compromisso pré-venda', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
