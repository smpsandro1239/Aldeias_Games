import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import crypto from 'crypto';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(user.id, 'MANAGE_USERS');
    if (denied) return denied;

    const url = new URL(request.url);
    const estado = url.searchParams.get('estado');
    const userId = url.searchParams.get('userId');

    const where: Record<string, unknown> = {};
    if (estado) where.estado = estado;
    if (userId) where.userId = userId;

    const pedidos = await prisma.direitoEsquecimento.findMany({
      where,
      include: {
        user: {
          select: { id: true, email: true, nome: true }
        }
      },
      orderBy: { solicitadoEm: 'desc' },
    });

    return NextResponse.json({
      success: true,
      data: pedidos,
    });
  } catch (error) {
    console.error('Erro ao listar pedidos:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    
    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    // A leitura e a criação pertencem à mesma transacção serializável.
    // Em PostgreSQL, conflitos SSI entre pedidos concorrentes abortam uma das transacções.
    let pedido;
    try {
      pedido = await prisma.$transaction(async (tx) => {
        const pedidoExistente = await tx.direitoEsquecimento.findFirst({
          where: { userId: user.id, estado: 'pendente' },
          select: { id: true },
        });
        if (pedidoExistente) return null;

        return tx.direitoEsquecimento.create({
          data: { userId: user.id, estado: 'pendente' },
        });
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
      if (code === 'P2002' || code === 'P2034') {
        return NextResponse.json({ error: 'Já existe um pedido pendente' }, { status: 409 });
      }
      throw error;
    }

    if (!pedido) {
      return NextResponse.json({ error: 'Já existe um pedido pendente' }, { status: 409 });
    }

    return NextResponse.json({
      success: true,
      message: 'Pedido de direito ao esquecimento registado. Seremos contactados em breve.',
      data: pedido,
    });
  } catch (error) {
    console.error('Erro ao criar pedido:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(user.id, 'MANAGE_USERS');
    if (denied) return denied;

    const body = await request.json();
    const { pedidoId, acao, notas } = body;

    if (!pedidoId || !acao) {
      return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
    }

    if (acao === 'processar') {
      const pedido = await prisma.direitoEsquecimento.findUnique({
        where: { id: pedidoId },
        select: { id: true, userId: true, estado: true },
      });
      if (!pedido) {
        return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
      }
      if (pedido.estado !== 'pendente') {
        return NextResponse.json({ error: 'O pedido já foi processado ou não está pendente' }, { status: 409 });
      }

      const targetUser = await prisma.user.findUnique({
        where: { id: pedido.userId },
        select: { id: true, saldoCents: true, deletedAt: true },
      });
      if (!targetUser || targetUser.deletedAt) {
        return NextResponse.json({ error: 'A conta já não está activa' }, { status: 409 });
      }

      const [cashbox, participacoesPendentes, premiosPorEntregar, carregamentosPendentes, depositosPendentes, movimentosCofrePendentes] = await Promise.all([
        prisma.vendedorCashbox.findUnique({
          where: { userId: targetUser.id },
          select: { saldoCents: true },
        }),
        prisma.participacao.count({
          where: {
            OR: [{ userId: targetUser.id }, { vendedorId: targetUser.id }],
            estadoPagamento: { in: ['pendente', 'processando'] },
          },
        }),
        prisma.participacao.count({
          where: { userId: targetUser.id, ganhador: true, premioEntregue: false },
        }),
        prisma.pedidoCarregamento.count({
          where: {
            OR: [{ userId: targetUser.id }, { vendedorId: targetUser.id }],
            estado: { in: ['pendente', 'aguardar_autorizacao'] },
          },
        }),
        prisma.pedidoDepositoCofre.count({
          where: { OR: [{ vendedorId: targetUser.id }, { criadoPorId: targetUser.id }], estado: 'pendente' },
        }),
        prisma.vaultTransaction.count({
          where: { criadoPorId: targetUser.id, estado: 'pendente' },
        }),
      ]);

      const saldoWallet = Math.abs(targetUser.saldoCents || 0);
      const saldoCashbox = Math.abs(cashbox?.saldoCents || 0);
      if (
        saldoWallet > 0.0001 ||
        saldoCashbox > 0.0001 ||
        participacoesPendentes > 0 ||
        premiosPorEntregar > 0 ||
        carregamentosPendentes > 0 ||
        depositosPendentes > 0 ||
        movimentosCofrePendentes > 0
      ) {
        return NextResponse.json({
          error: 'O pedido não pode ser concluído enquanto existirem valores ou operações financeiras por regularizar.',
          details: {
            saldoWallet,
            saldoCashbox,
            participacoesPendentes,
            premiosPorEntregar,
            carregamentosPendentes,
            depositosPendentes,
            movimentosCofrePendentes,
          },
        }, { status: 409 });
      }

      const now = new Date();
      const emailAnonimo = `deleted_${Date.now()}_${targetUser.id.substring(0, 8)}@deleted.local`;
      let conflito = false;
      let bloqueio: Record<string, unknown> | null = null;

      await prisma.$transaction(async (tx) => {
        // Revalidar toda a elegibilidade dentro da transacção serializável.
        // Evita que uma venda, crédito, levantamento ou prémio concorrente passe
        // entre a verificação inicial e a anonimização.
        const utilizadorActual = await tx.user.findUnique({
          where: { id: targetUser.id },
          select: { id: true, saldoCents: true, deletedAt: true },
        });
        if (!utilizadorActual || utilizadorActual.deletedAt) {
          bloqueio = { error: 'A conta já não está activa' };
          return;
        }

        const [cashboxActual, participacoesPendentesActual, premiosPorEntregarActual, carregamentosPendentesActual, depositosPendentesActual, movimentosCofrePendentesActual] = await Promise.all([
          tx.vendedorCashbox.findUnique({ where: { userId: targetUser.id }, select: { saldoCents: true } }),
          tx.participacao.count({
            where: {
              OR: [{ userId: targetUser.id }, { vendedorId: targetUser.id }],
              estadoPagamento: { in: ['pendente', 'processando'] },
            },
          }),
          tx.participacao.count({ where: { userId: targetUser.id, ganhador: true, premioEntregue: false } }),
          tx.pedidoCarregamento.count({
            where: {
              OR: [{ userId: targetUser.id }, { vendedorId: targetUser.id }],
              estado: { in: ['pendente', 'aguardar_autorizacao'] },
            },
          }),
          tx.pedidoDepositoCofre.count({ where: { OR: [{ vendedorId: targetUser.id }, { criadoPorId: targetUser.id }], estado: 'pendente' } }),
          tx.vaultTransaction.count({ where: { criadoPorId: targetUser.id, estado: 'pendente' } }),
        ]);

        const saldosActuais = {
          saldoWallet: Math.abs(utilizadorActual.saldoCents || 0),
          saldoCashbox: Math.abs(cashboxActual?.saldoCents || 0),
          participacoesPendentes: participacoesPendentesActual,
          premiosPorEntregar: premiosPorEntregarActual,
          carregamentosPendentes: carregamentosPendentesActual,
          depositosPendentes: depositosPendentesActual,
          movimentosCofrePendentes: movimentosCofrePendentesActual,
        };
        if (
          saldosActuais.saldoWallet > 0.0001 ||
          saldosActuais.saldoCashbox > 0.0001 ||
          saldosActuais.participacoesPendentes > 0 ||
          saldosActuais.premiosPorEntregar > 0 ||
          saldosActuais.carregamentosPendentes > 0 ||
          saldosActuais.depositosPendentes > 0 ||
          saldosActuais.movimentosCofrePendentes > 0
        ) {
          bloqueio = saldosActuais;
          return;
        }

        const claim = await tx.direitoEsquecimento.updateMany({
          where: { id: pedidoId, estado: 'pendente' },
          data: { estado: 'processado', processadoEm: now, notas },
        });
        if (claim.count !== 1) {
          conflito = true;
          return;
        }

        // Apagar dados de sessão e preferências que não fazem parte do ledger.
        await tx.pushSubscription.deleteMany({ where: { userId: targetUser.id } });
        await tx.notificacao.deleteMany({ where: { userId: targetUser.id } });
        await tx.consentimento.deleteMany({ where: { userId: targetUser.id } });
        await tx.userPermission.deleteMany({ where: { userId: targetUser.id } });
        await tx.twoFactorAuth.deleteMany({ where: { userId: targetUser.id } });
        await tx.logAcesso.deleteMany({ where: { userId: targetUser.id } });
        await tx.refreshToken.deleteMany({ where: { userId: targetUser.id } });
        await tx.passwordReset.deleteMany({ where: { userId: targetUser.id } });

        // Preservar os registos financeiros e a prova de jogo, removendo apenas PII.
        await tx.participacao.updateMany({
          where: { userId: targetUser.id },
          data: {
            userId: null,
            dadosParticipacao: '{}',
            nomeCliente: 'Cliente anonimizado',
            telefoneCliente: null,
            emailCliente: null,
          },
        });
        await tx.alteracaoParticipacao.updateMany({
          where: { userId: targetUser.id },
          data: {
            dadosAnteriores: 'Dados anonimizados (RGPD)',
            motivo: null,
          },
        });
        await tx.transacao.updateMany({
          where: { userId: targetUser.id },
          data: { descricao: 'Transação anonimizada (RGPD)' },
        });
        await tx.auditLog.updateMany({
          where: { userId: targetUser.id },
          data: { userId: null, metadata: { anonymized: true } },
        });
        await tx.gameAnalytics.updateMany({
          where: { userId: targetUser.id },
          data: {
            userId: null,
            ipHash: null,
            userAgent: null,
            sessionId: null,
            metadata: { anonymized: true },
          },
        });
        await tx.vendedorCashboxTransaction.updateMany({
          where: { criadoPorId: targetUser.id },
          data: { descricao: 'Movimento de caixa anonimizado (RGPD)' },
        });
        await tx.vaultTransaction.updateMany({
          where: { criadoPorId: targetUser.id },
          data: {
            descricao: 'Movimento de cofre anonimizado (RGPD)',
            observacoes: null,
          },
        });
        await tx.pedidoDepositoCofre.updateMany({
          where: { OR: [{ vendedorId: targetUser.id }, { criadoPorId: targetUser.id }] },
          data: {
            descricao: 'Pedido de depósito anonimizado (RGPD)',
            observacoes: null,
            motivoRejeicao: null,
          },
        });
        await tx.pedidoCarregamento.updateMany({
          where: { OR: [{ userId: targetUser.id }, { vendedorId: targetUser.id }] },
          data: {
            passwordOneTime: null,
            qrCodeData: null,
            ipOrigem: null,
            dispositivo: null,
            observacoes: null,
            motivoRejeicao: null,
          },
        });

        await tx.user.update({
          where: { id: targetUser.id },
          data: {
            nome: 'Utilizador Anónimo',
            telefone: null,
            password: crypto.randomBytes(64).toString('hex'),
            email: emailAnonimo,
            emailVerificado: false,
            notificacoesEmail: false,
            comissaoAtiva: false,
            fotoUrl: null,
            appleId: null,
            googleId: null,
            authProvider: null,
            aldeiasPermitidas: null,
            vaultPin: null,
            vaultPinEnabled: false,
            onboardingCompleted: false,
            deletedAt: now,
            deletedReason: 'Anonimizado por pedido RGPD',
            // saldo e comissaoTotal são preservados; o pedido só avança com saldo liquidado.
          },
        });
      }, { isolationLevel: 'Serializable' });

      if (bloqueio) {
        return NextResponse.json({
          error: 'O pedido não pode ser concluído enquanto existirem valores ou operações financeiras por regularizar.',
          details: bloqueio,
        }, { status: 409 });
      }

      if (conflito) {
        return NextResponse.json({ error: 'O pedido foi alterado por outro administrador' }, { status: 409 });
      }

      return NextResponse.json({
        success: true,
        message: 'Pedido processado. Dados pessoais anonimizados e histórico financeiro preservado.',
        data: { id: pedidoId, estado: 'processado', processadoEm: now },
      });
    }

    if (acao === 'rejeitar') {
      const processadoEm = new Date();
      const claim = await prisma.direitoEsquecimento.updateMany({
        where: { id: pedidoId, estado: 'pendente' },
        data: {
          estado: 'rejeitado',
          processadoEm,
          notas,
        },
      });

      if (claim.count !== 1) {
        const pedidoActual = await prisma.direitoEsquecimento.findUnique({
          where: { id: pedidoId },
          select: { id: true },
        });
        return NextResponse.json(
          { error: pedidoActual ? 'O pedido já foi processado ou alterado por outro administrador' : 'Pedido não encontrado' },
          { status: pedidoActual ? 409 : 404 },
        );
      }

      const pedido = await prisma.direitoEsquecimento.findUnique({
        where: { id: pedidoId },
      });

      return NextResponse.json({
        success: true,
        message: 'Pedido rejeitado.',
        data: pedido,
      });
    }

    return NextResponse.json({ error: 'Ação inválida' }, { status: 400 });
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
    if (code === 'P2034') {
      return NextResponse.json(
        { error: 'O pedido entrou em conflito com uma operação concorrente. Volte a consultar o estado antes de repetir.' },
        { status: 409 }
      );
    }
    console.error('Erro ao processar pedido:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
