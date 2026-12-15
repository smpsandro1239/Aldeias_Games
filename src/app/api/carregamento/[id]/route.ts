import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requireAldeiaAccess } from '@/lib/auth/requireAldeiaAccess';
import { requireAnyOfPermissions, requirePermission } from '@/lib/rbac/checkPermission';
import crypto from 'crypto';
import { executeWithRetry } from '@/lib/transaction-retry';
import { hasExactCents } from '@/lib/money';

function verifyQRData(qrData: string, pedidoId: string, expectedPassword: string) {
  try {
    const decoded = Buffer.from(qrData, 'base64').toString('utf-8');
    const data = JSON.parse(decoded);
    return data.pedidoId === pedidoId && data.hash === crypto.createHash('sha256').update(expectedPassword + pedidoId).digest('hex').substring(0, 8);
  } catch {
    return false;
  }
}

function getClientInfo(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] 
    || request.headers.get('x-real-ip') 
    || 'unknown';
  const userAgent = request.headers.get('user-agent') || 'unknown';
  return { ip, dispositivo: userAgent.substring(0, 100) };
}

// PUT - Confirmar ou autorizar carregamento
export async function PUT(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const body = await request.json();
    const { pedidoId, password, qrCode, acao, motivo } = body;

    if (!pedidoId) {
      return NextResponse.json({ error: 'ID do pedido requerido' }, { status: 400 });
    }

    const { ip, dispositivo } = getClientInfo(request);
    const pedido = await prisma.pedidoCarregamento.findUnique({
      where: { id: pedidoId },
      include: {
        user: { select: { id: true, nome: true, email: true, telefone: true } }
      }
    });

    if (!pedido) {
      return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    }

    // AÇÃO: AUTORIZAR (Admin)
    if (acao === 'autorizar') {
      if (user.role !== 'super_admin') {
        const tenantDenied = await requireAldeiaAccess(user.id, pedido.aldeiaId);
        if (tenantDenied) return tenantDenied;
      }
      const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', user.role === 'super_admin' ? undefined : pedido.aldeiaId);
      if (denied) return denied;

      if (pedido.autorizado) {
        return NextResponse.json({ error: 'Já autorizado' }, { status: 400 });
      }

      const updated = await prisma.pedidoCarregamento.updateMany({
        where: { id: pedidoId, aldeiaId: pedido.aldeiaId, autorizado: false },
        data: {
          autorizado: true,
          autorizadoPorId: user.id,
          autorizadoAt: new Date(),
          estado: 'pendente', // Agora pode ser processado
        }
      });

      if (updated.count !== 1) return NextResponse.json({ error: 'Pedido já alterado' }, { status: 409 });
      return NextResponse.json({ success: true, message: 'Autorizado com sucesso' });
    }

    // AÇÃO: REJEITAR (Admin)
    if (acao === 'rejeitar') {
      if (user.role !== 'super_admin') {
        const tenantDenied = await requireAldeiaAccess(user.id, pedido.aldeiaId);
        if (tenantDenied) return tenantDenied;
      }
      const denied2 = await requirePermission(user.id, 'MANAGE_ALDEIA', user.role === 'super_admin' ? undefined : pedido.aldeiaId);
      if (denied2) return denied2;

      const rejected = await prisma.pedidoCarregamento.updateMany({
        where: { id: pedidoId, aldeiaId: pedido.aldeiaId, estado: 'pendente' },
        data: {
          estado: 'cancelado',
          motivoRejeicao: motivo || 'Rejeitado pelo administrador',
        }
      });

      if (rejected.count !== 1) return NextResponse.json({ error: 'Pedido já alterado' }, { status: 409 });
      return NextResponse.json({ success: true, message: 'Rejeitado' });
    }

    // AÇÃO: CONFIRMAR (Vendedor) — ownership e tenant antes de qualquer efeito lateral.
    if (user.role !== 'super_admin') {
      if (user.role !== 'vendedor' || (pedido.vendedorId && pedido.vendedorId !== user.id) || !user.aldeiaId || pedido.aldeiaId !== user.aldeiaId) {
        return NextResponse.json({ error: 'Não autorizado a confirmar este pedido' }, { status: 403 });
      }
      const tenantDenied = await requireAldeiaAccess(user.id, pedido.aldeiaId);
      if (tenantDenied) return tenantDenied;
    }
    const vendaDenied = await requireAnyOfPermissions(
      user.id,
      ['EXECUTE_VENDA'],
      user.role === 'super_admin' ? undefined : pedido.aldeiaId,
    );
    if (vendaDenied) return vendaDenied;

    if (!password && !qrCode) {
      return NextResponse.json({ error: 'Código ou QR requerido' }, { status: 400 });
    }

    // Anti-fraude: verificar se já foi usado
    if (pedido.tentativaUsada) {
      return NextResponse.json({ error: 'Este código já foi utilizado' }, { status: 400 });
    }

    // Verificar expiração
    if (pedido.expiresAt && new Date() > pedido.expiresAt) {
      await prisma.pedidoCarregamento.update({
        where: { id: pedidoId, aldeiaId: pedido.aldeiaId },
        data: { estado: 'expirado', tentativaUsada: true }
      });
      return NextResponse.json({ error: 'Código expirado' }, { status: 400 });
    }

    // Validar código
    let validado = false;
    if (password) {
      validado = password === pedido.passwordOneTime;
    } else if (qrCode) {
      validado = verifyQRData(qrCode, pedidoId, pedido.passwordOneTime || '');
    }

    if (!validado) {
      // Registar tentativa falhada
      await prisma.pedidoCarregamento.update({
        where: { id: pedidoId, aldeiaId: pedido.aldeiaId },
        data: {
          tentativasErro: { increment: 1 },
          ultimoErroTimestamp: new Date(),
          ipOrigem: ip,
        }
      });

      // Bloquear após 3 tentativas
      if ((pedido.tentativasErro || 0) >= 2) {
        await prisma.pedidoCarregamento.update({
        where: { id: pedidoId, aldeiaId: pedido.aldeiaId },
          data: { tentativasErro: { increment: 1 }, estado: 'cancelado' }
        });
        return NextResponse.json({ error: 'Código bloqueado após múltiplas tentativas' }, { status: 400 });
      }

      return NextResponse.json({ error: 'Código inválido' }, { status: 400 });
    }

    // Verificar se requer autorização admin
    if (pedido.requerAutorizacao && !pedido.autorizado) {
      return NextResponse.json({ 
        error: 'Este carregamento requer autorização do administrador',
        requiresAuthorization: true 
      }, { status: 403 });
    }

    if (pedido.estado !== 'pendente' || pedido.tentativaUsada) {
      return NextResponse.json({ error: 'Pedido já processado' }, { status: 400 });
    }
    if (user.role !== 'super_admin' && pedido.vendedorId && pedido.vendedorId !== user.id) {
      return NextResponse.json({ error: 'Não autorizado a confirmar este pedido' }, { status: 403 });
    }
    if (!(pedido.valorCents > 0) || !Number.isFinite(pedido.valorCents) || !hasExactCents(pedido.valorCents)) {
      return NextResponse.json({ error: 'Valor de carregamento inválido' }, { status: 400 });
    }

    // Claim do pedido, crédito da carteira, cashbox e movimento são uma única
    // operação atómica. O compare-and-swap impede duas confirmações concorrentes.
    await executeWithRetry(() => prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const claim = await tx.pedidoCarregamento.updateMany({
        where: { id: pedidoId, aldeiaId: pedido.aldeiaId, estado: 'pendente', tentativaUsada: false },
        data: {
          vendedorId: user.id,
          pagamentoConfirmado: true,
          metodoValidacao: qrCode ? 'qr_code' : 'password',
          estado: 'confirmado',
          confirmadoPorId: user.id,
          confirmadoAt: new Date(),
          tentativaUsada: true,
          ipOrigem: ip,
          dispositivo,
          observacoes: 'Carregamento confirmado',
        },
      });
      if (claim.count !== 1) throw new Error('PEDIDO_JA_PROCESSADO');

      // O crédito da carteira tem de ter o movimento correspondente no ledger.
      // A referência ao pedido é única para carregamentos e impede duplicação.
      await tx.transacao.create({
        data: {
          userId: pedido.userId,
          valorCents: pedido.valorCents,
          tipo: 'carregamento_saldo',
          descricao: 'Carregamento presencial confirmado por vendedor',
          estado: 'concluido',
          metodoPagamento: 'dinheiro',
          referencia: pedido.id,
        },
      });

      await tx.user.update({
        where: { id: pedido.userId },
        data: { saldoCents: { increment: pedido.valorCents } },
      });

      const cashbox = await tx.vendedorCashbox.upsert({
        where: { userId: user.id },
        create: { userId: user.id, saldoCents: pedido.valorCents },
        update: { saldoCents: { increment: pedido.valorCents } },
      });

      await tx.vendedorCashboxTransaction.create({
        data: {
          cashboxId: cashbox.id,
          tipo: 'RECEBIDO_DO_JOGADOR',
          valorCents: pedido.valorCents,
          descricao: `Carregamento de ${pedido.valorCents}€ para ${pedido.user.nome || pedido.user.email}`,
          referencia: pedido.id,
          criadoPorId: user.id,
        },
      });
    }));

    // A notificação é best-effort: uma falha depois do commit financeiro não
    // pode devolver erro retryable nem induzir o cliente a repetir o crédito.
    try {
      await prisma.notificacao.create({
        data: {
          userId: pedido.userId,
          tipo: 'sistema',
          titulo: 'Saldo Carregado',
          mensagem: `O teu saldo foi carregado com ${pedido.valorCents}€. Novo saldo disponível.`,
        },
      });
    } catch (notificationError) {
      console.error('Erro ao criar notificação de carregamento:', notificationError);
    }

    return NextResponse.json({
      success: true,
      message: 'Carregamento confirmado',
      novoSaldo: pedido.valorCents,
      jogador: pedido.user.nome
    });

  } catch (error) {
    if (error instanceof Error && error.message === 'PEDIDO_JA_PROCESSADO') {
      return NextResponse.json({ error: 'Pedido já processado' }, { status: 400 });
    }
    console.error('Error confirming carregamento:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}