import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { fromCents, toCents } from '@/lib/money';

export async function POST(request: NextRequest) {
  let idempotency: { scope: string; key: string; requestHash: string } | null = null;
  try {
    const user = await getFullUserFromRequest(request);

    // FIX (segurança): validação estrita do payload financeiro com Zod.
    // Antes, `valor` era aceite sem verificação de tipo/faixa — NaN, strings,
    // objetos ou valores absurdos podiam chegar diretamente às operações de
    // saldo (injecção financeira). Agora: número finito, precisão máxima de
    // dois decimais em euros, |valor| <= 100000 e campos limitados.
    const { z } = await import('zod');
    const adjustSchema = z.object({
      userId: z.string().min(1).max(64).optional(),
      valor: z.number().finite().refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-8, { message: 'valor deve ter no máximo duas casas decimais' }).refine((v) => Math.abs(v) <= 100000, { message: 'valor fora da faixa permitida' }),
      tipo: z.enum(['credito', 'debito', 'entrega_admin', 'ajuste', 'carregamento']),
      descricao: z.string().max(500).optional(),
      aldeiaId: z.string().max(64).optional(),
    });
    const parsed = adjustSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Dados inválidos', details: parsed.error.flatten() }, { status: 400 });
    }
    const { userId, valor, tipo, descricao, aldeiaId } = parsed.data as {
      userId?: string; valor: number; tipo: string; descricao?: string; aldeiaId?: string;
    };

    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const isVendorDelivery = tipo === 'entrega_admin' && user.role === 'vendedor';
    if (!isVendorDelivery) {
      const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
      if (denied) return denied;
    }

    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim() || '';
    if (idempotencyKey) {
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
        return NextResponse.json({ error: 'Chave de idempotência inválida' }, { status: 400 });
      }
      const scope = `wallet-adjust:${user.id}`;
      const requestHash = createHash('sha256').update(JSON.stringify({
        userId: user.id, targetUserId: userId || null,
        valor: fromCents(toCents(valor)), tipo,
        descricao: descricao || null, aldeiaId: aldeiaId || null,
      })).digest('hex');
      idempotency = { scope, key: idempotencyKey, requestHash };
      const existing = await prisma.posOperation.findUnique({
        where: { scope_key: { scope, key: idempotencyKey } },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          return NextResponse.json({ error: 'Chave de idempotência já utilizada com dados diferentes' }, { status: 409 });
        }
        if (!existing.response || !existing.statusCode) {
          return NextResponse.json({ error: 'Operação ainda em processamento; repita a mesma chave' }, { status: 409, headers: { 'Retry-After': '1' } });
        }
        return NextResponse.json(existing.response, { status: existing.statusCode });
      }
    }

    const saveIdempotency = async (tx: any, response: Prisma.InputJsonValue) => {
      if (!idempotency) return;
      await tx.posOperation.create({
        data: {
          scope: idempotency.scope,
          key: idempotency.key,
          requestHash: idempotency.requestHash,
          response,
          statusCode: 200,
        },
      });
    };

    // Vendor delivery to admin
    if (isVendorDelivery) {
      if (!valor || valor >= 0) {
        return NextResponse.json({ error: 'Valor deve ser negativo para entrega' }, { status: 400 });
      }

      const targetAldeiaId = user.aldeiaId;
      if (!targetAldeiaId || (aldeiaId && aldeiaId !== targetAldeiaId)) {
        return NextResponse.json({ error: 'A aldeia da entrega não corresponde à sessão do vendedor' }, { status: 403 });
      }

      const valorAbs = Math.abs(valor);
      let updatedUser: Awaited<ReturnType<typeof prisma.user.findUniqueOrThrow>>;
      try {
        updatedUser = await prisma.$transaction(async (tx) => {
          // Débito condicional dentro da transacção: duas entregas concorrentes
          // não conseguem gastar o mesmo saldo.
          const debit = await tx.user.updateMany({
            where: {
              id: user.id,
              aldeiaId: targetAldeiaId,
              deletedAt: null,
              saldo: { gte: valorAbs },
            },
            data: { saldo: { decrement: valorAbs } },
          });
          if (debit.count !== 1) throw new Error('SALDO_INSUFICIENTE_OU_ALDEIA_DIVERGENTE');

          const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
          const movimento = await tx.transacao.create({
            data: {
              valor,
              tipo: 'transferencia_vendedor_admin',
              descricao: descricao || 'Entrega de dinheiro à aldeia',
              userId: user.id,
              dadosAdicionais: {
                aldeiaId: targetAldeiaId,
                entregaConfirmada: false,
              },
            },
          });
          await saveIdempotency(tx, {
            success: true,
            message: `Entregue ${valorAbs}€ com sucesso`,
            novoSaldo: current.saldo,
          });
          return current;
        });
      } catch (error) {
        if (error instanceof Error && error.message === 'SALDO_INSUFICIENTE_OU_ALDEIA_DIVERGENTE') {
          return NextResponse.json({ error: 'Saldo insuficiente ou aldeia inválida' }, { status: 400 });
        }
        throw error;
      }

      // Notificações são best-effort: uma falha de notificação não pode
      // transformar uma entrega já debitada e registada num falso HTTP 500.
      try {
        const adminUsers = await prisma.user.findMany({
          where: { aldeiaId: targetAldeiaId, role: 'aldeia_admin' },
          select: { id: true }
        });
        await Promise.all(adminUsers.map((admin) => prisma.notificacao.create({
          data: {
            userId: admin.id,
            tipo: 'sistema',
            titulo: 'Dinheiro Recebido',
            mensagem: `O vendedor ${user.nome} entregou ${valorAbs}€ à aldeia.`,
          },
        })));
      } catch (notificationError) {
        console.error('Entrega registada; falhou apenas a notificação aos administradores:', notificationError);
      }

      return NextResponse.json({
        success: true,
        message: `Entregue ${valorAbs}€ com sucesso`,
        novoSaldo: updatedUser.saldo,
      });
    }

    // "entrega_admin" só pode ser usado pelo ramo de vendedor acima.
    if (tipo === 'entrega_admin') {
      return NextResponse.json({ error: 'Tipo de movimento não permitido para ajuste administrativo' }, { status: 400 });
    }

    // Original admin-only logic continues
    if (!userId || valor === undefined || valor === null) {
      return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
    }

    if (!userId || valor === undefined || valor === null) {
      return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
    }

    if (valor <= 0) {
      return NextResponse.json({ error: 'O valor deve ser positivo' }, { status: 400 });
    }

    // A API recebe sempre o valor absoluto; o tipo determina o sinal efectivo.
    const delta = tipo === 'debito' ? -valor : valor;
    const tipoTransacao = tipo === 'carregamento'
      ? 'carregamento_saldo'
      : tipo === 'debito'
        ? 'levantamento'
        : 'deposito';

    // Motivo é obrigatório para ajustes manuais
    if (!descricao || descricao.trim().length < 3) {
      return NextResponse.json({ error: 'Motivo/descrição é obrigatório para ajustes de saldo' }, { status: 400 });
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!targetUser) {
      return NextResponse.json({ error: 'Utilizador não encontrado' }, { status: 404 });
    }

    // Scoping por aldeia: aldeia_admin só pode ajustar saldo de utilizadores da sua aldeia
    if (user.role !== 'super_admin' && (!targetUser.aldeiaId || targetUser.aldeiaId !== user.aldeiaId)) {
      return NextResponse.json({ error: 'Não pode ajustar o saldo de um utilizador de outra aldeia' }, { status: 403 });
    }

    // Actualização, cálculo do audit trail e movimento financeiro partilham
    // a mesma transacção. O valorAntes deixa de depender de uma leitura antiga.
    type WalletAdjustmentResult = {
      updatedUser: Awaited<ReturnType<typeof prisma.user.findUniqueOrThrow>>;
      transacao: Awaited<ReturnType<typeof prisma.transacao.create>>;
      valorAntes: number;
      valorDepois: number;
    };
    let result: WalletAdjustmentResult;
    try {
      result = await prisma.$transaction(async (tx) => {
        const scopedWhere = user.role === 'super_admin'
          ? { id: userId, deletedAt: null }
          : { id: userId, aldeiaId: user.aldeiaId, deletedAt: null };
        const where = delta < 0
          ? { ...scopedWhere, saldo: { gte: Math.abs(delta) } }
          : scopedWhere;

        const updated = await tx.user.updateMany({
          where,
          data: { saldo: { increment: delta } },
        });
        if (updated.count !== 1) {
          throw new Error(delta < 0
            ? 'SALDO_INSUFICIENTE_OU_UTILIZADOR_ALTERADO'
            : 'UTILIZADOR_ALTERADO_DURANTE_AJUSTE');
        }

        const updatedUser = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const valorAntes = updatedUser.saldo - delta;
      const valorDepois = updatedUser.saldo;

      const transacao = await tx.transacao.create({
        data: {
          valor: delta,
          tipo: tipoTransacao,
          descricao,
          referencia: user.id,
          userId,
          dadosAdicionais: {
            auditTrail: {
              adminId: user.id,
              adminEmail: user.email,
              adminNome: user.nome,
              valorAntes,
              valorDepois,
              valorAjuste: delta,
              tipoAjuste: tipo,
              motivo: descricao,
              timestamp: new Date().toISOString(),
              ip: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
            },
          },
        },
      });

        await saveIdempotency(tx, {
          success: true,
          message: 'Saldo ajustado com sucesso',
          data: {
            novoSaldo: updatedUser.saldo,
            valorAntes,
            valorDepois,
            transacaoId: transacao.id,
          },
        });
        return { updatedUser, transacao, valorAntes, valorDepois };
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'SALDO_INSUFICIENTE_OU_UTILIZADOR_ALTERADO') {
        return NextResponse.json({ error: 'Saldo insuficiente ou utilizador alterado durante a operação' }, { status: 400 });
      }
      if (error instanceof Error && error.message === 'UTILIZADOR_ALTERADO_DURANTE_AJUSTE') {
        return NextResponse.json({ error: 'Utilizador não encontrado, anonimizado ou alterado durante a operação' }, { status: 400 });
      }
      throw error;
    }

    // A notificação é best-effort: não devolver 500 depois de o saldo e o
    // movimento já terem sido confirmados na BD.
    try {
      await prisma.notificacao.create({
        data: {
          userId,
          tipo: 'sistema',
          titulo: 'Saldo Ajustado',
          mensagem: `O seu saldo foi ajustado em ${delta >= 0 ? '+' : ''}${delta.toFixed(2)}€ por um administrador. Motivo: ${descricao}`,
          dados: JSON.stringify({
            valorAntes: result.valorAntes,
            valorDepois: result.valorDepois,
            valorAjuste: delta,
            tipoAjuste: tipo,
            motivo: descricao,
          }),
        },
      });
    } catch (notificationError) {
      console.error('Saldo ajustado; falhou apenas a notificação ao utilizador:', notificationError);
    }

    return NextResponse.json({
      success: true,
      message: 'Saldo ajustado com sucesso',
      data: {
        novoSaldo: result.updatedUser.saldo,
        valorAntes: result.valorAntes,
        valorDepois: result.valorDepois,
        transacaoId: result.transacao.id,
      },
    });
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
    if (code === 'P2002' && idempotency) {
      const existing = await prisma.posOperation.findUnique({
        where: { scope_key: { scope: idempotency.scope, key: idempotency.key } },
      });
      if (existing && existing.requestHash === idempotency.requestHash && existing.response && existing.statusCode) {
        return NextResponse.json(existing.response, { status: existing.statusCode });
      }
      if (existing && existing.requestHash !== idempotency.requestHash) {
        return NextResponse.json({ error: 'Chave de idempotência já utilizada com dados diferentes' }, { status: 409 });
      }
      return NextResponse.json({ error: 'Operação concorrente ainda em processamento; repita a mesma chave' }, { status: 409, headers: { 'Retry-After': '1' } });
    }
    console.error('Erro ao ajustar saldo:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
