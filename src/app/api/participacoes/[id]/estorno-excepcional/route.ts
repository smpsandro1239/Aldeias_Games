import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { estornar } from '@/lib/ledger';

const REASONS = [
  'cobranca_duplicada',
  'erro_tecnico_comprovado',
  'jogo_anulado_oficialmente',
  'ordem_legal',
  'outro_excepcional',
] as const;

type ReasonCode = (typeof REASONS)[number];

function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === 'string' && REASONS.some((reason) => reason === value);
}

function asObject(value: unknown): Prisma.InputJsonObject {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Prisma.InputJsonObject
    : {};
}

function isFinalResult(tipo: string, jogo: {
  isFinalizado: boolean;
  sorteio: { fase: string; revealedAt: Date | null } | null;
}, raspadinha: { revelado: boolean; dataRevelacao: Date | null; resultadoRaspe: string | null }) {
  if (tipo === 'raspadinha') {
    return raspadinha.revelado && Boolean(raspadinha.dataRevelacao) && Boolean(raspadinha.resultadoRaspe);
  }
  return jogo.isFinalizado && jogo.sorteio?.fase === 'revelado' && Boolean(jogo.sorteio.revealedAt);
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    // Excepções depois do resultado não são uma operação normal de aldeia:
    // exigem autorização global, prova rastreável e comunicação obrigatória.
    if (user.role !== 'super_admin') {
      return NextResponse.json({ error: 'Só o super administrador pode autorizar um estorno excepcional após o resultado' }, { status: 403 });
    }

    const { id } = await context.params;
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim() ?? '';
    if (idempotencyKey.length < 16 || idempotencyKey.length > 128) {
      return NextResponse.json({ error: 'Idempotency-Key obrigatório (16–128 caracteres)' }, { status: 400 });
    }

    // O replay precede a validação do payload: a mesma chave identifica a
    // operação original, mesmo que o cliente repita um body diferente.
    const cached = await prisma.estornoExcepcional.findUnique({
      where: { participacaoId_idempotencyKey: { participacaoId: id, idempotencyKey } },
      select: { responseStatus: true, responseBody: true },
    });
    if (cached?.responseStatus && cached.responseBody) {
      return NextResponse.json(JSON.parse(cached.responseBody), { status: cached.responseStatus });
    }

    const rawBody = await request.json().catch(() => ({}));
    const body = rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? rawBody as Record<string, unknown>
      : {};
    const reasonCode = body.reasonCode;
    const reasonDetails = typeof body.reasonDetails === 'string' ? body.reasonDetails.trim().slice(0, 500) : '';
    const evidenceReference = typeof body.evidenceReference === 'string' ? body.evidenceReference.trim().slice(0, 200) : '';
    if (!isReasonCode(reasonCode) || reasonDetails.length < 20 || evidenceReference.length < 4) {
      return NextResponse.json({
        error: 'reasonCode válido, descrição do motivo (mín. 20 caracteres) e referência de prova (mín. 4 caracteres) são obrigatórios',
      }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const p = await tx.participacao.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          vendedorId: true,
          valorPagoCents: true,
          metodoPagamento: true,
          estadoPagamento: true,
          grelhaId: true,
          revelado: true,
          dataRevelacao: true,
          resultadoRaspe: true,
          ganhador: true,
          premioEntregue: true,
          jogo: {
            select: {
              id: true,
              nome: true,
              tipo: true,
              isFinalizado: true,
              sorteio: { select: { fase: true, revealedAt: true } },
              evento: { select: { aldeiaId: true } },
            },
          },
        },
      });
      if (!p) throw new Error('PARTICIPACAO_NAO_ENCONTRADA');
      if (p.estadoPagamento === 'reembolsado') {
        // Uma chamada concorrente pode observar o estado já confirmado depois
        // de ter falhado o cache miss inicial. Nesse caso, devolver o replay.
        const concurrentReplay = await tx.estornoExcepcional.findUnique({
          where: { participacaoId_idempotencyKey: { participacaoId: p.id, idempotencyKey } },
          select: { responseStatus: true, responseBody: true },
        });
        if (concurrentReplay?.responseStatus && concurrentReplay.responseBody) {
          return { replay: true as const, responseStatus: concurrentReplay.responseStatus, responseBody: concurrentReplay.responseBody };
        }
        return { replay: false as const, responseStatus: 200, responseBody: JSON.stringify({
          success: true, data: { already: true, participacaoId: p.id },
        }) };
      }
      if (p.estadoPagamento !== 'concluido') throw new Error('PARTICIPACAO_NAO_PAGA');
      if (p.jogo.tipo === 'raspadinha' && p.premioEntregue) {
        // Não devolver a compra enquanto um prémio já creditado/entregue não
        // tiver um fluxo de compensação próprio, para evitar ganho duplo.
        throw new Error('PREMIO_JA_ENTREGUE_SEM_COMPENSACAO');
      }
      if (!Number.isSafeInteger(p.valorPagoCents) || p.valorPagoCents <= 0) throw new Error('VALOR_PARTICIPACAO_INVALIDO');

      let resultadoFinal = false;
      if (p.jogo.tipo === 'euromilhoes') {
        if (p.grelhaId) {
          const grelha = await tx.grelhaEuromilhoes.findUnique({
            where: { id: p.grelhaId },
            select: { estado: true, fonteResultado: true, dataResultadoOficial: true },
          });
          resultadoFinal = grelha?.estado === 'sorteada' &&
            grelha.fonteResultado === 'api' && Boolean(grelha.dataResultadoOficial);
        }
      } else {
        resultadoFinal = isFinalResult(p.jogo.tipo, p.jogo, {
          revelado: p.revelado,
          dataRevelacao: p.dataRevelacao,
          resultadoRaspe: p.resultadoRaspe,
        });
      }
      if (!resultadoFinal) throw new Error('RESULTADO_NAO_FINAL');

      const aldeiaId = p.jogo.evento.aldeiaId;
      if (!aldeiaId) throw new Error('ALDEIA_NAO_IDENTIFICADA');

      const vendedor = p.vendedorId ? await tx.user.findUnique({
        where: { id: p.vendedorId },
        select: { id: true, role: true, aldeiaId: true },
      }) : null;
      if (p.vendedorId && (!vendedor || !['vendedor', 'aldeia_admin'].includes(vendedor.role) || vendedor.aldeiaId !== aldeiaId)) {
        throw new Error('VENDEDOR_FORA_DA_ALDEIA');
      }

      const commission = p.vendedorId ? await tx.transacao.findFirst({
        where: {
          userId: p.vendedorId,
          tipo: 'comissao',
          referencia: `COMISSAO:POS:${p.id}`,
        },
      }) : null;

      if (commission && commission.estado !== 'anulada') {
        if (!['pendente', 'disponivel'].includes(commission.estado ?? '') ||
            !Number.isSafeInteger(commission.valorCents) || commission.valorCents <= 0) {
          throw new Error('COMISSAO_JA_RESERVADA_OU_LEVANTADA');
        }
      }

      // Claim da participação antes dos movimentos financeiros; qualquer falha
      // posterior reverte o claim e todos os movimentos na mesma transacção.
      const claimedParticipation = await tx.participacao.updateMany({
        where: { id: p.id, estadoPagamento: 'concluido', premioEntregue: false },
        data: { estadoPagamento: 'reembolsado' },
      });
      if (claimedParticipation.count !== 1) throw new Error('PARTICIPACAO_ALTERADA_CONCORRENTEMENTE');

      let refundReference: string;
      if (p.metodoPagamento === 'dinheiro') {
        if (!p.vendedorId) throw new Error('VENDEDOR_CAIXA_NAO_IDENTIFICADO');
        const cashbox = await tx.vendedorCashbox.findUnique({
          where: { userId: p.vendedorId },
          select: { id: true },
        });
        if (!cashbox) throw new Error('CAIXA_VENDEDOR_NAO_ENCONTRADA');
        const originalCash = await tx.vendedorCashboxTransaction.findFirst({
          where: {
            cashboxId: cashbox.id,
            tipo: 'RECEBIDO_DO_JOGADOR',
            referencia: p.id,
            valorCents: p.valorPagoCents,
          },
          select: { id: true },
        });
        if (!originalCash) throw new Error('MOVIMENTO_CAIXA_ORIGINAL_NAO_ENCONTRADO');
        const cashClaim = await tx.vendedorCashbox.updateMany({
          where: { id: cashbox.id, saldoCents: { gte: p.valorPagoCents } },
          data: { saldoCents: { decrement: p.valorPagoCents } },
        });
        if (cashClaim.count !== 1) throw new Error('SALDO_CAIXA_INSUFICIENTE_PARA_REEMBOLSO');
        const refund = await tx.vendedorCashboxTransaction.create({
          data: {
            cashboxId: cashbox.id,
            tipo: 'PAGO_AO_JOGADOR',
            valorCents: -p.valorPagoCents,
            descricao: `Estorno excepcional após resultado — ${reasonDetails}`,
            referencia: p.id,
            criadoPorId: user.id,
          },
          select: { id: true },
        });
        refundReference = refund.id;
      } else if (p.metodoPagamento === 'saldo') {
        if (!p.userId) throw new Error('PARTICIPACAO_SEM_UTILIZADOR');
        const payerIds = [p.userId, p.vendedorId].filter((value): value is string => Boolean(value));
        const originals = await tx.transacao.findMany({
          where: {
            userId: { in: payerIds },
            referencia: p.id,
            tipo: 'pagamento_jogo',
            tipoMovimento: 'NORMAL',
            valorCents: { lt: 0 },
          },
          select: { id: true, valorCents: true },
        });
        if (originals.length !== 1 || originals[0].valorCents !== -p.valorPagoCents) {
          throw new Error('MOVIMENTO_ORIGINAL_NAO_ENCONTRADO_OU_AMBIGUO');
        }
        const refund = await estornar(tx, {
          originalId: originals[0].id,
          motivo: `Estorno excepcional após resultado: ${reasonDetails}`,
          adminId: user.id,
          clientRequestId: `estorno-excepcional:${p.id}:${idempotencyKey}`,
          tipoMovimento: 'REEMBOLSO',
        });
        refundReference = refund.movimento?.id ?? originals[0].id;
      } else {
        // Não simular reembolso externo com crédito em carteira ou caixa.
        throw new Error('REEMBOLSO_EXTERNO_NAO_IMPLEMENTADO');
      }

      let commissionReversedCents = 0;
      if (commission && commission.estado !== 'anulada') {
        const previous = asObject(commission.dadosAdicionais);
        const claimedCommission = await tx.transacao.updateMany({
          where: { id: commission.id, estado: commission.estado },
          data: {
            estado: 'anulada',
            dadosAdicionais: {
              ...previous,
              anuladaEm: new Date().toISOString(),
              anuladaPor: user.id,
              motivoExcepcional: reasonCode,
              evidenceReference,
            },
          },
        });
        if (claimedCommission.count !== 1) throw new Error('COMISSAO_ALTERADA_CONCORRENTEMENTE');

        const compensationRequestId = `anulacao-comissao-excepcional:${commission.id}`;
        const existingCompensation = await tx.transacao.findUnique({
          where: { userId_clientRequestId: { userId: commission.userId, clientRequestId: compensationRequestId } },
          select: { id: true },
        });
        if (!existingCompensation) {
          await tx.transacao.create({
            data: {
              userId: commission.userId,
              valorCents: -commission.valorCents,
              tipo: 'comissao',
              tipoMovimento: 'COMPENSACAO',
              movimentoOriginalId: commission.id,
              clientRequestId: compensationRequestId,
              referencia: commission.referencia,
              estado: 'anulada',
              descricao: `Compensação de comissão por estorno excepcional da participação ${p.id}`,
              dadosAdicionais: {
                participacaoId: p.id,
                movimentoOriginalId: commission.id,
                reasonCode,
                reasonDetails,
                evidenceReference,
                idempotencyKey,
              },
            },
          });
          await tx.user.update({
            where: { id: commission.userId },
            data: { comissaoTotalCents: { decrement: commission.valorCents } },
          });
        }
        commissionReversedCents = commission.valorCents;
      }

      const exceptionalRefund = await tx.estornoExcepcional.create({
        data: {
          participacaoId: p.id,
          aldeiaId,
          motivo: reasonDetails,
          categoria: reasonCode,
          valor: p.valorPagoCents,
          referencia: evidenceReference,
          criadoPorId: user.id,
          idempotencyKey,
        },
        select: { id: true },
      });
      await tx.estornoExcepcionalTransicao.create({
        data: {
          estornoId: exceptionalRefund.id,
          deEstado: null,
          paraEstado: 'ABERTA',
          atorId: user.id,
          atorRole: user.role,
          justificacao: reasonDetails,
          metadata: { reasonCode, evidenceReference, refundReference },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId,
          action: 'PARTICIPATION_EXCEPTIONAL_REFUND_AFTER_RESULT',
          resource: 'participacao',
          resourceId: p.id,
          metadata: {
            estornoId: exceptionalRefund.id,
            reasonCode,
            reasonDetails,
            evidenceReference,
            idempotencyKey,
            resultadoTipo: p.jogo.tipo,
            valorPagoCents: p.valorPagoCents,
            metodoPagamento: p.metodoPagamento,
            vendedorId: p.vendedorId,
            refundReference,
            commissionReversedCents,
          },
        },
      });

      const tenantRecipients = await tx.user.findMany({
        where: {
          aldeiaId,
          role: { in: ['vendedor', 'aldeia_admin'] },
          deletedAt: null,
        },
        select: { id: true },
      });
      const recipientIds = new Set(tenantRecipients.map((recipient) => recipient.id));
      if (p.userId) recipientIds.add(p.userId);
      if (p.vendedorId) recipientIds.add(p.vendedorId);

      if (recipientIds.size > 0) {
        await tx.notificacao.createMany({
          data: [...recipientIds].map((recipientId) => ({
            userId: recipientId,
            tipo: 'alerta',
            titulo: 'Estorno excepcional após resultado',
            mensagem: `Foi autorizado um estorno excepcional no jogo "${p.jogo.nome}". Motivo: ${reasonDetails}. Referência de prova: ${evidenceReference}.`,
            dadosAdicionais: {
              estornoId: exceptionalRefund.id,
              participacaoId: p.id,
              jogoId: p.jogo.id,
              aldeiaId,
              reasonCode,
              reasonDetails,
              evidenceReference,
              actorId: user.id,
              refundReference,
            },
          })),
        });
      }

      const responseBody = {
        success: true,
        data: {
          already: false as const,
          participacaoId: p.id,
          refundReference,
          commissionReversedCents,
          estornoId: exceptionalRefund.id,
          notifiedUsers: recipientIds.size,
        },
      };
      // O cache e todos os efeitos financeiros/auditáveis são confirmados
      // atomicamente. Uma falha nesta escrita reverte o estorno completo.
      await tx.estornoExcepcional.update({
        where: { id: exceptionalRefund.id },
        data: { responseStatus: 200, responseBody: JSON.stringify(responseBody) },
      });
      return { replay: false as const, responseStatus: 200, responseBody: JSON.stringify(responseBody) };
    });

    return NextResponse.json(JSON.parse(result.responseBody), { status: result.responseStatus });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno';
    // O claim condicional pode fazer a chamada concorrente perder antes de
    // tentar inserir a chave. Depois do rollback, reler o vencedor e fazer replay.
    const uniqueConflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
    if (uniqueConflict || message === 'PARTICIPACAO_ALTERADA_CONCORRENTEMENTE') {
      try {
        const { id } = await context.params;
        const idempotencyKey = request.headers.get('Idempotency-Key')?.trim() ?? '';
        if (idempotencyKey.length >= 16 && idempotencyKey.length <= 128) {
          const raced = await prisma.estornoExcepcional.findUnique({
            where: { participacaoId_idempotencyKey: { participacaoId: id, idempotencyKey } },
            select: { responseStatus: true, responseBody: true },
          });
          if (raced?.responseStatus && raced.responseBody) {
            return NextResponse.json(JSON.parse(raced.responseBody), { status: raced.responseStatus });
          }
        }
      } catch {
        // A resposta de erro original mantém-se; não mascarar falhas de leitura.
      }
    }
    const conflict = [
      'PARTICIPACAO_NAO_PAGA',
      'PREMIO_JA_ENTREGUE_SEM_COMPENSACAO',
      'VALOR_PARTICIPACAO_INVALIDO',
      'RESULTADO_NAO_FINAL',
      'COMISSAO_JA_RESERVADA_OU_LEVANTADA',
      'COMISSAO_ALTERADA_CONCORRENTEMENTE',
      'PARTICIPACAO_ALTERADA_CONCORRENTEMENTE',
      'VENDEDOR_FORA_DA_ALDEIA',
      'SALDO_CAIXA_INSUFICIENTE_PARA_REEMBOLSO',
      'REEMBOLSO_EXTERNO_NAO_IMPLEMENTADO',
    ].includes(message);
    const status = message === 'PARTICIPACAO_NAO_ENCONTRADA' ? 404 : conflict ? 409 :
      message === 'MOVIMENTO_CAIXA_ORIGINAL_NAO_ENCONTRADO' || ['MOVIMENTO_ORIGINAL_NAO_ENCONTRADO', 'MOVIMENTO_ORIGINAL_NAO_ENCONTRADO_OU_AMBIGUO'].includes(message) ? 409 :
      message === 'COMISSAO_JA_RESERVADA_OU_LEVANTADA' ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
