import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { addRecurrence } from '@/lib/recurrence';
import { buildPreSaleCommit, persistPreSaleCommit, shouldPreCommitOnCreate } from '@/lib/sorteio-commit';
import { isCronRequestAuthorized } from '@/lib/cron-auth';

// POST - Processar eventos recorrentes (chamado por cron job)
export async function POST(request: NextRequest) {
  if (!isCronRequestAuthorized(request)) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  try {
    const now = new Date();

    // Encontrar eventos que são templates e cuja próxima data já passou
    const templates = await prisma.evento.findMany({
      where: {
        isTemplate: true,
        proximaData: {
          lte: now
        },
        // Garantir que não é um evento já passado
        dataFim: {
          gte: now
        }
      },
      include: {
        jogos: true
      }
    });

    const createdEvents = [];

    for (const template of templates) {
      if (!template.frequenciaRecorrencia || template.diaSemanaRecorrencia === null || !template.proximaData) {
        continue;
      }

      // Limite máximo de ocorrências atingido → parar recorrência
      if (template.maxOcorrencias !== null && template.maxOcorrencias !== undefined &&
          template.ocorrenciasCriadas >= template.maxOcorrencias) {
        await prisma.evento.update({
          where: { id: template.id },
          data: { proximaData: null }
        });
        continue;
      }

      // Calcular datas para o novo evento
      const eventStart = new Date(template.proximaData);
      const eventEnd = new Date(eventStart);
      eventEnd.setHours(eventStart.getHours() + (template.dataFim.getTime() - template.dataInicio.getTime()) / (1000 * 60 * 60)); // Mesma duração

      // Data da festa já passou antes da próxima ocorrência → parar recorrência
      if (eventStart > template.dataFim) {
        await prisma.evento.update({
          where: { id: template.id },
          data: { proximaData: null }
        });
        continue;
      }

      // Claim, evento, jogos, pré-compromissos e avanço do template são atómicos.
      const nextOccurrence = addRecurrence(
        template.proximaData,
        template.frequenciaRecorrencia,
        template.diaSemanaRecorrencia
      );
      const stopRecurrence = nextOccurrence > template.dataFim;

      const createdEvent = await prisma.$transaction(async (tx) => {
        const claim = await tx.evento.updateMany({
          where: {
            id: template.id,
            isTemplate: true,
            proximaData: template.proximaData,
            ocorrenciasCriadas: template.ocorrenciasCriadas,
          },
          data: {
            proximaData: stopRecurrence ? null : nextOccurrence,
            ocorrenciasCriadas: { increment: 1 },
          },
        });
        if (claim.count !== 1) return null;

        let slug = `${template.slug}-${eventStart.toISOString().split('T')[0]}`;
        const existingSlug = await tx.evento.findUnique({ where: { slug }, select: { id: true } });
        if (existingSlug) slug = `${slug}-${template.id.slice(-8)}-${template.ocorrenciasCriadas + 1}`;

        const newEvent = await tx.evento.create({
          data: {
            nome: template.templateNome || template.nome,
            slug,
            descricao: template.descricao,
            imagemUrl: template.imagemUrl,
            dataInicio: eventStart,
            dataFim: eventEnd,
            objectivoAngariacao: template.objectivoAngariacao,
            estado: 'ativo',
            publico: template.publico,
            aldeiaId: template.aldeiaId,
            isTemplate: false,
          },
        });

        for (const jogo of template.jogos) {
          const createdGame = await tx.jogo.create({
            data: {
              nome: jogo.nome,
              tipo: jogo.tipo,
              configuracao: jogo.configuracao,
              precoCents: jogo.precoCents,
              stockInicial: jogo.stockInicial,
              stockAtual: jogo.stockInicial,
              eventoId: newEvent.id,
              aldeiaId: template.aldeiaId,
              estado: 'aberto',
              modoSorteio: jogo.modoSorteio,
              jogoPaiId: jogo.id,
            },
          });

          if (shouldPreCommitOnCreate(jogo.tipo, jogo.modoSorteio)) {
            const commit = buildPreSaleCommit(createdGame.id);
            await persistPreSaleCommit(tx, {
              jogoId: createdGame.id,
              userId: null,
              aldeiaId: template.aldeiaId,
              jogoNome: createdGame.nome,
              commit,
              requestMeta: {
                ip: request.headers.get('x-forwarded-for') ?? undefined,
                userAgent: request.headers.get('user-agent') ?? undefined,
              },
            });
          }
        }

        return newEvent;
      });

      if (createdEvent) {
        createdEvents.push({
          id: createdEvent.id,
          nome: createdEvent.nome,
          dataInicio: createdEvent.dataInicio,
          templateId: template.id,
        });
      }
    }

    console.log('[CRON] eventos/process-recurring concluído:', JSON.stringify({ created: createdEvents.length }));

    return NextResponse.json({
      success: true,
      message: `Criados ${createdEvents.length} eventos recorrentes`,
      createdEvents
    });

  } catch (error) {
    console.error('Erro ao processar eventos recorrentes:', error);
    return NextResponse.json(
      { error: 'Erro interno do servidor' },
      { status: 500 }
    );
  }
}