import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { getFullUserFromRequest } from '@/lib/auth';
import { mbwayPaymentSchema } from '@/lib/validations';
import { initiatePayment, checkPaymentStatus, normalizePhoneNumber, cancelPayment, generateMbwayReference, isMbwayConfigured } from '@/lib/mbway';
import { prisma } from '@/lib/db';
import { cancelPaymentReservation } from '@/lib/stripe-reservations';
import { hasExactCents, toCents } from '@/lib/money';

// POST - Iniciar pagamento MBWay
export async function POST(request: NextRequest) {
  let providerCallStarted = false;
  let internalReferenceForReconciliation: string | null = null;
  let participationForReconciliation: string | null = null;
  let walletOperationIdentity: { scope: string; key: string; requestHash: string } | null = null;
  const updateWalletOperation = async (response: Prisma.InputJsonValue, statusCode: number) => {
    if (!walletOperationIdentity) return;
    try {
      await prisma.posOperation.updateMany({
        where: {
          scope: walletOperationIdentity.scope,
          key: walletOperationIdentity.key,
          requestHash: walletOperationIdentity.requestHash,
        },
        data: { response, statusCode },
      });
    } catch (error) {
      console.error('Falha ao actualizar idempotência do carregamento MB WAY:', error);
    }
  };
  const pendingResponse = async (message: string, transactionId?: string) => {
    const data = {
      status: 'pending',
      reconciliationRequired: true,
      message,
      ...(internalReferenceForReconciliation ? { internalReference: internalReferenceForReconciliation } : {}),
      ...(transactionId ? { transactionId } : {}),
      ...(participationForReconciliation ? { participacaoId: participationForReconciliation } : {}),
    };
    await updateWalletOperation(data, 202);
    return NextResponse.json({ success: true, data }, { status: 202 });
  };

  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const body = await request.json();
    const validation = mbwayPaymentSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Dados inválidos', details: validation.error.issues },
        { status: 400 }
      );
    }

    const { telefone, valor, descricao } = validation.data;
    const amountCents = toCents(valor);
    if (!telefone) return NextResponse.json({ error: 'Telefone é obrigatório' }, { status: 400 });

    const isCarregamento = body.tipo === 'carregamento_saldo';
    if (
      (isCarregamento && body.participacaoId) ||
      (!isCarregamento && (!body.participacaoId || body.tipo !== undefined))
    ) {
      return NextResponse.json({ error: 'Pagamento MB WAY sem associação interna válida' }, { status: 400 });
    }

    if (!isCarregamento && body.participacaoId) {
      const participation = await prisma.participacao.findUnique({
        where: { id: String(body.participacaoId) },
        select: { id: true, userId: true, jogoId: true },
      });
      if (!participation || participation.userId !== user.id) {
        return NextResponse.json({ error: 'Participação não encontrada' }, { status: 404 });
      }
      const jogo = await prisma.jogo.findUnique({ where: { id: participation.jogoId }, select: { eventoId: true } });
      const evento = jogo?.eventoId ? await prisma.evento.findUnique({ where: { id: jogo.eventoId }, select: { aldeiaId: true } }) : null;
      if (evento?.aldeiaId) {
        const aldeiaPagamento = await prisma.aldeia.findUnique({ where: { id: evento.aldeiaId }, select: { tipoPagamento: true } });
        if (aldeiaPagamento?.tipoPagamento === 'DIRETO') {
          return NextResponse.json({ error: 'Pagamento directo não configurado para esta aldeia.' }, { status: 501 });
        }
      }
    }
    if (isCarregamento) {
      if (
        !hasExactCents(valor) ||
        amountCents < 50 ||
        amountCents > 500000
      ) {
        return NextResponse.json(
          { error: 'O carregamento MB WAY deve estar entre 0,50 € e 5.000,00 €' },
          { status: 400 }
        );
      }
    }

    let telefoneNormalizado: string;
    try {
      telefoneNormalizado = normalizePhoneNumber(telefone);
    } catch {
      return NextResponse.json({ error: 'Número de telefone MB WAY inválido' }, { status: 400 });
    }

    if (isCarregamento) {
      const idempotencyKey = request.headers.get('idempotency-key')?.trim();
      if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
        return NextResponse.json({ error: 'Cabeçalho Idempotency-Key obrigatório e válido para carregamentos MB WAY' }, { status: 400 });
      }
      const scope = `wallet-mbway:${user.id}`;
      const requestHash = createHash('sha256')
        .update(JSON.stringify({ userId: user.id, amountCents, telefone: telefoneNormalizado, descricao: descricao || 'Carregamento de saldo via MB WAY' }))
        .digest('hex');
      walletOperationIdentity = { scope, key: idempotencyKey, requestHash };

      const existing = await prisma.posOperation.findUnique({
        where: { scope_key: { scope, key: idempotencyKey } },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          return NextResponse.json({ error: 'A chave de idempotência já foi utilizada com dados diferentes.' }, { status: 409 });
        }
        const stored = (existing.response || {}) as Record<string, unknown>;
        const statusCode = existing.statusCode ?? 202;
        if (statusCode >= 400) {
          return NextResponse.json({ error: stored.error || 'A operação MB WAY anterior terminou sem cobrança.' }, { status: statusCode });
        }
        return NextResponse.json({ success: true, data: stored }, { status: statusCode });
      }
    }

    // Uma configuração ausente impede qualquer cobrança externa. Como os
    // clientes criam primeiro a participação pendente, libertamos essa reserva
    // agora, mas apenas depois de validar ownership, método e montante.
    if (!isMbwayConfigured()) {
      if (!isCarregamento && body.participacaoId) {
        const pending = await prisma.participacao.findUnique({
          where: { id: String(body.participacaoId) },
          select: { id: true, jogoId: true, userId: true, metodoPagamento: true, estadoPagamento: true, referenciaPagamento: true, valorPagoCents: true },
        });
        if (!pending || pending.userId !== user.id) {
          return NextResponse.json({ error: 'Participação não encontrada' }, { status: 404 });
        }
        if (pending.metodoPagamento !== 'mbway' || pending.estadoPagamento !== 'pendente' || pending.referenciaPagamento) {
          return NextResponse.json({ error: 'A participação já não está disponível para iniciar uma cobrança' }, { status: 409 });
        }
        if (toCents(valor) !== pending.valorPagoCentsCents) {
          return NextResponse.json({ error: 'O valor não corresponde à participação' }, { status: 400 });
        }
        await cancelPaymentReservation({
          participationId: pending.id,
          userId: user.id,
          jogoId: pending.jogoId,
          metodoPagamento: 'mbway',
          reason: 'mbway_not_configured',
        });
      }
      return NextResponse.json(
        { error: 'Pagamentos MB WAY indisponíveis: configuração do fornecedor incompleta.', code: 'MBWAY_NOT_CONFIGURED' },
        { status: 503 }
      );
    }

    // A referência é criada e persistida antes da chamada externa. O webhook
    // pode, assim, reconciliar mesmo que o fornecedor responda antes da API.
    const internalReference = generateMbwayReference();
    internalReferenceForReconciliation = internalReference;
    let participacaoAssociada: { id: string; jogoId: string } | null = null;
    let carregamentoId: string | null = null;

    if (body.participacaoId) {
      const participacao = await prisma.participacao.findUnique({
        where: { id: String(body.participacaoId) },
        select: { id: true, jogoId: true, userId: true, estadoPagamento: true, valorPagoCents: true, referenciaPagamento: true },
      });
      if (!participacao || participacao.userId !== user.id) {
        return NextResponse.json({ error: 'Participação não encontrada' }, { status: 404 });
      }
      if (participacao.estadoPagamento !== 'pendente' || participacao.referenciaPagamento) {
        return NextResponse.json({ error: 'A participação já não está disponível para iniciar uma cobrança' }, { status: 409 });
      }
      if (toCents(valor) !== participacao.valorPagoCentsCents) {
        return NextResponse.json({ error: 'O valor não corresponde à participação' }, { status: 400 });
      }

      const claimed = await prisma.participacao.updateMany({
        where: {
          id: participacao.id,
          userId: user.id,
          metodoPagamento: 'mbway',
          estadoPagamento: 'pendente',
          referenciaPagamento: null,
        },
        data: {
          referenciaPagamento: internalReference,
          estadoPagamento: 'processando',
        },
      });
      if (claimed.count !== 1) {
        return NextResponse.json({ error: 'A participação já foi reclamada por outra cobrança' }, { status: 409 });
      }
      participacaoAssociada = { id: participacao.id, jogoId: participacao.jogoId };
      participationForReconciliation = participacao.id;
    }

    if (isCarregamento) {
      if (!walletOperationIdentity) throw new Error('IDEMPOTENCIA_CARREGAMENTO_MBWAY_EM_FALTA');
      try {
        const intent = await prisma.$transaction(async (tx) => {
          await tx.posOperation.create({
            data: {
              scope: walletOperationIdentity!.scope,
              key: walletOperationIdentity!.key,
              requestHash: walletOperationIdentity!.requestHash,
              response: { status: 'pending', reconciliationRequired: true, internalReference },
              statusCode: 202,
            },
          });
          return tx.transacao.create({
            data: {
              userId: user.id,
              tipo: 'carregamento_saldo',
              valorCents: toCents(valor),
              descricao: descricao || 'Carregamento de saldo via MB WAY',
              referencia: internalReference,
              metodoPagamento: 'mbway',
              estado: 'pendente',
              dadosAdicionais: {
                internalReference,
                idempotencyScope: walletOperationIdentity!.scope,
                idempotencyKey: walletOperationIdentity!.key,
                estado: 'pendente',
                telefone: telefoneNormalizado,
                createdAt: new Date().toISOString(),
              },
            },
            select: { id: true },
          });
        });
        carregamentoId = intent.id;
      } catch (error) {
        // Se outra chamada concorrente ganhou a chave única, reutilizar a
        // operação existente em vez de criar uma segunda cobrança externa.
        const existing = await prisma.posOperation.findUnique({
          where: { scope_key: { scope: walletOperationIdentity.scope, key: walletOperationIdentity.key } },
        });
        if (!existing) throw error;
        if (existing.requestHash !== walletOperationIdentity.requestHash) {
          return NextResponse.json({ error: 'A chave de idempotência já foi utilizada com dados diferentes.' }, { status: 409 });
        }
        const stored = (existing.response || {}) as Record<string, unknown>;
        const statusCode = existing.statusCode ?? 202;
        if (statusCode >= 400) {
          return NextResponse.json({ error: stored.error || 'A operação MB WAY anterior terminou sem cobrança.' }, { status: statusCode });
        }
        return NextResponse.json({ success: true, data: stored }, { status: statusCode });
      }
    }

    const markTopupFailed = async (reason: string): Promise<'failed' | 'completed' | 'unknown'> => {
      if (!carregamentoId) return 'unknown';
      try {
        const current = await prisma.transacao.findUnique({
          where: { id: carregamentoId },
          select: { estado: true, dadosAdicionais: true },
        });
        if (current?.estado === 'concluido') return 'completed';
        if (current?.estado === 'falhou') return 'failed';

        const dados = (current?.dadosAdicionais || {}) as Record<string, unknown>;
        const updated = await prisma.transacao.updateMany({
          where: { id: carregamentoId, estado: { in: ['pendente', 'processando', 'pendente_confirmacao'] } },
          data: {
            estado: 'falhou',
            dadosAdicionais: {
              ...dados,
              estado: 'falhou',
              failureReason: reason,
              failedAt: new Date().toISOString(),
            },
          },
        });
        if (updated.count === 1) return 'failed';

        const latest = await prisma.transacao.findUnique({
          where: { id: carregamentoId },
          select: { estado: true },
        });
        if (latest?.estado === 'concluido') return 'completed';
        if (latest?.estado === 'falhou') return 'failed';
        return 'unknown';
      } catch (error) {
        console.error('Falha ao fechar intenção interna de carregamento MB WAY:', error);
        return 'unknown';
      }
    };

    let result: Awaited<ReturnType<typeof initiatePayment>>;
    try {
      providerCallStarted = true;
      result = await initiatePayment(
        telefoneNormalizado,
        valor,
        descricao || 'Pagamento Aldeias Games',
        `${process.env.NEXT_PUBLIC_BASE_URL}/api/mbway/webhook`,
        internalReference
      );
    } catch (initiationError) {
      // Timeout/erro de rede não prova que o fornecedor rejeitou a cobrança.
      // Mantemos a reserva e a intenção pendentes para reconciliação pelo
      // callback; libertar stock aqui poderia deixar uma cobrança sem prémio.
      console.error('P0: resultado da iniciação MB WAY desconhecido; operação mantida para reconciliação', {
        userId: user.id,
        internalReference,
        participacaoId: participacaoAssociada?.id ?? null,
        carregamentoId,
        error: initiationError,
      });
      return pendingResponse('Não foi possível confirmar a resposta do MB WAY. A operação ficou pendente para reconciliação.');
    }

    if (!result.success) {
      if (participacaoAssociada) {
        const current = await prisma.participacao.findUnique({
          where: { id: participacaoAssociada.id },
          select: { estadoPagamento: true },
        });
        if (current?.estadoPagamento === 'concluido') {
          return NextResponse.json({ success: true, data: { status: 'completed', message: 'Pagamento confirmado pelo fornecedor.' } });
        }
        await cancelPaymentReservation({
          participationId: participacaoAssociada.id,
          userId: user.id,
          jogoId: participacaoAssociada.jogoId,
          metodoPagamento: 'mbway',
          reason: 'mbway_provider_rejected',
        });
      }
      if (carregamentoId) {
        const current = await prisma.transacao.findUnique({ where: { id: carregamentoId }, select: { estado: true } });
        if (current?.estado === 'concluido') {
          return NextResponse.json({ success: true, data: { status: 'completed', message: 'Carregamento confirmado pelo fornecedor.' } });
        }
        const topupOutcome = await markTopupFailed('mbway_provider_rejected');
        if (topupOutcome === 'completed') {
          return NextResponse.json({ success: true, data: { status: 'completed', message: 'Carregamento confirmado pelo fornecedor.' } });
        }
        if (topupOutcome === 'unknown') {
          return pendingResponse('O fornecedor rejeitou o pedido, mas o estado interno ainda exige reconciliação.');
        }
      }
      const errorMessage = result.message || 'Erro ao iniciar pagamento MB WAY';
      await updateWalletOperation({ status: 'failed', error: errorMessage }, 400);
      return NextResponse.json({ error: errorMessage }, { status: 400 });
    }

    if (!result.transactionId) {
      console.error('P0: fornecedor MB WAY aceitou o pedido sem devolver transactionId; a intenção interna fica disponível para reconciliação pela referência', {
        userId: user.id,
        internalReference,
        participacaoId: participacaoAssociada?.id ?? null,
        carregamentoId,
      });
      return pendingResponse('O fornecedor não devolveu uma referência de transação; operação em reconciliação.');
    }

    if (participacaoAssociada) {
      const linked = await prisma.participacao.updateMany({
        where: {
          id: participacaoAssociada.id,
          userId: user.id,
          metodoPagamento: 'mbway',
          referenciaPagamento: internalReference,
          estadoPagamento: 'processando',
        },
        data: { referenciaPagamento: result.transactionId },
      });

      if (linked.count === 0) {
        const current = await prisma.participacao.findUnique({
          where: { id: participacaoAssociada.id },
          select: { referenciaPagamento: true, estadoPagamento: true },
        });
        if (current?.estadoPagamento === 'concluido') {
          // O webhook chegou primeiro e confirmou a operação pela referência interna.
        } else if (current?.estadoPagamento === 'falhou') {
          await prisma.participacao.updateMany({
            where: { id: participacaoAssociada.id, referenciaPagamento: internalReference, estadoPagamento: 'falhou' },
            data: { referenciaPagamento: result.transactionId },
          });
          return NextResponse.json({ error: 'O fornecedor rejeitou a cobrança MB WAY' }, { status: 409 });
        } else {
          const externallyCancelled = await cancelPayment(result.transactionId);
          if (externallyCancelled) {
            await cancelPaymentReservation({
              participationId: participacaoAssociada.id,
              userId: user.id,
              jogoId: participacaoAssociada.jogoId,
              metodoPagamento: 'mbway',
              reason: 'mbway_internal_association_failed',
            });
            return NextResponse.json(
              { error: 'A cobrança externa foi cancelada e a reserva libertada.', code: 'MBWAY_PAYMENT_CANCELLED' },
              { status: 409 }
            );
          }
          console.error('P0: cobrança MB WAY iniciada sem associação interna confirmada', {
            transactionId: result.transactionId,
            internalReference,
            participacaoId: participacaoAssociada.id,
          });
          return pendingResponse('A cobrança foi iniciada, mas a associação interna exige reconciliação.', result.transactionId);
        }
      }
    }

    // Não assumir que o fornecedor preservou a referência enviada. Sem eco
    // exacto, a associação só pode ser considerada provisória: manter a reserva
    // e exigir reconciliação, em vez de devolver um sucesso operacional normal.
    const providerReferenceMatches = result.reference === internalReference;

    if (carregamentoId) {
      const linked = await prisma.transacao.updateMany({
        where: {
          id: carregamentoId,
          referencia: internalReference,
          estado: 'pendente',
        },
        data: {
          referencia: result.transactionId,
          dadosAdicionais: {
            internalReference,
            providerReference: result.reference || internalReference,
            transactionId: result.transactionId,
            estado: 'pendente',
            telefone: telefoneNormalizado,
            createdAt: new Date().toISOString(),
          },
        },
      });

      if (linked.count === 0) {
        const current = await prisma.transacao.findUnique({
          where: { id: carregamentoId },
          select: { estado: true },
        });
        if (current?.estado === 'concluido') {
          // O webhook chegou primeiro e concluiu o carregamento.
        } else if (current?.estado === 'falhou') {
          return NextResponse.json({ error: 'O fornecedor rejeitou o carregamento MB WAY' }, { status: 409 });
        } else {
          const externallyCancelled = await cancelPayment(result.transactionId);
          if (externallyCancelled) {
            const topupOutcome = await markTopupFailed('mbway_internal_association_failed');
            if (topupOutcome === 'completed') {
              return NextResponse.json({ success: true, data: { status: 'completed', message: 'Carregamento confirmado pelo fornecedor.' } });
            }
            if (topupOutcome === 'unknown') {
              return pendingResponse('O cancelamento externo foi aceite, mas o estado interno exige reconciliação.', result.transactionId);
            }
            const errorMessage = 'A cobrança externa foi cancelada e o carregamento fechado.';
            await updateWalletOperation({ status: 'failed', error: errorMessage }, 409);
            return NextResponse.json(
              { error: errorMessage, code: 'MBWAY_PAYMENT_CANCELLED' },
              { status: 409 }
            );
          }
          console.error('P0: cobrança MB WAY de carregamento sem associação interna confirmada', {
            transactionId: result.transactionId,
            internalReference,
            carregamentoId,
          });
          return pendingResponse('A cobrança foi iniciada, mas a associação interna exige reconciliação.', result.transactionId);
        }
      }
    }

    if (!providerReferenceMatches) {
      console.error('P0: fornecedor MB WAY não confirmou a referência interna enviada; operação mantida para reconciliação', {
        internalReference,
        providerReference: result.reference ?? null,
        transactionId: result.transactionId,
        participacaoId: participacaoAssociada?.id ?? null,
        carregamentoId,
      });
      return pendingResponse('O fornecedor não confirmou a referência interna. A cobrança permanece pendente para reconciliação.', result.transactionId);
    }

    const successData = {
      transactionId: result.transactionId,
      reference: result.reference || internalReference,
      status: result.status,
      message: result.message,
    };
    await updateWalletOperation(successData, 200);
    return NextResponse.json({ success: true, data: successData });
  } catch (error) {
    console.error('Erro no pagamento MB WAY:', error);
    if (providerCallStarted) {
      return pendingResponse('A resposta do fornecedor é incerta. A operação permanece pendente para reconciliação.');
    }
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

// GET - Verificar estado do pagamento
export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json(
        { error: 'Não autorizado' },
        { status: 401 }
      );
    }

    const url = new URL(request.url);
    const transactionId = url.searchParams.get('transactionId');

    if (!transactionId) {
      return NextResponse.json(
        { error: 'Transaction ID é obrigatório' },
        { status: 400 }
      );
    }

    // A referência MBWay não é uma credencial de acesso. Confirmar que a
    // transação pertence ao utilizador antes de consultar o fornecedor.
    const [participacao, carregamento] = await Promise.all([
      prisma.participacao.findFirst({
        where: { referenciaPagamento: transactionId, metodoPagamento: 'mbway' },
        select: { id: true, userId: true, estadoPagamento: true },
      }),
      prisma.transacao.findFirst({
        where: { referencia: transactionId, tipo: 'carregamento_saldo', metodoPagamento: 'mbway' },
        select: { userId: true },
      }),
    ]);

    // Uma referência deve identificar exactamente um registo interno.
    // Se existir simultaneamente como participação e carregamento, não revelar
    // o estado externo: o webhook também rejeita esta associação ambígua.
    if (participacao && carregamento) {
      return NextResponse.json({ error: 'Transação não encontrada' }, { status: 404 });
    }

    const ownerId = participacao?.userId ?? carregamento?.userId;
    if (!ownerId || ownerId !== user.id) {
      return NextResponse.json({ error: 'Transação não encontrada' }, { status: 404 });
    }

    const status = await checkPaymentStatus(transactionId);

    if (!status) {
      return NextResponse.json(
        { error: 'Transação não encontrada' },
        { status: 404 }
      );
    }

    // Consulta read-only: só o webhook assinado confirma a operação financeira.

    return NextResponse.json({
      success: true,
      data: status,
    });
  } catch (error) {
    console.error('Erro ao verificar pagamento MBWay:', error);
    return NextResponse.json(
      { error: 'Erro interno do servidor' },
      { status: 500 }
    );
  }
}
