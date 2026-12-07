import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { hasExactCents } from '@/lib/money';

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
    const jogo = await prisma.jogo.create({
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
      }
    });

    return NextResponse.json({ 
      success: true, 
      jogo,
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
      if (!Number.isFinite(jogo.preco) || jogo.preco <= 0 || !hasExactCents(jogo.preco)) {
        throw new Error('PRECO_RECORRENTE_INVALIDO');
      }

      // Criar novo jogo baseado no recorrente
      await prisma.jogo.create({
        data: {
          nome: `${jogo.evento.nome} - ${jogo.tipo} ${now.toLocaleDateString('pt-PT')}`,
          tipo: jogo.tipo,
          descricao: jogo.descricao,
          configuracao: jogo.configuracao,
          preco: fromCents(jogo.precoCents),
          stockInicial: jogo.stockInicial,
          stockAtual: jogo.stockInicial,
          limitePorUsuario: jogo.limitePorUsuario,
          estado: 'aberto',
          eventoId: jogo.eventoId,
          aldeiaId: jogo.aldeiaId,
          recorrente: false, // O novo jogo não é recorrente
          ativo: true,
        }
      });

      // Atualizar próxima data do jogo recorrente
      await prisma.jogo.update({
        where: { id: jogo.id },
        data: { proximaDataCriacao: nextDate }
      });

      created.push(jogo.id);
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