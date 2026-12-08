import { Prisma, PrismaClient } from '@prisma/client';
import { fromCents, toCents } from '@/lib/money';

export type ReconciliationType =
  | 'backfill_historico'
  | 'soma_divergente'
  | 'soma_em_falta'
  | 'contagem_divergente';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface ReconciliationDetail {
  jogoId: string;
  nome: string;
  tipo: ReconciliationType;
  antes: { totalAngariado: number; totalParticipacoes: number };
  depois: { totalAngariado: number; totalParticipacoes: number };
  corrigivel: boolean;
  motivo: string;
}

export interface ReconciliationReport {
  totalJogos: number;
  jogosDivergentes: number;
  porTipo: Record<ReconciliationType, number>;
  detalhes: ReconciliationDetail[];
}

export const cents = (eurosValue: number): number => toCents(eurosValue);
export const euros = (centsValue: number): number => fromCents(centsValue);

async function buildReport(db: DbClient): Promise<ReconciliationReport> {
  const jogos = await db.jogo.findMany({
    orderBy: { id: 'asc' },
    select: {
      id: true,
      nome: true,
      aldeiaId: true,
      totalAngariado: true,
      totalParticipacoes: true,
      participacoes: {
        where: { estadoPagamento: { in: ['pendente', 'processando', 'concluido'] } },
        select: { valorPagoCents: true, estadoPagamento: true },
      },
    },
  });

  const porTipo: ReconciliationReport['porTipo'] = {
    backfill_historico: 0,
    soma_em_falta: 0,
    soma_divergente: 0,
    contagem_divergente: 0,
  };

  const detalhes: ReconciliationDetail[] = [];

  for (const jogo of jogos) {
    const participacoesPagas = jogo.participacoes.filter((p) => p.estadoPagamento === 'concluido');
    const somaPaga = euros(participacoesPagas.reduce((sum, p) => sum + p.valorPagoCents, 0));
    // totalParticipacoes é incrementado na reserva e só é decrementado
    // quando a participação falha/cancela; pendente/processando contam.
    const quantidadeAtiva = jogo.participacoes.length;
    const antes = {
      totalAngariado: jogo.totalAngariado,
      totalParticipacoes: jogo.totalParticipacoes,
    };

    let tipo: ReconciliationType | null = null;
    let corrigivel = true;
    let motivo = '';

    if (participacoesPagas.length > 0 && antes.totalAngariado === 0 && antes.totalParticipacoes === 0) {
      tipo = 'backfill_historico';
      motivo = 'Os dois contadores estão a zero apesar de existirem participações pagas.';
    } else if (cents(antes.totalAngariado) > cents(somaPaga)) {
      tipo = 'soma_divergente';
      corrigivel = false;
      motivo = 'O total armazenado excede a soma das participações pagas; requer revisão manual.';
    } else if (cents(antes.totalAngariado) < cents(somaPaga)) {
      tipo = 'soma_em_falta';
      motivo = 'O total armazenado é inferior à soma das participações pagas.';
    } else if (antes.totalParticipacoes !== quantidadeAtiva) {
      tipo = 'contagem_divergente';
      motivo = 'A soma financeira coincide, mas a contagem armazenada diverge da contagem de participações activas (pendente, processando ou concluído).';
    }

    if (!tipo) continue;
    porTipo[tipo] += 1;

    detalhes.push({
      jogoId: jogo.id,
      nome: jogo.nome,
      tipo,
      antes,
      depois: corrigivel
        ? { totalAngariado: somaPaga, totalParticipacoes: quantidadeAtiva }
        : antes,
      corrigivel,
      motivo,
    });
  }

  return {
    totalJogos: jogos.length,
    jogosDivergentes: detalhes.length,
    porTipo,
    detalhes,
  };
}

/**
 * Reconcilia todos os jogos numa única transacção global. Os padrões
 * potencialmente destrutivos (total superior à soma paga) são apenas
 * auditados para revisão e nunca corrigidos automaticamente.
 */
export async function reconcileGameTotals(
  prisma: PrismaClient,
  dryRun: boolean
): Promise<ReconciliationReport> {
  if (dryRun) return buildReport(prisma);

  return prisma.$transaction(async (tx) => {
    const report = await buildReport(tx);

    for (const detalhe of report.detalhes) {
      if (detalhe.corrigivel) {
        await tx.jogo.update({
          where: { id: detalhe.jogoId },
          data: {
            totalAngariado: detalhe.depois.totalAngariado,
            totalParticipacoes: detalhe.depois.totalParticipacoes,
          },
        });
      }

      const action = detalhe.corrigivel
        ? 'jogo.totais.reconciliados'
        : 'jogo.totais.revisao_manual';
      const existingAlert = detalhe.corrigivel
        ? null
        : await tx.auditLog.findFirst({
            where: {
              action,
              resource: 'jogo',
              resourceId: detalhe.jogoId,
            },
          });

      // Alertas manuais persistem entre execuções; não duplicar o mesmo
      // alerta em cada reexecução do script (idempotência do audit trail).
      if (!existingAlert) {
        await tx.auditLog.create({
          data: {
            action,
            resource: 'jogo',
            resourceId: detalhe.jogoId,
            metadata: {
              tipo: detalhe.tipo,
              antes: detalhe.antes,
              depois: detalhe.depois,
              corrigivel: detalhe.corrigivel,
              motivo: detalhe.motivo,
              origem: 'AG-004',
            },
          },
        });
      }
    }

    return report;
  });
}
