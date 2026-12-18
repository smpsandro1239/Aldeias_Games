import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { checkRateLimit as checkPersistentRateLimit, rateLimitConfigs, getClientIdentifier, createRateLimitResponse } from '@/lib/rate-limit';

type ClaimType = 'carteira' | 'cofre' | 'jogar_novamente' | 'pagar_cliente';

const ROLES_WITH_CASHBOX = ['vendedor', 'aldeia_admin', 'super_admin'];

export async function POST(
  request: NextRequest,
  context: { params: Promise<{id: string}> }
) {
  // Contexto mínimo para auditoria persistente de falhas após a participação ser identificada.
  let auditUserId: string | undefined;
  let auditParticipacaoId: string | undefined;
  let auditClaimType: ClaimType = 'carteira';
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json(
        { error: 'Não autorizado. Faça login.' },
        { status: 401 }
      );
    }

    auditUserId = user.id;
    const { id } = await context.params;

    const rawBody = await request.text();
    let body: unknown = {};
    if (rawBody.trim().length > 0) {
      try {
        body = JSON.parse(rawBody) as unknown;
      } catch {
        return NextResponse.json(
          { error: 'Corpo do pedido inválido' },
          { status: 400 }
        );
      }
    }

    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'Corpo do pedido inválido' },
        { status: 400 }
      );
    }

    let claimType: ClaimType = 'carteira';
    const requestedClaimType = (body as Record<string, unknown>).claimType;
    if (requestedClaimType !== undefined) {
      const allowedClaimTypes: readonly ClaimType[] = [
        'carteira',
        'cofre',
        'jogar_novamente',
        'pagar_cliente',
      ];
      if (
        typeof requestedClaimType !== 'string' ||
        !allowedClaimTypes.includes(requestedClaimType as ClaimType)
      ) {
        return NextResponse.json(
          { error: 'Tipo de reclamação inválido' },
          { status: 400 }
        );
      }
      claimType = requestedClaimType as ClaimType;
    }

    auditClaimType = claimType;

    const rateLimit = await checkPersistentRateLimit(
      `claim-premio:${getClientIdentifier(request)}:${user.id}`,
      rateLimitConfigs.claimPremio,
    );
    if (!rateLimit.allowed) return createRateLimitResponse(rateLimit.resetTime);

    const participacao = await prisma.participacao.findUnique({
      where: { id },
      include: {
        jogo: {
          select: {
            id: true,
            nome: true,
            tipo: true,
            configuracao: true,
            evento: {
              select: {
                aldeiaId: true,
              },
            },
          },
        },
      },
    });

    if (!participacao) {
      return NextResponse.json(
        { error: 'Participação não encontrada' },
        { status: 404 }
      );
    }

    auditParticipacaoId = participacao.id;
    const isNonRegularUser = ROLES_WITH_CASHBOX.includes(user.role);
    // Email é uma alternativa de titularidade apenas para o jogador final,
    // e só quando a conta tem o endereço confirmado. Operadores não podem
    // usar o email preenchido na venda como prova de propriedade do bilhete.
    const emailMatch =
      !isNonRegularUser &&
      user.emailVerificado === true &&
      participacao.emailCliente === user.email;

    if (participacao.userId !== user.id && !emailMatch) {
      return NextResponse.json(
        { error: 'Não autorizado' },
        { status: 403 }
      );
    }

    if (participacao.jogo.tipo !== 'raspadinha') {
      return NextResponse.json(
        { error: 'Este endpoint é apenas para raspadinhas' },
        { status: 400 }
      );
    }

    if (participacao.estadoPagamento !== 'concluido') {
      return NextResponse.json(
        { error: 'O pagamento da raspadinha tem de estar concluído antes de reclamar o prémio.' },
        { status: 409 }
      );
    }

    if (!participacao.revelado) {
      return NextResponse.json(
        { error: 'O jogador tem de revelar a raspadinha antes de reclamar o prémio.' },
        { status: 409 }
      );
    }

    if (claimType === 'carteira' && isNonRegularUser && participacao.userId !== user.id) {
      return NextResponse.json(
        { error: 'Utilizadores com perfil de vendedor/administrador não podem reclamar prémios para a carteira. Use "cofre", "jogar_novamente" ou "pagar_cliente".' },
        { status: 400 }
      );
    }

    if (claimType !== 'carteira' && !isNonRegularUser) {
      return NextResponse.json(
        { error: 'Apenas vendedores e administradores podem usar esta opção de reclamação.' },
        { status: 400 }
      );
    }

    // Qualquer reclamação iniciada por um operador tem de permanecer no seu tenant.
    // Isto inclui "jogar_novamente", que credita a carteira do operador.
    if (
      isNonRegularUser &&
      user.role !== 'super_admin' &&
      (!user.aldeiaId || participacao.jogo.evento?.aldeiaId !== user.aldeiaId)
    ) {
      return NextResponse.json(
        { error: 'Esta participação pertence a outra aldeia' },
        { status: 403 }
      );
    }

    // O cofre é sempre um destino de uma aldeia concreta, mesmo para super-admin.
    // Um perfil global sem aldeia de destino não pode marcar o prémio como entregue.
    if (
      claimType === 'cofre' &&
      (!user.aldeiaId || participacao.jogo.evento?.aldeiaId !== user.aldeiaId)
    ) {
      return NextResponse.json(
        { error: 'Seleccione uma conta de operador da mesma aldeia para entregar o prémio ao cofre.' },
        { status: 403 }
      );
    }

    // Revalidar ownership/tenant no próprio UPDATE evita TOCTOU entre a leitura
    // de autorização e a mutação financeira dentro da transacção.
    const enforceTenantAtClaim =
      isNonRegularUser && (user.role !== 'super_admin' || claimType === 'cofre');
    const ownershipWhere: Prisma.ParticipacaoWhereInput =
      participacao.userId === user.id
        ? { userId: user.id }
        : { emailCliente: user.email };
    const claimWhere: Prisma.ParticipacaoWhereInput = {
      id: participacao.id,
      estadoPagamento: 'concluido',
      premioEntregue: false,
      ...ownershipWhere,
      ...(enforceTenantAtClaim
        ? { jogo: { is: { evento: { is: { aldeiaId: user.aldeiaId as string } } } } }
        : {}),
    };

    let dados: Record<string, unknown>;
    try {
      dados = typeof participacao.dadosParticipacao === 'string'
        ? JSON.parse(participacao.dadosParticipacao)
        : participacao.dadosParticipacao;
    } catch {
      return NextResponse.json(
        { error: 'Dados da participação inválidos' },
        { status: 500 }
      );
    }

    const grid = dados?.grid;
    let winningPrize: Record<string, unknown> | null = null;

    if (grid && Array.isArray(grid) && grid.length === 9) {
      const counts = new Map<string, { count: number; prize: Record<string, unknown> }>();
      for (const prize of grid) {
        const key = prize.nome as string;
        const existing = counts.get(key);
        if (existing) {
          existing.count++;
        } else {
          counts.set(key, { count: 1, prize });
        }
      }

      for (const [, data] of counts) {
        if (data.count >= 3 && ((data.prize.valorDinheiroAlternativeCents as number) || 0) > 0) {
          winningPrize = data.prize;
          break;
        }
      }
    } else if (dados?.hasWin && dados?.winningPrize) {
      winningPrize = dados.winningPrize as Record<string, unknown>;
    } else if (participacao.resultadoRaspe && participacao.resultadoRaspe !== 'sem_premio') {
      const config = typeof participacao.jogo.configuracao === 'string'
        ? JSON.parse(participacao.jogo.configuracao)
        : participacao.jogo.configuracao;
      const premios = config?.premios || [];
      winningPrize = premios.find((p: Record<string, unknown>) => p.nome === participacao.resultadoRaspe) || null;
    }

    if (!winningPrize) {
      return NextResponse.json(
        { success: false, reason: 'no_win' },
        { status: 400 }
      );
    }

    // O campo já está em cêntimos; não voltar a aplicar toCents (×100).
    const prizeAmount = (winningPrize.valorDinheiroAlternativeCents as number) || 0;
    const prizeAmountEuros = prizeAmount / 100;

    if (participacao.premioEntregue) {
      return NextResponse.json(
        { error: 'Este prémio já foi reclamado e entregue.', alreadyClaimed: true },
        { status: 400 }
      );
    }

    const ip = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown';

    if (claimType === 'cofre') {
      const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        // O dinheiro fica na caixa do vendedor até o admin confirmar o depósito
        // (a confirmação é que desconta a caixa e credita o cofre) — evita débito duplo.
        const pedido = await tx.pedidoDepositoCofre.create({
          data: {
            vendedorId: user.id,
            aldeiaId: user.aldeiaId as string,
            valorCents: prizeAmount,
            descricao: `Prémio raspadinha: ${winningPrize.nome}`,
            criadoPorId: user.id,
          },
        });
        const pedidoId = pedido.id;

        const claiming = await tx.participacao.updateMany({
          where: claimWhere,
          data: {
            premioEntregue: true,
            ganhador: true,
          },
        });
        if (claiming.count === 0) throw new Error('PREMIO_JA_RECLAMADO');

        await tx.alteracaoParticipacao.create({
          data: {
            participacaoId: participacao.id,
            userId: user.id,
            tipoAlteracao: 'claim_cofre',
            dadosAnteriores: JSON.stringify({ premioEntregue: false, ganhador: false }),
            motivo: `Prémio "${winningPrize.nome}" no valor de ${prizeAmountEuros.toFixed(2)}€ entregue ao cofre (depósito pendente de confirmação)`,
            ip,
          },
        });

        const currentCashbox = await tx.vendedorCashbox.findUnique({
          where: { userId: user.id },
          select: { saldoCents: true },
        });

        return {
          creditedAmount: 0,
          cashboxSaldo: currentCashbox?.saldoCents || 0,
          pedidoId,
        };
      });

      try {
        await prisma.notificacao.create({
          data: {
            userId: user.id,
            tipo: 'deposito_criado',
            titulo: 'Prémio entregue ao cofre',
            mensagem: `O teu prémio "${winningPrize.nome}" no valor de ${prizeAmountEuros.toFixed(2)}€ foi entregue ao cofre da aldeia.`,
            lida: false,
          },
        });

        const admins = await prisma.user.findMany({
          where: { aldeiaId: user.aldeiaId, role: { in: ['aldeia_admin', 'super_admin'] } },
          select: { id: true },
        });

        if (admins.length > 0) {
          await prisma.notificacao.createMany({
            data: admins.map((admin) => ({
              userId: admin.id,
              tipo: 'deposito_criado' as const,
              titulo: 'Prémio entregue ao cofre',
              mensagem: `${user.nome} entregou ${prizeAmountEuros.toFixed(2)}€ ao cofre (prémio: ${winningPrize.nome}).`,
              lida: false,
            })),
          });
        }
      } catch (notificationError) {
        console.error('[ClaimPremio] Erro ao criar notificação (pós-commit):', notificationError);
      }

      return NextResponse.json({
        success: true,
        creditedAmount: 0,
        cashboxSaldo: result.cashboxSaldo,
        pedidoDepositoId: result.pedidoId,
        prizeName: winningPrize.nome,
        claimType: 'cofre',
      });
    }

    if (claimType === 'jogar_novamente') {
      const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const updatedUser = await tx.user.update({
          where: { id: user.id },
          data: { saldoCents: { increment: prizeAmount } },
          select: { saldoCents: true },
        });

        await tx.transacao.create({
          data: {
            userId: user.id,
            valorCents: prizeAmount,
            tipo: 'premio_dinheiro',
            descricao: `Prémio raspadinha (jogar novamente): ${winningPrize.nome}`,
            referencia: participacao.id,
          },
        });

        const claiming = await tx.participacao.updateMany({
          where: claimWhere,
          data: {
            premioEntregue: true,
            ganhador: true,
          },
        });
        if (claiming.count === 0) throw new Error('PREMIO_JA_RECLAMADO');

        await tx.alteracaoParticipacao.create({
          data: {
            participacaoId: participacao.id,
            userId: user.id,
            tipoAlteracao: 'claim_jogar_novamente',
            dadosAnteriores: JSON.stringify({ premioEntregue: false, ganhador: false }),
            motivo: `Prémio "${winningPrize.nome}" no valor de ${prizeAmountEuros.toFixed(2)}€ convertido em crédito para jogar novamente`,
            ip,
          },
        });

        return { creditedAmount: prizeAmount, newSaldo: updatedUser.saldoCents };
      });

      try {
        await prisma.notificacao.create({
          data: {
            userId: user.id,
            tipo: 'premio',
            titulo: 'Prémio convertido em crédito',
            mensagem: `O teu prémio "${winningPrize.nome}" no valor de ${prizeAmountEuros.toFixed(2)}€ foi adicionado ao teu saldo para jogar novamente.`,
            lida: false,
          },
        });
      } catch (notificationError) {
        console.error('[ClaimPremio] Erro ao criar notificação (pós-commit):', notificationError);
      }

      return NextResponse.json({
        success: true,
        creditedAmount: result.creditedAmount,
        newSaldo: result.newSaldo,
        prizeName: winningPrize.nome,
        claimType: 'jogar_novamente',
      });
    }

    if (claimType === 'pagar_cliente') {
      const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const cashbox = await tx.vendedorCashbox.findUnique({
          where: { userId: user.id },
        });

        if (!cashbox || cashbox.saldoCents < prizeAmount) {
          throw new Error('CAIXA_INSUFICIENTE');
        }

        await tx.vendedorCashbox.update({
          where: { userId: user.id },
          data: { saldoCents: { decrement: prizeAmount } },
        });

        await tx.vendedorCashboxTransaction.create({
          data: {
            cashboxId: cashbox.id,
            tipo: 'PAGO_AO_JOGADOR',
            valorCents: -prizeAmount,
            descricao: `Prémio pago ao cliente: ${winningPrize.nome}`,
            referencia: participacao.id,
            criadoPorId: user.id,
          },
        });

        const claiming = await tx.participacao.updateMany({
          where: claimWhere,
          data: {
            premioEntregue: true,
            ganhador: true,
          },
        });
        if (claiming.count === 0) throw new Error('PREMIO_JA_RECLAMADO');

        await tx.alteracaoParticipacao.create({
          data: {
            participacaoId: participacao.id,
            userId: user.id,
            tipoAlteracao: 'claim_pagar_cliente',
            dadosAnteriores: JSON.stringify({ premioEntregue: false, ganhador: false }),
            motivo: `Prémio "${winningPrize.nome}" no valor de ${prizeAmountEuros.toFixed(2)}€ pago ao cliente em dinheiro`,
            ip,
          },
        });

        const updatedCashbox = await tx.vendedorCashbox.findUnique({
          where: { userId: user.id },
          select: { saldoCents: true },
        });

        return {
          cashboxSaldo: updatedCashbox?.saldoCents || 0,
        };
      });

      try {
        await prisma.notificacao.create({
          data: {
            userId: user.id,
            tipo: 'premio',
            titulo: 'Prémio pago ao cliente',
            mensagem: `Registaste o pagamento de ${prizeAmountEuros.toFixed(2)}€ ao cliente pelo prémio "${winningPrize.nome}". Valor descontado da tua caixa.`,
            lida: false,
          },
        });
      } catch (notificationError) {
        console.error('[ClaimPremio] Erro ao criar notificação (pós-commit):', notificationError);
      }

      return NextResponse.json({
        success: true,
        creditedAmount: 0,
        cashboxSaldo: result.cashboxSaldo,
        prizeName: winningPrize.nome,
        claimType: 'pagar_cliente',
      });
    }

    const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: { saldoCents: { increment: prizeAmount } },
        select: { saldoCents: true },
      });

      await tx.transacao.create({
        data: {
          userId: user.id,
          valorCents: prizeAmount,
          tipo: 'premio_dinheiro',
          descricao: `Prémio raspadinha: ${winningPrize.nome}`,
          referencia: participacao.id,
        },
      });

      const claiming = await tx.participacao.updateMany({
        where: claimWhere,
        data: {
          premioEntregue: true,
          ganhador: true,
        },
      });
      if (claiming.count === 0) throw new Error('PREMIO_JA_RECLAMADO');

      await tx.alteracaoParticipacao.create({
        data: {
          participacaoId: participacao.id,
          userId: user.id,
          tipoAlteracao: 'claim',
          dadosAnteriores: JSON.stringify({ premioEntregue: false, ganhador: false }),
          motivo: `Prémio "${winningPrize.nome}" no valor de ${prizeAmountEuros.toFixed(2)}€ creditado na carteira`,
          ip,
        },
      });

      return { creditedAmount: prizeAmount, newSaldo: updatedUser.saldoCents };
    });

    try {
      await prisma.notificacao.create({
        data: {
          userId: user.id,
          tipo: 'premio',
          titulo: 'Prémio reclamado',
          mensagem: `O teu prémio "${winningPrize.nome}" no valor de ${prizeAmountEuros.toFixed(2)}€ foi creditado na tua conta.`,
          lida: false,
        },
      });
    } catch (notificationError) {
      console.error('[ClaimPremio] Erro ao criar notificação (pós-commit):', notificationError);
    }

    return NextResponse.json({
      success: true,
      creditedAmount: result.creditedAmount,
      newSaldo: result.newSaldo,
      prizeName: winningPrize.nome,
      claimType: 'carteira',
    });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Erro ao reclamar prémio:', error);

    // Registo best-effort fora da transacção revertida: não altera o resultado
    // financeiro nem mascara a resposta original se o próprio AuditLog falhar.
    if (auditUserId && auditParticipacaoId) {
      try {
        await prisma.auditLog.create({
          data: {
            action: 'CLAIM_PREMIO_FALHADO',
            resource: 'participacao',
            resourceId: auditParticipacaoId,
            userId: auditUserId,
            metadata: {
              tipo: auditClaimType,
              erro: error.message.slice(0, 1000),
              timestamp: new Date().toISOString(),
            },
          },
        });
      } catch (auditErr) {
        console.error('Falha ao registar AuditLog de claim falhado:', auditErr);
      }
    }

    if (error.message === 'CAIXA_INSUFICIENTE') {
      return NextResponse.json(
        { error: 'Saldo insuficiente na caixa para entregar este prémio ao cofre.' },
        { status: 400 }
      );
    }

    if (error.message === 'PREMIO_JA_RECLAMADO') {
      return NextResponse.json(
        { error: 'Este prémio já foi reclamado e entregue.', alreadyClaimed: true },
        { status: 400 }
      );
    }

    if ((err instanceof Error && 'code' in err) && (err as { code: string }).code === 'P2025') {
      return NextResponse.json(
        { error: 'Participação não encontrada' },
        { status: 404 }
      );
    }
    
    return NextResponse.json(
      { error: 'Erro interno do servidor' },
      { status: 500 }
    );
  }
}
