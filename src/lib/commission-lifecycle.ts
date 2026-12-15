import type { Prisma } from '@prisma/client';

/** Liberta apenas comissões POS cuja participação já tem resultado verificável e final. */
export async function releaseParticipationCommission(
  tx: Prisma.TransactionClient,
  participacaoId: string,
  actorId: string,
) {
  const participacao = await tx.participacao.findUnique({
    where: { id: participacaoId },
    select: {
      id: true, vendedorId: true, estadoPagamento: true, revelado: true,
      dataRevelacao: true, resultadoRaspe: true, grelhaId: true,
      jogo: {
        select: {
          id: true, nome: true, tipo: true, isFinalizado: true,
          sorteio: { select: { fase: true, revealedAt: true } },
          evento: { select: { aldeiaId: true } },
        },
      },
    },
  });
  if (!participacao || !participacao.vendedorId || participacao.estadoPagamento !== 'concluido') {
    return { released: false, reason: 'PARTICIPACAO_NAO_ELEGIVEL' as const };
  }

  let resultadoFinal = false;
  if (participacao.jogo.tipo === 'raspadinha') {
    resultadoFinal = participacao.revelado && Boolean(participacao.dataRevelacao) && Boolean(participacao.resultadoRaspe);
  } else if (participacao.jogo.tipo === 'euromilhoes') {
    if (participacao.grelhaId) {
      const grelha = await tx.grelhaEuromilhoes.findUnique({
        where: { id: participacao.grelhaId },
        select: { estado: true, fonteResultado: true, dataResultadoOficial: true },
      });
      resultadoFinal = grelha?.estado === 'sorteada' && grelha.fonteResultado === 'api' && Boolean(grelha.dataResultadoOficial);
    }
  } else {
    resultadoFinal = participacao.jogo.isFinalizado &&
      participacao.jogo.sorteio?.fase === 'revelado' &&
      Boolean(participacao.jogo.sorteio.revealedAt);
  }
  if (!resultadoFinal) return { released: false, reason: 'RESULTADO_NAO_FINAL' as const };

  const referencia = `COMISSAO:POS:${participacao.id}`;
  const movimento = await tx.transacao.findFirst({
    where: { tipo: 'comissao', referencia, userId: participacao.vendedorId },
  });
  if (!movimento || movimento.estado !== 'pendente' || movimento.valorCents <= 0) {
    return { released: false, reason: 'COMISSAO_NAO_PENDENTE' as const };
  }

  const previous = movimento.dadosAdicionais && typeof movimento.dadosAdicionais === 'object' && !Array.isArray(movimento.dadosAdicionais)
    ? movimento.dadosAdicionais as Prisma.JsonObject
    : {};
  const changed = await tx.transacao.updateMany({
    where: { id: movimento.id, estado: 'pendente', valorCents: movimento.valorCents },
    data: {
      estado: 'disponivel',
      dadosAdicionais: {
        ...previous,
        estadoComissao: 'disponivel',
        disponibilizadaEm: new Date().toISOString(),
        motivoDisponibilizacao: participacao.jogo.tipo === 'raspadinha'
          ? 'resultado_revelado_pelo_jogador'
          : participacao.jogo.tipo === 'euromilhoes'
            ? 'resultado_oficial_validado'
            : 'sorteio_revelado',
      },
    },
  });
  if (changed.count !== 1) return { released: false, reason: 'ALTERADA_CONCORRENTEMENTE' as const };

  await tx.auditLog.create({
    data: {
      userId: actorId,
      aldeiaId: participacao.jogo.evento.aldeiaId,
      action: 'VENDOR_COMMISSION_RELEASED',
      resource: 'transacao',
      resourceId: movimento.id,
      metadata: {
        participacaoId: participacao.id,
        jogoId: participacao.jogo.id,
        tipoJogo: participacao.jogo.tipo,
        valorCents: movimento.valorCents,
        vendedorId: participacao.vendedorId,
      },
    },
  });
  await tx.notificacao.create({
    data: {
      userId: participacao.vendedorId,
      tipo: 'sistema',
      titulo: 'Comissão disponível',
      mensagem: `A comissão da participação no jogo "${participacao.jogo.nome}" está disponível para levantamento.`,
      dadosAdicionais: { commissionTransactionId: movimento.id, participacaoId: participacao.id },
    },
  });
  return { released: true, commissionTransactionId: movimento.id, valorCents: movimento.valorCents };
}


/** Liberta comissões de apostas físicas apenas depois do sorteio final do jogo. */
export async function releaseApostaCommission(
  tx: Prisma.TransactionClient,
  apostaId: string,
  actorId: string,
) {
  const aposta = await tx.aposta.findUnique({
    where: { id: apostaId },
    select: {
      id: true, vendedorId: true, pago: true,
      jogo: {
        select: {
          id: true, nome: true, tipo: true, isFinalizado: true,
          sorteio: { select: { fase: true, revealedAt: true } },
          evento: { select: { aldeiaId: true } },
        },
      },
    },
  });
  if (!aposta?.pago || !aposta.vendedorId || !aposta.jogo.isFinalizado ||
      aposta.jogo.sorteio?.fase !== 'revelado' || !aposta.jogo.sorteio.revealedAt) {
    return { released: false, reason: 'RESULTADO_NAO_FINAL' as const };
  }
  const movimento = await tx.transacao.findFirst({
    where: { tipo: 'comissao', userId: aposta.vendedorId, referencia: `COMISSAO:APOSTA:${aposta.id}` },
  });
  if (!movimento || movimento.estado !== 'pendente' || movimento.valorCents <= 0) {
    return { released: false, reason: 'COMISSAO_NAO_PENDENTE' as const };
  }
  const previous = movimento.dadosAdicionais && typeof movimento.dadosAdicionais === 'object' && !Array.isArray(movimento.dadosAdicionais)
    ? movimento.dadosAdicionais as Prisma.JsonObject
    : {};
  const claimed = await tx.transacao.updateMany({
    where: { id: movimento.id, estado: 'pendente', valorCents: movimento.valorCents },
    data: {
      estado: 'disponivel',
      dadosAdicionais: { ...previous, estadoComissao: 'disponivel', disponibilizadaEm: new Date().toISOString(), motivoDisponibilizacao: 'sorteio_revelado' },
    },
  });
  if (claimed.count !== 1) return { released: false, reason: 'ALTERADA_CONCORRENTEMENTE' as const };
  await tx.auditLog.create({
    data: {
      userId: actorId, aldeiaId: aposta.jogo.evento.aldeiaId,
      action: 'VENDOR_COMMISSION_RELEASED', resource: 'transacao', resourceId: movimento.id,
      metadata: { apostaId: aposta.id, jogoId: aposta.jogo.id, valorCents: movimento.valorCents, vendedorId: aposta.vendedorId },
    },
  });
  await tx.notificacao.create({
    data: {
      userId: aposta.vendedorId, tipo: 'sistema', titulo: 'Comissão disponível',
      mensagem: `A comissão da aposta no jogo "${aposta.jogo.nome}" está disponível após o sorteio.`,
      dadosAdicionais: { commissionTransactionId: movimento.id, apostaId: aposta.id },
    },
  });
  return { released: true, commissionTransactionId: movimento.id, valorCents: movimento.valorCents };
}
