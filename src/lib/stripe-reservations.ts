import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sanitizeObject } from "@/lib/sanitization";

/**
 * Cancela apenas participações Stripe ainda pendentes, libertando na mesma
 * transacção stock, números, coordenadas e resultados de pool reservados.
 */
export async function cancelPaymentReservation(params: {
  paymentReference?: string;
  participationId?: string;
  userId: string;
  jogoId: string;
  metodoPagamento: "stripe" | "mbway";
  reason: string;
}) {
  if (!params.paymentReference && !params.participationId) {
    throw new Error("REFERENCIA_DA_RESERVA_EM_FALTA");
  }
  const reservationWhere: Prisma.ParticipacaoWhereInput = {
    ...(params.participationId
      ? { id: params.participationId }
      : { referenciaPagamento: params.paymentReference! }),
    userId: params.userId,
    jogoId: params.jogoId,
    metodoPagamento: params.metodoPagamento,
    estadoPagamento: { in: ["pendente", "processando"] },
  };
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const pendentes = await tx.participacao.findMany({
      where: {
        ...reservationWhere,
      },
    });
    if (pendentes.length === 0) return;

    const ids = pendentes.map((p) => p.id);
    const cancelled = await tx.participacao.updateMany({
      where: {
        ...reservationWhere,
        id: { in: ids },
      },
      data: { estadoPagamento: "falhou" },
    });
    if (cancelled.count !== pendentes.length) {
      throw new Error("RESERVA_STRIPE_ALTERADA_DURANTE_CANCELAMENTO");
    }

    const jogo = await tx.jogo.findUnique({ where: { id: params.jogoId } });
    if (!jogo) throw new Error("JOGO_STRIPE_NAO_ENCONTRADO");

    const jogoUpdated = await tx.jogo.updateMany({
      where: { id: params.jogoId, totalParticipacoes: { gte: pendentes.length } },
      data: {
        stockAtual: { increment: pendentes.length },
        totalParticipacoes: { decrement: pendentes.length },
      },
    });
    if (jogoUpdated.count !== 1) {
      throw new Error("TOTAIS_DO_JOGO_INVALIDOS_AO_LIBERTAR_RESERVA");
    }

    // Jogos podem existir sem evento associado. Nesse caso, não há
    // contador agregado de evento para decrementar; o stock do jogo continua
    // a ser libertado na mesma transacção.
    if (jogo.eventoId) {
      const eventoUpdated = await tx.evento.updateMany({
        where: { id: jogo.eventoId, totalParticipacoes: { gte: pendentes.length } },
        data: { totalParticipacoes: { decrement: pendentes.length } },
      });
      if (eventoUpdated.count !== 1) {
        throw new Error("TOTAIS_DO_EVENTO_INVALIDOS_AO_LIBERTAR_RESERVA");
      }
    }

    await tx.numeroVendido.deleteMany({
      where: { participacaoId: { in: ids } },
    });

    const grelhaIds = [...new Set(pendentes.map((p) => p.grelhaId).filter(Boolean))] as string[];
    for (const grelhaId of grelhaIds) {
      const grelha = await tx.grelhaEuromilhoes.findUnique({ where: { id: grelhaId } });
      if (!grelha) continue;
      const libertados = new Set<number>();
      for (const p of pendentes.filter((item) => item.grelhaId === grelhaId)) {
        try {
          const selected = p.numerosSelecionados
            ? JSON.parse(p.numerosSelecionados)
            : [];
          for (const n of selected) if (Number.isInteger(n)) libertados.add(n);
        } catch {
          throw new Error("NUMEROS_DA_GRELHA_INVALIDOS_AO_CANCELAR");
        }
      }
      const occupied: number[] = JSON.parse(grelha.numerosOcupados || "[]");
      const remaining = occupied.filter((n) => !libertados.has(n));
      await tx.grelhaEuromilhoes.update({
        where: { id: grelhaId },
        data: {
          numerosOcupados: JSON.stringify(remaining),
          ...(grelha.estado === "preenchida" && remaining.length < 50
            ? { estado: "aberta" as const, dataFecho: null }
            : {}),
        },
      });
    }

    if (jogo.tipo === "raspadinha") {
      let config: Record<string, unknown>;
      try {
        config = JSON.parse(jogo.configuracao || "{}") as Record<string, unknown>;
      } catch {
        throw new Error("CONFIGURACAO_RASPADINHA_INVALIDA_AO_CANCELAR");
      }
      if (Array.isArray(config.pool)) {
        const pool = [...config.pool] as string[];
        for (const p of pendentes) {
          let dados: Record<string, unknown>;
          try {
            dados = JSON.parse(p.dadosParticipacao);
          } catch {
            throw new Error("RESULTADO_RASPADINHA_INVALIDO_AO_CANCELAR");
          }
          // Só devolver ao pool resultados que foram efectivamente
          // consumidos. Reservas forçadas a perder por limite atingido não
          // retiraram qualquer item do pool.
          if (dados.poolDrawn !== false) {
            const winningPrize = dados.winningPrize as { nome?: string } | null;
            pool.push(dados.hasWin === true && winningPrize?.nome ? winningPrize.nome : "Sem prémio");
          }
        }
        await tx.jogo.update({
          where: { id: params.jogoId },
          data: { configuracao: JSON.stringify({ ...config, pool }) },
        });
      }
    }

    for (const p of pendentes) {
      let dados: Record<string, unknown> = {};
      try {
        dados = JSON.parse(p.dadosParticipacao);
      } catch {
        throw new Error("DADOS_PARTICIPACAO_INVALIDOS_AO_CANCELAR");
      }
      await tx.participacao.update({
        where: { id: p.id },
        data: {
          dadosParticipacao: JSON.stringify(sanitizeObject({
            ...dados,
            paymentReservationCancelledAt: new Date().toISOString(),
            paymentReservationCancellationReason: params.reason,
            paymentReservationMethod: params.metodoPagamento,
          })),
        },
      });
    }
  });
}

/**
 * Wrapper compatível com os pontos de chamada do checkout Stripe.
 */
export async function cancelStripeReservation(
  paymentOperationId: string,
  userId: string,
  jogoId: string,
  reason: string
) {
  return cancelPaymentReservation({
    paymentReference: paymentOperationId,
    userId,
    jogoId,
    metodoPagamento: "stripe",
    reason,
  });
}
