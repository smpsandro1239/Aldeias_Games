import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { hasExactCents } from '@/lib/money';
import { buildPreSaleCommit, persistPreSaleCommit, shouldPreCommitOnCreate } from '@/lib/sorteio-commit';

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const body = await request.json();
    const { eventoId, tipoJogo, frequencia, diaSemana, hora } = body;

    if (!eventoId || !tipoJogo || !frequencia) {
      return NextResponse.json({ error: 'Dados incompletos' }, { status: 400 });
    }

    // Get evento to know the aldeia
    const evento = await prisma.evento.findUnique({
      where: { id: eventoId },
      include: { aldeia: true }
    });

    if (!evento) {
      return NextResponse.json({ error: 'Evento não encontrado' }, { status: 404 });
    }

    // Calculate next creation date
    const now = new Date();
    const nextDate = new Date(now);
    
    // Set time
    nextDate.setHours(hora || 9, 0, 0, 0);
    
    // Adjust to next occurrence based on frequency
    const dayOfWeek = diaSemana || nextDate.getDay();
    const daysUntilNext = (dayOfWeek - nextDate.getDay() + 7) % 7 || 7;
    nextDate.setDate(nextDate.getDate() + daysUntilNext);

    // Create jogo recorrente
    const doPreCommit = shouldPreCommitOnCreate(tipoJogo);
    const jogo = await prisma.$transaction(async (tx) => {
      const created = await tx.jogo.create({
      data: {
        nome: `${evento.nome} - ${tipoJogo} ${nextDate.toLocaleDateString('pt-PT')}`,
        tipo: tipoJogo,
        descricao: `Jogo ${frequencia} automático`,
        configuracao: JSON.stringify({
          recorrente: true,
          frequencia,
          diaSemana,
          hora,
          premio: null
        }),
        precoCents: tipoJogo === 'rifa' ? 200 : 300,
        stockInicial: 100,
        stockAtual: 100,
        limitePorUsuario: 0,
        estado: 'aberto',
        eventoId,
        aldeiaId: evento.aldeiaId,
        recorrente: true,
        frequenciaRecorrencia: frequencia as any,
        proximaDataCriacao: nextDate,
        ativo: true,
        modoSorteio: 'app',
      }
      });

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
        return { ...created, hashSorteio: commit.hashSorteio };
      }
      return created;
    });

    const { seedSorteio: _seedSorteio, ...jogoPublico } = jogo as typeof jogo & { seedSorteio?: string | null };

    return NextResponse.json({ 
      success: true, 
      jogo: jogoPublico,
      proximaData: nextDate.toISOString()
    });
  } catch (error) {
    console.error('Erro ao criar jogo recorrente:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

// Endpoint para executar jobs de jogos recorrentes (chamado por cron)
export async function PUT(request: NextRequest) {
  try {
    // Verificar API key para segurança
    const authHeader = request.headers.get('authorization');
    if (!authHeader || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const now = new Date();
    
    // Buscar jogos recorrentes que precisam ser criados
    const jogosRecorrentes = await prisma.jogo.findMany({
      where: {
        recorrente: true,
        ativo: true,
        proximaDataCriacao: { lte: now },
      },
      include: { evento: true }
    });

    const created: string[] = [];

    for (const jogo of jogosRecorrentes) {
      // Calcular próxima data
      const config = JSON.parse(jogo.configuracao || '{}');
      const frequencia = config.frequencia || 'semanal';
      
      const nextDate = new Date(now);
      switch (frequencia) {
        case 'semanal':
          nextDate.setDate(nextDate.getDate() + 7);
          break;
        case 'quinzenal':
          nextDate.setDate(nextDate.getDate() + 14);
          break;
        case 'mensal':
          nextDate.setMonth(nextDate.getMonth() + 1);
          break;
      }

      // Fail closed: um jogo legado com preço inválido não pode propagar
      // um valor que não seja representável exactamente em cêntimos.
      if (!Number.isSafeInteger(jogo.precoCents) || jogo.precoCents <= 0) {
        throw new Error('PRECO_RECORRENTE_INVALIDO');
      }

      // Claim da ocorrência, criação do jogo e pré-compromisso são atómicos.
      const createdId = await prisma.$transaction(async (tx) => {
        const claim = await tx.jogo.updateMany({
          where: {
            id: jogo.id,
            recorrente: true,
            ativo: true,
            proximaDataCriacao: jogo.proximaDataCriacao,
          },
          data: { proximaDataCriacao: nextDate },
        });
        if (claim.count !== 1) return null;

        const createdGame = await tx.jogo.create({
          data: {
            nome: `${jogo.evento.nome} - ${jogo.tipo} ${now.toLocaleDateString('pt-PT')}`,
            tipo: jogo.tipo,
            descricao: jogo.descricao,
            configuracao: jogo.configuracao,
            precoCents: jogo.precoCents,
            stockInicial: jogo.stockInicial,
            stockAtual: jogo.stockInicial,
            limitePorUsuario: jogo.limitePorUsuario,
            estado: 'aberto',
            eventoId: jogo.eventoId,
            aldeiaId: jogo.aldeiaId ?? jogo.evento.aldeiaId,
            recorrente: false,
            ativo: true,
            modoSorteio: jogo.modoSorteio,
            jogoPaiId: jogo.id,
          },
        });

        if (shouldPreCommitOnCreate(jogo.tipo, jogo.modoSorteio)) {
          const commit = buildPreSaleCommit(createdGame.id);
          await persistPreSaleCommit(tx, {
            jogoId: createdGame.id,
            userId: null,
            aldeiaId: jogo.aldeiaId ?? jogo.evento.aldeiaId,
            jogoNome: createdGame.nome,
            commit,
            requestMeta: {
              ip: request.headers.get('x-forwarded-for') ?? undefined,
              userAgent: request.headers.get('user-agent') ?? undefined,
            },
          });
        }
        return createdGame.id;
      });

      if (createdId) created.push(createdId);
    }

    return NextResponse.json({ 
      success: true, 
      created: created.length,
      jogos: created
    });
  } catch (error) {
    console.error('Erro ao processar jogos recorrentes:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}