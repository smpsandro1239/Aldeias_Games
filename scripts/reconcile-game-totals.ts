import { PrismaClient } from "@prisma/client";

type ReconcileResult = {
  jogoId: string;
  jogoNome: string;
  tipo: string;
  participacaoIds: string[];
  participacoesConcluidas: number;
  reservasPendentesIgnoradas: number;
  totalAngariadoCalculado: number;
  antes: { totalAngariado: number; totalParticipacoes: number };
  depois: { totalAngariado: number; totalParticipacoes: number };
  alterado: boolean;
};

type ReconcileClient = Pick<PrismaClient, "$transaction" | "jogo" | "participacao">;

/**
 * Reconcilia os contadores desnormalizados do jogo exclusivamente a partir
 * das participações com estadoPagamento=concluido.
 *
 * Executar em janela de manutenção, sem pagamentos/webhooks concorrentes.
 * Cada jogo e o respectivo AuditLog são actualizados na mesma transacção.
 */
export async function reconcileGameTotals(
  db: ReconcileClient,
  dryRun = false
): Promise<ReconcileResult[]> {
  const reservasPendentesGlobais = await db.participacao.count({
    where: { estadoPagamento: { in: ["pendente", "processando"] } },
  });
  if (!dryRun && reservasPendentesGlobais > 0) {
    throw new Error(
      `Reconciliação bloqueada: existem ${reservasPendentesGlobais} participações pendentes/processando. ` +
      "Aguarde a conclusão/cancelamento dos pagamentos antes de corrigir totalParticipacoes."
    );
  }

  const jogos = await db.jogo.findMany({
    select: {
      id: true,
      nome: true,
      tipo: true,
      totalAngariado: true,
      totalParticipacoes: true,
      evento: { select: { aldeiaId: true } },
    },
    orderBy: { id: "asc" },
  });

  const results: ReconcileResult[] = [];

  for (const jogo of jogos) {
    const result = await db.$transaction(async (tx) => {
      const reservasPendentesIgnoradas = await tx.participacao.count({
        where: { jogoId: jogo.id, estadoPagamento: { in: ["pendente", "processando"] } },
      });
      const participacoes = await tx.participacao.findMany({
        where: { jogoId: jogo.id, estadoPagamento: "concluido" },
        select: { id: true, valorPago: true },
        orderBy: { id: "asc" },
      });

      // Somar em cêntimos evita acumulação de erros binários de Float.
      const totalCents = participacoes.reduce(
        (sum, p) => sum + Math.round((p.valorPago + Number.EPSILON) * 100),
        0
      );
      const totalAngariado = totalCents / 100;
      const totalParticipacoes = participacoes.length;
      const antes = {
        totalAngariado: jogo.totalAngariado,
        totalParticipacoes: jogo.totalParticipacoes,
      };
      const depois = { totalAngariado, totalParticipacoes };
      const alterado =
        Math.round((antes.totalAngariado + Number.EPSILON) * 100) !== totalCents ||
        antes.totalParticipacoes !== totalParticipacoes;

      if (alterado && !dryRun) {
        await tx.jogo.update({
          where: { id: jogo.id },
          data: { totalAngariado, totalParticipacoes },
        });
        await tx.auditLog.create({
          data: {
            userId: null,
            aldeiaId: jogo.evento.aldeiaId,
            action: "backfill_correcao",
            resource: "jogo",
            resourceId: jogo.id,
            metadata: {
              user: "sistema",
              origem: "AG-004",
              regra: "participacoes.estadoPagamento=concluido",
              antes,
              depois,
              participacaoIds: participacoes.map((p) => p.id),
            },
          },
        });
      }

      return {
        jogoId: jogo.id,
        jogoNome: jogo.nome,
        tipo: jogo.tipo,
        participacaoIds: participacoes.map((p) => p.id),
        participacoesConcluidas: totalParticipacoes,
        reservasPendentesIgnoradas,
        totalAngariadoCalculado: totalAngariado,
        antes,
        depois,
        alterado: alterado && !dryRun,
      };
    });

    // Em dry-run, alterado indica divergência detectada, não escrita.
    results.push({
      ...result,
      alterado: dryRun
        ? result.antes.totalParticipacoes !== result.depois.totalParticipacoes ||
          Math.round((result.antes.totalAngariado + Number.EPSILON) * 100) !==
            Math.round((result.depois.totalAngariado + Number.EPSILON) * 100)
        : result.alterado,
    });
  }

  return results;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const prisma = new PrismaClient();

  try {
    const results = await reconcileGameTotals(prisma, dryRun);
    const divergencias = results.filter((r) =>
      r.antes.totalParticipacoes !== r.depois.totalParticipacoes ||
      Math.round((r.antes.totalAngariado + Number.EPSILON) * 100) !==
        Math.round((r.depois.totalAngariado + Number.EPSILON) * 100)
    );

    console.log(JSON.stringify({
      modo: dryRun ? "dry-run" : "apply",
      jogosAnalisados: results.length,
      divergencias: divergencias.length,
      correcoes: dryRun ? 0 : divergencias.length,
      resultados: results,
    }, null, 2));

    if (dryRun) {
      console.log("DRY-RUN: nenhuma linha foi alterada e nenhum AuditLog foi criado.");
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("reconcile-game-totals.ts")) {
  main().catch((error) => {
    console.error("[reconcile-game-totals] Falha:", error);
    process.exitCode = 1;
  });
}
