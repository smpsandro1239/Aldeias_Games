import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { createJogoSchema } from '@/lib/validations';
import { fromCents, hasExactCents, toCents } from '@/lib/money';
import { getPaginationFromRequest, createPaginatedResponse } from '@/lib/pagination';
import { createHash } from 'crypto';
import { logJogoWrite } from '@/lib/audit';
import { createLogger, extractRequestContext } from '@/lib/logger';
import { getOfficialTime, getNextFriday, getBloqueioData } from '@/lib/time';
import { buildRaspadinhaPool, validateRaspadinhaPrizeConfig, validateRaspadinhaLimits } from '@/app/api/participacoes/_lib/raspadinha';
import { generateLetras as generatePoioLetras } from '@/lib/poio-utils';
import {
  calcularRentabilidade,
  incumpreLucroMinimo,
  type PremioRentabilidadeInput,
} from '@/lib/rentabilidade';
import { syncPoioPrecoFields } from '@/lib/game-pricing';
import {
  shouldPreCommitOnCreate,
  buildPreSaleCommit,
  persistPreSaleCommit,
} from '@/lib/sorteio-commit';

function gerarHashVerificacao(dados: {
  tipo: string;
  nome: string;
  preco: number;
  stock: number;
  premios: Array<{ nome?: string; valor?: number; percentagem?: number }>;
  lucroMinimoPercent: number;
  custoMedioPrevisto: number;
  receitaEsperada: number;
  lucroLiquidoPrevisto: number;
}): string {
  const texto = JSON.stringify({
    ...dados,
    timestamp: new Date().toISOString(),
    versao: '1.0'
  });
  
  const hash = createHash('sha256').update(texto).digest('hex');
  return `AG-${hash.substring(0, 8).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
}

// GET - Listar jogos
export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    const { page, limit } = getPaginationFromRequest(request);

    const url = new URL(request.url);
    const eventoId = url.searchParams.get('eventoId');
    const tipo = url.searchParams.get('tipo');
    const estado = url.searchParams.get('estado');
    const ativos = url.searchParams.get('ativos');
    const incluirEliminados = url.searchParams.get('incluirEliminados') === 'true';

    const where: Record<string, unknown> = incluirEliminados ? {} : { eliminado: false };

    if (eventoId) where.eventoId = eventoId;
    if (tipo) where.tipo = tipo as any;
    if (estado) where.estado = estado as any;
    if (ativos === 'true') where.estado = 'aberto';

    if (user) {
      if (user.role === 'super_admin') {
        // ok
      } else if (user.role === 'aldeia_admin' || user.role === 'vendedor' || user.role === 'user') {
        if (user.aldeiaId) {
          where.evento = { aldeiaId: user.aldeiaId };
        } else {
          return NextResponse.json(createPaginatedResponse([], 0, page, limit));
        }
      }
    } else {
      where.estado = 'aberto';
      where.evento = { publico: true };
    }

    const [jogos, total] = await Promise.all([
      prisma.jogo.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          evento: {
            select: {
              id: true,
              nome: true,
              slug: true,
              aldeiaId: true,
              aldeia: {
                select: { id: true, nome: true, slug: true },
              },
            },
          },
          premios: {
            select: {
              id: true,
              nome: true,
              imagemUrl: true,
              valorDinheiroAlternativeCents: true,
              percentagem: true,
              ordem: true,
            },
            orderBy: { ordem: 'asc' },
          },
        },
      }),
      prisma.jogo.count({ where }),
    ]);

    const jogosComConfig = jogos.map((jogo: (typeof jogos)[number]) => {
      const raw = typeof jogo.configuracao === 'string'
        ? (() => { try { return JSON.parse(jogo.configuracao); } catch { return {}; } })()
        : jogo.configuracao;
      const { probabilidadeVitoria, odds, pool, ...safeConfig } = (raw as Record<string, unknown>) || {};
      // seedSorteio permanece secreto até ao reveal; hashSorteio é público (compromisso).
      const { seedSorteio: _seedSorteio, precoCents, custoQuadradoCents, ...rest } = jogo as typeof jogo & { precoCents?: number; custoQuadradoCents?: number | null };
      return {
        ...rest,
        preco: fromCents(precoCents ?? 0),
        custoQuadrado: custoQuadradoCents != null ? fromCents(custoQuadradoCents) : null,
        configuracao: safeConfig,
      };
    });

    return NextResponse.json(createPaginatedResponse(jogosComConfig, total, page, limit));
  } catch (error) {
    console.error('Erro ao listar jogos:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

// POST - Criar jogo
export async function POST(request: NextRequest) {
  const log = createLogger(extractRequestContext(request));
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const denied = await requirePermission(user.id, 'CREATE_JOGO', user.aldeiaId || undefined);
    if (denied) return denied;

    const body = await request.json();
    const validation = createJogoSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: 'Dados inválidos', details: validation.error.issues },
        { status: 400 }
      );
    }

    const data = validation.data;
    if (data.tipo === 'euromilhoes') {
      const config = data.configuracao as Record<string, unknown>;
      const rawPrize = config?.recorrentePremioValor ?? config?.premioValorCents;
      if (rawPrize !== undefined && rawPrize !== null) {
        const prize = Number(rawPrize);
        if (!Number.isFinite(prize) || prize < 0 || !hasExactCents(prize)) {
          return NextResponse.json({ error: 'O prémio deve ser não negativo e ter no máximo duas casas decimais' }, { status: 400 });
        }
      }
    }

    if (data.tipo === 'rifa' || data.tipo === 'tombola') {
      const config = data.configuracao as Record<string, unknown>;
      const numeroInicial = config?.numeroInicial;
      const numeroFinal = config?.numeroFinal;

      if (typeof numeroInicial !== 'number' || typeof numeroFinal !== 'number') {
        return NextResponse.json(
          { error: 'Configuração de números inicial/final é obrigatória para rifa/tombola' },
          { status: 400 }
        );
      }

      if (numeroFinal <= numeroInicial) {
        return NextResponse.json(
          { error: 'Número final deve ser maior que número inicial para rifa/tombola' },
          { status: 400 }
        );
      }

      const intervalo = numeroFinal - numeroInicial + 1;
      if (intervalo < data.stockInicial) {
        return NextResponse.json(
          { error: 'Stock inicial excede o intervalo numérico disponível' },
          { status: 400 }
        );
      }

      if (!config?.dataSorteio || !config?.horaSorteio || !config?.localSorteio) {
        return NextResponse.json(
          { error: 'Data, hora e local do sorteio são obrigatórios para rifa' },
          { status: 400 }
        );
      }
    }

    const evento = await prisma.evento.findUnique({
      where: { id: data.eventoId },
      include: { aldeia: true },
    });

    if (!evento) {
      return NextResponse.json({ error: 'Evento não encontrado' }, { status: 404 });
    }

    if (evento.estado !== 'ativo' && evento.estado !== 'rascunho') {
      return NextResponse.json(
        { error: 'Evento não está disponível. Só é possível criar jogos para eventos ativos ou em rascunho.' },
        { status: 400 }
      );
    }

    if (new Date(evento.dataFim) < new Date()) {
      return NextResponse.json(
        { error: 'Evento já terminou. Só é possível criar jogos para eventos dentro do prazo.' },
        { status: 400 }
      );
    }

    if (user.role === 'aldeia_admin' && evento.aldeiaId !== user.aldeiaId) {
      return NextResponse.json(
        { error: 'Não pode criar jogos para outra aldeia' },
        { status: 403 }
      );
    }

    // Poio: alinhar preco e custoQuadrado antes do cálculo de rentabilidade
    let preco = data.precoCents;
    let custoQuadrado = data.custoQuadradoCents;
    if (data.tipo === 'poio_da_vaca') {
      const synced = syncPoioPrecoFields({
        precoCents: toCents(data.precoCents),
        custoQuadradoCents: data.custoQuadradoCents != null ? toCents(data.custoQuadradoCents) : undefined,
      });
      preco = fromCents(synced.precoCents);
      custoQuadrado = fromCents(synced.custoQuadradoCents);
    }

    const rentabilidadeInput = {
      ...data,
      precoCents: toCents(preco),
      custoQuadradoCents: custoQuadrado != null ? toCents(custoQuadrado) : undefined,
      valorCompraVacaCents: data.valorCompraVacaCents != null ? toCents(data.valorCompraVacaCents) : undefined,
    };

    let rentabilidade = {
      lucroMinimoPercent: 0,
      custoMedioPrevisto: 0,
      receitaEsperada: 0,
      lucroLiquidoPrevisto: 0,
      percentagemTotalPremios: 0
    };
    try {
      rentabilidade = calcularRentabilidade(data.tipo, rentabilidadeInput);
    } catch (calcError: unknown) {
      console.warn('Erro ao calcular rentabilidade, usando valores padrão:', calcError);
    }

    const hashVerificacao = gerarHashVerificacao({
      tipo: data.tipo,
      nome: data.nome,
      preco,
      stock: data.stockInicial,
      premios: (data.premios || []) as PremioRentabilidadeInput[],
      ...rentabilidade
    });

    if (incumpreLucroMinimo(data.tipo, rentabilidade)) {
      return NextResponse.json(
        { error: 'Jogo não cumpre requisito mínimo de 50% de lucro. Ajuste os valores.' },
        { status: 400 }
      );
    }

    let configData = data.configuracao as Record<string, unknown>;
    if (data.tipo === 'raspadinha') {
      const premiosPool = (data.premios && data.premios.length > 0 ? data.premios : (configData.premios as any[]) || []) as Array<{
        nome: string;
        percentagem?: number;
        valorDinheiroAlternativeCents?: number;
        valorDinheiroAlternative?: number;
        valor?: number;
      }>;
      const prizeConfigError = validateRaspadinhaPrizeConfig(premiosPool, data.stockInicial);
      if (prizeConfigError) {
        return NextResponse.json({ error: prizeConfigError }, { status: 400 });
      }
      const limitsError = validateRaspadinhaLimits(configData);
      if (limitsError) {
        return NextResponse.json({ error: limitsError }, { status: 400 });
      }
      configData = { ...configData, pool: buildRaspadinhaPool(premiosPool, data.stockInicial) };
    }
    if (data.tipo === 'poio_da_vaca') {
      let dims = { x: 10, y: 10 };
      if (data.dimensoesCampo) {
        try {
          const parsed = JSON.parse(data.dimensoesCampo);
          if (parsed && typeof parsed.x === 'number' && typeof parsed.y === 'number') {
            dims = { x: parsed.x, y: parsed.y };
          }
        } catch { /* ignore */ }
      }
      const letrasAtuais = Array.isArray(configData.letras) ? configData.letras : [];
      configData = {
        ...configData,
        letras: letrasAtuais.length > 0 ? letrasAtuais : generatePoioLetras(dims.x),
        numerosPorLetra: typeof configData.numerosPorLetra === 'number' ? configData.numerosPorLetra : dims.y,
      };
    }

    const jogoData: Record<string, unknown> = {
      nome: data.nome,
      tipo: data.tipo,
      descricao: data.descricao,
      configuracao: JSON.stringify(configData),
      precoCents: toCents(preco),
      stockInicial: data.stockInicial,
      stockAtual: data.stockInicial,
      limitePorUsuario: data.limitePorUsuario,
      estado: 'aberto',
      dataAbertura: new Date(),
      eventoId: data.eventoId,
      aldeiaId: evento.aldeiaId,
      modoSorteio: data.modoSorteio,
      detalhesSorteioExterno: data.detalhesSorteioExterno,
      custoQuadradoCents: custoQuadrado != null ? toCents(custoQuadrado) : null,
      valorMercadoVaca: data.valorMercadoVaca,
      valorCompraVacaCents: data.valorCompraVacaCents != null ? toCents(data.valorCompraVacaCents) : null,
      dimensoesCampo: data.dimensoesCampo,
      premioId: data.premioId,
      custoPremioDinheiroCents: data.custoPremioDinheiroCents != null ? toCents(data.custoPremioDinheiroCents) : null,
      valorPremioVacaCents: data.valorPremioVacaCents != null ? toCents(data.valorPremioVacaCents) : null,
      hashVerificacao: hashVerificacao,
    };

    const createData = {
      ...jogoData,
      ...(data.premios && data.premios.length > 0 ? {
        premios: {
          create: data.premios.map((p, idx: number) => ({
            nome: p.nome,
            descricao: p.descricao,
            valorDinheiroAlternativeCents: p.valorDinheiroAlternativeCents ?? null,
            percentagem: p.percentagem,
            ordem: p.ordem ?? idx,
            aldeiaId: evento.aldeiaId,
          }))
        }
      } : {}),
    };

    const includeData = {
      evento: {
        select: { id: true, nome: true, aldeiaId: true },
      },
      premios: {
        select: { id: true, nome: true, ordem: true },
      },
    };

    const doPreCommit = shouldPreCommitOnCreate(data.tipo, data.modoSorteio);

    const jogo = await prisma.$transaction(async (tx) => {
      const created = await tx.jogo.create({
        data: createData as Prisma.JogoCreateInput,
        include: includeData,
      });

      if (data.tipo === 'euromilhoes') {
        const config = data.configuracao as Record<string, unknown>;
        const horaOficial = await getOfficialTime();
        const sorteioData = getNextFriday(horaOficial);
        const premioValorLegacy = config?.recorrentePremioValor != null ? Number(config.recorrentePremioValor) : null;
        if (premioValorLegacy !== null && (!Number.isFinite(premioValorLegacy) || premioValorLegacy < 0 || !hasExactCents(premioValorLegacy))) {
          throw new Error('PREMIO_RECORRENTE_INVALIDO');
        }
        const premioValorCents = config?.premioValorCents != null
          ? Number(config.premioValorCents)
          : premioValorLegacy !== null ? toCents(premioValorLegacy) : null;
        if (premioValorCents !== null && (!Number.isSafeInteger(premioValorCents) || premioValorCents < 0)) {
          throw new Error('PREMIO_RECORRENTE_INVALIDO');
        }
        const premioDescricao = config?.recorrentePremioDescricao || config?.premioDescricao || null;
        await tx.grelhaEuromilhoes.create({
          data: {
            jogoId: created.id,
            numero: 1,
            estado: 'aberta',
            numerosOcupados: '[]',
            premioDescricao: premioDescricao ? String(premioDescricao) : null,
            premioValorCents,
            sorteioData,
            bloqueioData: getBloqueioData(sorteioData),
          },
        });
      }

      // Compromisso público da seed ANTES de qualquer venda (modo app).
      if (doPreCommit) {
        const commit = buildPreSaleCommit(created.id);
        await persistPreSaleCommit(tx, {
          jogoId: created.id,
          userId: user.id,
          aldeiaId: evento.aldeiaId,
          jogoNome: created.nome,
          commit,
          requestMeta: {
            ip: request.headers.get('x-forwarded-for') ?? undefined,
            userAgent: request.headers.get('user-agent') ?? undefined,
          },
        });
        // Re-ler campos públicos de compromisso para a resposta
        return {
          ...created,
          hashSorteio: commit.hashSorteio,
          // seed continua omitida na serialização consciente abaixo
        };
      }

      return created;
    });

    await logJogoWrite(
      user?.id || 'anonymous',
      jogo.id,
      jogo.nome,
      'create',
      undefined,
      request.headers.get('x-forwarded-for') ?? undefined,
      request.headers.get('user-agent') ?? undefined
    );

    // Nunca devolver seedSorteio na resposta de criação
    const { seedSorteio: _s, ...jogoPublico } = jogo as typeof jogo & { seedSorteio?: string | null };
    log.info('Jogo criado', {
      jogoId: jogo.id,
      tipo: data.tipo,
      preCommit: doPreCommit,
      hashSorteio: doPreCommit ? (jogo as { hashSorteio?: string }).hashSorteio : null,
    });

    return NextResponse.json(
      { success: true, data: jogoPublico },
      { status: 201 }
    );
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Erro ao criar jogo:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
