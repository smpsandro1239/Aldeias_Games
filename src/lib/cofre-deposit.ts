import { Prisma } from '@prisma/client';
import { fromCents } from '@/lib/money';

type DepositoAction = 'confirmar' | 'rejeitar';

interface DepositoContext {
  actorUserId: string;
  aldeiaId: string;
  ip?: string;
  userAgent?: string;
}

interface CriarDepositoInput extends DepositoContext {
  vendedorId: string;
  valorCents: number;
  descricao?: string;
  referencias?: Record<string, string>;
  isAdmin: boolean;
}

interface ProcessarDepositoInput extends DepositoContext {
  pedidoId: string;
  acao: DepositoAction;
  observacoes?: string;
}

function validarValor(valorCents: number): void {
  if (!Number.isSafeInteger(valorCents) || valorCents <= 0) {
    throw new Error('VALOR_DEPOSITO_INVALIDO');
  }
}

/**
 * Cria um pedido de depósito. Para vendedores, serializa as reservas
 * na linha da caixa e considera todos os pedidos pendentes antes de aceitar
 * um novo pedido. Para administradores, o depósito direto no cofre é atómico.
 */
export async function criarPedidoDepositoCofre(
  tx: Prisma.TransactionClient,
  input: CriarDepositoInput
) {
  validarValor(input.valorCents);

  if (!input.isAdmin) {
    const lock = await tx.vendedorCashbox.updateMany({
      where: { userId: input.vendedorId, saldoCents: { gte: input.valorCents } },
      data: { updatedAt: new Date() },
    });

    if (lock.count !== 1) {
      throw new Error('SALDO_INSUFICIENTE_CAIXA');
    }

    const [cashbox, reservas] = await Promise.all([
      tx.vendedorCashbox.findUnique({
        where: { userId: input.vendedorId },
        select: { saldoCents: true },
      }),
      tx.$queryRaw<Array<{ total: number | Prisma.Decimal | null }>>(
        Prisma.sql`
          SELECT COALESCE(SUM(ABS("valorCents")), 0) AS "total"
          FROM "pedidos_deposito_cofre"
          WHERE "vendedorId" = ${input.vendedorId}
            AND "aldeiaId" = ${input.aldeiaId}
            AND "estado" = 'pendente'
        `
      ),
    ]);

    const saldoCentimos = cashbox?.saldoCents ?? 0;
    // Pedidos legados com sinal invertido também representam fundos
    // reservados; somar os sinais brutos permitiria reservar a mesma caixa
    // mais do que uma vez.
    const reservadoCentimos = Number(reservas[0]?.total ?? 0);
    const pedidoCentimos = input.valorCents;
    if (!Number.isSafeInteger(reservadoCentimos) || reservadoCentimos < 0) {
      throw new Error('VALOR_DEPOSITO_INVALIDO');
    }

    if (saldoCentimos - reservadoCentimos < pedidoCentimos) {
      throw new Error('SALDO_INSUFICIENTE_CAIXA');
    }
  }

  const pedido = await tx.pedidoDepositoCofre.create({
    data: {
      vendedorId: input.vendedorId,
      aldeiaId: input.aldeiaId,
      valorCents: input.valorCents,
      descricao: input.descricao || `Depósito de ${fromCents(input.valorCents).toFixed(2)} €`,
      referencias: input.referencias ? JSON.stringify(input.referencias) : null,
      criadoPorId: input.actorUserId,
      ...(input.isAdmin
        ? {
            estado: 'confirmado' as const,
            confirmadoPorId: input.actorUserId,
            confirmadoAt: new Date(),
          }
        : {}),
    },
  });

  if (input.isAdmin) {
    const vault = await tx.vault.upsert({
      where: { aldeiaId: input.aldeiaId },
      update: { saldoCents: { increment: input.valorCents } },
      create: { aldeiaId: input.aldeiaId, saldoCents: input.valorCents },
    });

    await tx.vaultTransaction.create({
      data: {
        vaultId: vault.id,
        tipo: 'deposito',
        valorCents: input.valorCents,
        descricao: input.descricao || `Depósito de ${fromCents(input.valorCents).toFixed(2)} €`,
        referencia: pedido.id,
        estado: 'confirmado',
        criadoPorId: input.actorUserId,
        aprovadoPorId: input.actorUserId,
        dataAprovacao: new Date(),
      },
    });
  }

  await tx.auditLog.create({
    data: {
      userId: input.actorUserId,
      aldeiaId: input.aldeiaId,
      action: input.isAdmin ? 'deposito.cofre_direto' : 'deposito.criado',
      resource: 'pedido-deposito',
      resourceId: pedido.id,
      ip: input.ip,
      userAgent: input.userAgent?.slice(0, 500),
      metadata: {
        valorCents: pedido.valorCents,
        vendedorId: input.vendedorId,
        autoConfirmado: input.isAdmin,
      },
    },
  });

  return pedido;
}

/**
 * Confirma/rejeita um pedido. O claim do pedido, o débito condicional
 * da caixa, o crédito do cofre, os movimentos e a auditoria pertencem
 * à mesma transação.
 */
export async function processarPedidoDepositoCofre(
  tx: Prisma.TransactionClient,
  input: ProcessarDepositoInput
) {
  const now = new Date();
  const claimed = await tx.pedidoDepositoCofre.updateMany({
    where: { id: input.pedidoId, aldeiaId: input.aldeiaId, estado: 'pendente' },
    data:
      input.acao === 'confirmar'
        ? {
            estado: 'confirmado',
            confirmadoPorId: input.actorUserId,
            confirmadoAt: now,
            observacoes: input.observacoes || null,
          }
        : {
            estado: 'rejeitado',
            rejeitadoPorId: input.actorUserId,
            motivoRejeicao: input.observacoes || 'Rejeitado',
          },
  });

  if (claimed.count !== 1) {
    const pedidoExistente = await tx.pedidoDepositoCofre.findUnique({
      where: { id: input.pedidoId },
      select: { aldeiaId: true, estado: true },
    });
    if (pedidoExistente && pedidoExistente.aldeiaId !== input.aldeiaId) {
      throw new Error('DEPOSITO_FORA_DO_ESCOPO');
    }
    throw new Error('DEPOSITO_JA_PROCESSADO');
  }

  const pedido = await tx.pedidoDepositoCofre.findUnique({
    where: { id: input.pedidoId },
    include: {
      vendedor: { select: { id: true, nome: true, aldeiaId: true } },
    },
  });

  if (!pedido) {
    throw new Error('DEPOSITO_NAO_ENCONTRADO');
  }
  if (pedido.aldeiaId !== input.aldeiaId || pedido.vendedor.aldeiaId !== input.aldeiaId) {
    throw new Error('DEPOSITO_FORA_DO_ESCOPO');
  }

  if (input.acao === 'confirmar') {
    const cashbox = await tx.vendedorCashbox.findUnique({
      where: { userId: pedido.vendedorId },
      select: { id: true },
    });

    if (!cashbox) {
      throw new Error('SALDO_INSUFICIENTE_CAIXA');
    }

    const debited = await tx.vendedorCashbox.updateMany({
      where: { id: cashbox.id, saldoCents: { gte: pedido.valorCents } },
      data: { saldoCents: { decrement: pedido.valorCents } },
    });

    if (debited.count !== 1) {
      throw new Error('SALDO_INSUFICIENTE_CAIXA');
    }

    await tx.vendedorCashboxTransaction.create({
      data: {
        cashboxId: cashbox.id,
        tipo: 'DEPOSITADO_NO_COFRE',
        valorCents: pedido.valorCents,
        descricao: `Depósito no cofre: ${pedido.descricao || `${fromCents(pedido.valorCents).toFixed(2)} €`}`,
        referencia: pedido.id,
        criadoPorId: input.actorUserId,
      },
    });

    const vault = await tx.vault.upsert({
      where: { aldeiaId: pedido.aldeiaId },
      create: { aldeiaId: pedido.aldeiaId, saldoCents: pedido.valorCents },
      update: { saldoCents: { increment: pedido.valorCents } },
    });

    await tx.vaultTransaction.create({
      data: {
        vaultId: vault.id,
        tipo: 'deposito',
        valorCents: pedido.valorCents,
        descricao: `Depósito de ${pedido.vendedor.nome}: ${pedido.descricao || `${fromCents(pedido.valorCents).toFixed(2)} €`}`,
        referencia: pedido.id,
        estado: 'confirmado',
        criadoPorId: pedido.vendedorId,
        aprovadoPorId: input.actorUserId,
        dataAprovacao: now,
      },
    });
  }

  await tx.auditLog.create({
    data: {
      userId: input.actorUserId,
      aldeiaId: input.aldeiaId,
      action: input.acao === 'confirmar' ? 'deposito.confirmado' : 'deposito.rejeitado',
      resource: 'pedido-deposito',
      resourceId: pedido.id,
      ip: input.ip,
      userAgent: input.userAgent?.slice(0, 500),
      metadata: {
        valorCents: pedido.valorCents,
        vendedorId: pedido.vendedorId,
        estadoAnterior: 'pendente',
        estadoNovo: input.acao === 'confirmar' ? 'confirmado' : 'rejeitado',
        motivo: input.acao === 'rejeitar' ? input.observacoes || 'Rejeitado' : null,
      },
    },
  });

  return pedido;
}
