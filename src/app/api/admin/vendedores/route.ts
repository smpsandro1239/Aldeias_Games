import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { addCents, fromCents, hasExactCents, mulCents } from '@/lib/money';

export async function PUT(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    if (user.role !== 'super_admin' && user.role !== 'aldeia_admin') {
      return NextResponse.json({ error: 'Apenas administradores podem gerir vendedores' }, { status: 403 });
    }
    if (user.role === 'aldeia_admin' && !user.aldeiaId) {
      return NextResponse.json({ error: 'Administrador sem aldeia associada' }, { status: 403 });
    }
    const denied = await requirePermission(
      user.id,
      'MANAGE_ALDEIA',
      user.role === 'aldeia_admin' ? user.aldeiaId ?? undefined : undefined,
    );
    if (denied) return denied;
    const body = await request.json();
    const { userId, role, comissaoPercentual, comissaoAtiva } = body;

    if (!userId) {
      return NextResponse.json({ error: 'UserId requerido' }, { status: 400 });
    }

    // Verificar se o utilizador pertence à aldeia do admin
    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!targetUser) {
      return NextResponse.json({ error: 'Utilizador não encontrado' }, { status: 404 });
    }

    // Administradores de aldeia só podem gerir membros da própria aldeia.
    // Não podem alterar outros administradores nem promover utilizadores a admin.
    if (user.role === 'aldeia_admin' &&
        (targetUser.aldeiaId !== user.aldeiaId || targetUser.role === 'super_admin' || targetUser.role === 'aldeia_admin')) {
      return NextResponse.json({ error: 'Não pode gerir este utilizador fora do âmbito da sua aldeia' }, { status: 403 });
    }
    if (user.id === userId && role !== undefined) {
      return NextResponse.json({ error: 'Não pode alterar a própria função' }, { status: 403 });
    }
    if (role === 'aldeia_admin' && user.role !== 'super_admin') {
      return NextResponse.json({ error: 'Só um super administrador pode atribuir a função de administrador de aldeia' }, { status: 403 });
    }

    const updateData: Prisma.UserUpdateInput = {};

    if (role) {
      // Converter role
      if (!['user', 'vendedor', 'aldeia_admin'].includes(role)) {
        return NextResponse.json({ error: 'Role inválida' }, { status: 400 });
      }
      updateData.role = role;
    }

    if (comissaoPercentual !== undefined) {
      // Atualizar % de comissão
      const percent = Number(comissaoPercentual);
      if (!Number.isFinite(percent) || percent < 0 || percent > 50) {
        return NextResponse.json({ error: 'Percentagem inválida (0–50%)' }, { status: 400 });
      }
      updateData.comissaoPercentual = percent;
    }

    if (comissaoAtiva !== undefined) {
      if (typeof comissaoAtiva !== 'boolean') {
        return NextResponse.json({ error: 'comissaoAtiva deve ser um valor booleano' }, { status: 400 });
      }
      updateData.comissaoAtiva = comissaoAtiva;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.user.update({
        where: { id: userId },
        data: updateData,
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: targetUser.aldeiaId ?? user.aldeiaId,
          action: 'ADMIN_UPDATE_VENDOR_SETTINGS',
          resource: 'user',
          resourceId: userId,
          metadata: { role: role ?? null, comissaoPercentual: comissaoPercentual ?? null, comissaoAtiva: comissaoAtiva ?? null },
        },
      });
      return changed;
    });

    return NextResponse.json({
      success: true,
      data: {
        id: updated.id,
        nome: updated.nome,
        role: updated.role,
        comissaoPercentual: updated.comissaoPercentual,
        comissaoAtiva: updated.comissaoAtiva,
      }
    });
  } catch (error) {
    console.error('Erro ao atualizar utilizador:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const { searchParams } = new URL(request.url);
    const aldeiaId = searchParams.get('aldeiaId');

    if (!aldeiaId) {
      return NextResponse.json({ error: 'AldeiaID requerido' }, { status: 400 });
    }
    if (user.role !== 'super_admin' && user.role !== 'aldeia_admin') {
      return NextResponse.json({ error: 'Apenas administradores podem consultar vendedores' }, { status: 403 });
    }
    if (user.role === 'aldeia_admin' && (!user.aldeiaId || aldeiaId !== user.aldeiaId)) {
      return NextResponse.json({ error: 'Não pode consultar vendedores de outra aldeia' }, { status: 403 });
    }

    const denied = await requirePermission(
      user.id,
      'MANAGE_ALDEIA',
      user.role === 'aldeia_admin' ? aldeiaId : undefined,
    );
    if (denied) return denied;

    // Buscar vendedores da aldeia com comissões
    const vendedores = await prisma.user.findMany({
      where: {
        aldeiaId,
        role: 'vendedor',
      },
      select: {
        id: true,
        nome: true,
        email: true,
        telefone: true,
        comissaoPercentual: true,
        comissaoAtiva: true,
        comissaoTotalCents: true,
        saldoCents: true,
      },
      orderBy: { nome: 'asc' },
    });

    // Calcular estatísticas em tempo real
    const stats = {
      totalVendedores: vendedores.length,
      comissaoTotalGeral: fromCents(vendedores.reduce((sum: number, v: any) => {
        const total = v.comissaoTotalCents ?? 0;
        if (!hasExactCents(total)) throw new Error('COMISSAO_TOTAL_INVALIDA');
        return addCents(sum, total);
      }, 0)),
      vendedoresAtivos: vendedores.filter((v: any) => v.comissaoAtiva).length,
    };

    return NextResponse.json({ data: vendedores, stats });
  } catch (error) {
    console.error('Erro ao buscar vendedores:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const body = await request.json();
    const vendaId = typeof body.vendaId === 'string' ? body.vendaId : '';
    if (!vendaId) {
      return NextResponse.json({ error: 'VendaID requerido' }, { status: 400 });
    }

    const venda = await prisma.transacao.findUnique({
      where: { id: vendaId },
      include: {
        user: {
          select: {
            id: true,
            role: true,
            aldeiaId: true,
            comissaoPercentual: true,
            comissaoAtiva: true,
          },
        },
      },
    });

    if (!venda) return NextResponse.json({ error: 'Venda não encontrada' }, { status: 404 });
    if (venda.tipo !== 'pagamento_jogo' || venda.valorCents >= 0 || !venda.userId || !venda.user || venda.user.role !== 'vendedor') {
      return NextResponse.json({ error: 'A transacção não corresponde a uma venda de vendedor elegível' }, { status: 400 });
    }
    if (!venda.user.aldeiaId) {
      return NextResponse.json({ error: 'O vendedor não está associado a uma aldeia' }, { status: 409 });
    }
    // A comissão manual só pode completar uma venda ligada a uma participação paga,
    // do mesmo vendedor e com o mesmo valor. Referências a jogo/carregamento não bastam.
    const participacao = venda.referencia ? await prisma.participacao.findUnique({
      where: { id: venda.referencia },
      select: {
        id: true, vendedorId: true, estadoPagamento: true, valorPagoCents: true, jogoId: true,
        jogo: { select: { evento: { select: { aldeiaId: true } } } },
      },
    }) : null;
    if (!participacao || participacao.vendedorId !== venda.userId || participacao.estadoPagamento !== 'concluido' ||
        participacao.valorPagoCents !== Math.abs(venda.valorCents) || participacao.jogo.evento.aldeiaId !== venda.user.aldeiaId) {
      return NextResponse.json({ error: 'A transacção não está ligada a uma participação concluída e elegível deste vendedor' }, { status: 409 });
    }
    // A autorização é avaliada no âmbito da aldeia da venda, não globalmente.
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', venda.user.aldeiaId);
    if (denied) return denied;
    if (user.role === 'aldeia_admin' && venda.user.aldeiaId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Não pode calcular comissões de outra aldeia' }, { status: 403 });
    }
    if (!venda.user.comissaoAtiva) {
      return NextResponse.json({ error: 'A comissão está desactivada para este vendedor' }, { status: 409 });
    }

    const config = await prisma.comissaoCents.findUnique({
      where: { vendedorId: venda.userId },
      select: { percentual: true, aldeiaId: true },
    });
    if (config?.aldeiaId && config.aldeiaId !== venda.user.aldeiaId) {
      return NextResponse.json({ error: 'A configuração de comissão pertence a outra aldeia' }, { status: 409 });
    }

    const percentualSolicitado = body.comissaoPercentual === undefined
      ? undefined
      : Number(body.comissaoPercentual);
    if (percentualSolicitado !== undefined &&
        (!Number.isFinite(percentualSolicitado) || percentualSolicitado < 0 || percentualSolicitado > 50)) {
      return NextResponse.json({ error: 'Percentagem de comissão inválida (0–50%)' }, { status: 400 });
    }
    const percentual = percentualSolicitado
      ?? config?.percentual
      ?? venda.user.comissaoPercentual
      ?? 5;
    if (!Number.isFinite(percentual) || percentual < 0 || percentual > 50) {
      return NextResponse.json({ error: 'Percentagem de comissão inválida (0–50%)' }, { status: 400 });
    }
    if (percentual === 0) {
      return NextResponse.json({ success: true, alreadyProcessed: true, comissao: 0, data: null });
    }

    const baseComissaoCents = participacao.valorPagoCents;
    if (!Number.isSafeInteger(baseComissaoCents) || baseComissaoCents <= 0) {
      return NextResponse.json({ error: 'Valor base da comissão inválido; requer reconciliação' }, { status: 409 });
    }
    const valorComissaoCents = mulCents(baseComissaoCents, percentual / 100);
    if (!Number.isSafeInteger(valorComissaoCents) || valorComissaoCents <= 0) {
      return NextResponse.json({ error: 'O valor da comissão calculada é inválido' }, { status: 400 });
    }
    const baseComissao = fromCents(baseComissaoCents);
    const valorComissao = fromCents(valorComissaoCents);

    const referenciaComissao = `COMISSAO:POS:${participacao.id}`;
    const createCommission = async () => prisma.$transaction(async (tx) => {
      const existing = await tx.transacao.findFirst({
        where: { tipo: 'comissao', referencia: referenciaComissao },
        select: { id: true, valorCents: true, estado: true },
      });
      if (existing) return { transacao: existing, alreadyProcessed: true };

      await tx.user.update({
        where: { id: venda.userId },
        data: { comissaoTotalCents: { increment: valorComissaoCents } },
      });

      const transacao = await tx.transacao.create({
        data: {
          userId: venda.userId,
          valorCents: valorComissaoCents,
          tipo: 'comissao',
          descricao: `Comissão da participação ${participacao.id}`,
          referencia: referenciaComissao,
          estado: 'pendente',
          dadosAdicionais: {
            sourceTransacaoId: venda.id,
            participacaoId: participacao.id,
            jogoId: participacao.jogoId,
            origem: 'manual_reconciliacao',
            aldeiaId: venda.user.aldeiaId,
            percentual,
            baseComissao,
            calculadaPor: user.id,
          },
        },
        select: { id: true, valorCents: true, estado: true },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: venda.user.aldeiaId,
          action: 'CALCULATE_VENDOR_COMMISSION',
          resource: 'transacao',
          resourceId: venda.id,
          metadata: {
            commissionTransactionId: transacao.id,
            vendedorId: venda.userId,
            baseComissao,
            percentual,
            valorComissao,
          },
        },
      });

      return { transacao, alreadyProcessed: false };
    });

    let result: Awaited<ReturnType<typeof createCommission>>;
    try {
      result = await createCommission();
    } catch (error) {
      // Índice único parcial (tipo, referência) é a garantia final contra
      // dois administradores a calcular a mesma comissão em simultâneo.
      if ((error as { code?: string })?.code !== 'P2002') throw error;
      const existing = await prisma.transacao.findFirst({
        where: { tipo: 'comissao', referencia: referenciaComissao },
        select: { id: true, valorCents: true, estado: true },
      });
      if (!existing) throw error;
      result = { transacao: existing, alreadyProcessed: true };
    }

    return NextResponse.json({
      success: true,
      alreadyProcessed: result.alreadyProcessed,
      comissao: fromCents(result.transacao.valorCents),
      data: result.transacao,
    });
  } catch (error) {
    console.error('Erro ao calcular comissão:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
