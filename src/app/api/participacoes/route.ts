import { NextRequest, NextResponse } from 'next/server';
import { randomUUID, createHash } from 'node:crypto';
import { sanitizeObject } from '@/lib/sanitization';
import { escapeHtml } from '@/lib/utils';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { createParticipacaoSchema } from '@/lib/validations';
import { getPaginationFromRequest, createPaginatedResponse } from '@/lib/pagination';
import { sendTicketEmail } from '@/lib/email';
import { executeWithRetry } from '@/lib/transaction-retry';
import { createLogger, extractRequestContext } from '@/lib/logger';
import { isMethodAllowed } from '@/lib/payment-commissions';
import { resolvePermissions } from '@/lib/rbac/resolvePermissions';
import { requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { Prisma } from '@prisma/client';

import { getGameHandler } from './_lib';
import { sanitizeScratchParticipation } from './_lib/security';

function stableSerialize(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`).join(",")}}`;
}

function buildParticipacaoResponse(
  participacoes: any[],
  valorTotal: number,
  stripeOperationId: string | null
) {
  const safeParticipacoes = participacoes.map((participacao) =>
    sanitizeScratchParticipation(participacao)
  );
  const participacao = safeParticipacoes.length === 1 ? (() => {
    const p = safeParticipacoes[0];
    try {
      const dados = typeof p.dadosParticipacao === "string"
        ? JSON.parse(p.dadosParticipacao)
        : p.dadosParticipacao;
      return { ...p, grid: dados?.grid || null, hasWin: dados?.hasWin || false };
    } catch {
      return p;
    }
  })() : safeParticipacoes;

  return {
    success: true,
    participacao,
    valorTotal,
    ...(stripeOperationId ? { paymentOperationId: stripeOperationId } : {}),
  };
}

async function replayPosOperation(operation: {
  response: Prisma.JsonValue | null;
  statusCode: number | null;
}) {
  const stored = operation.response as {
    participacaoIds?: unknown;
    valorTotal?: unknown;
    stripeOperationId?: unknown;
  } | null;
  const ids = stored?.participacaoIds;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    !ids.every((id): id is string => typeof id === "string") ||
    typeof stored?.valorTotal !== "number" ||
    (stored.stripeOperationId !== null && stored.stripeOperationId !== undefined &&
      typeof stored.stripeOperationId !== "string")
  ) {
    return NextResponse.json(
      { error: "Não foi possível reconstruir a resposta da operação POS." },
      { status: 409 }
    );
  }

  const records = await prisma.participacao.findMany({
    where: { id: { in: ids } },
    include: {
      jogo: { select: { id: true, nome: true, tipo: true, preco: true, configuracao: true } },
    },
  });
  const byId = new Map(records.map((record) => [record.id, record]));
  const ordered = ids.map((id) => byId.get(id)).filter((record) => record !== undefined);
  if (ordered.length !== ids.length) {
    return NextResponse.json(
      { error: "A operação POS foi registada, mas os registos associados já não estão disponíveis." },
      { status: 409 }
    );
  }

  const responseBody = buildParticipacaoResponse(
    ordered,
    stored.valorTotal,
    typeof stored.stripeOperationId === "string" ? stored.stripeOperationId : null
  );
  return NextResponse.json(responseBody, { status: operation.statusCode || 201 });
}


// GET - Listar participações
export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json(
        { error: 'Não autorizado' },
        { status: 401 }
      );
    }

    // A consulta de participações inclui dados pessoais e financeiros.
    // O papel legado não substitui a capacidade explícita no tenant.
    if (user.role === 'aldeia_admin' || user.role === 'vendedor') {
      if (!user.aldeiaId) {
        return NextResponse.json({ error: 'Utilizador sem aldeia atribuída' }, { status: 403 });
      }
      const permissions = await resolvePermissions(user.id, user.aldeiaId);
      const allowed = user.role === 'aldeia_admin'
        ? permissions.hasPermission('MANAGE_ALDEIA') || permissions.hasPermission('VIEW_VENDAS')
        : permissions.hasPermission('EXECUTE_VENDA') || permissions.hasPermission('VIEW_VENDAS');
      if (!allowed) {
        return NextResponse.json({ error: 'Permissão insuficiente para consultar participações' }, { status: 403 });
      }
    }

    const { page, limit } = getPaginationFromRequest(request);
    const skip = (page - 1) * limit;

     const url = new URL(request.url);
     const jogoId = url.searchParams.get('jogoId');
     const userId = url.searchParams.get('userId');
     const estadoPagamento = url.searchParams.get('estadoPagamento') as any || undefined;
     const ganhador = url.searchParams.get('ganhador');

     // Construir where
     let where: Record<string, unknown> = {};

     if (jogoId) {
       where.jogoId = jogoId;
     }

     if (estadoPagamento) {
       where.estadoPagamento = estadoPagamento;
     }

     if (ganhador === 'true' || ganhador === 'false') {
       where.ganhador = ganhador === 'true';
     }

     const aldeiaId = url.searchParams.get('aldeiaId');

     if (aldeiaId) {
       if (user.role === 'super_admin') {
         // Global: filtra participações dos jogos da aldeia pedida
         const jogosData = await prisma.jogo.findMany({
           where: { evento: { aldeiaId } },
           select: { id: true },
         });
         where = {
           ...where,
           jogoId: { in: jogosData.map((j: { id: string }) => j.id) },
         };
       } else if (user.role === 'aldeia_admin') {
         // Admin só pode filtrar a própria aldeia (o branch de role já estreita para a sua)
         if (aldeiaId !== user.aldeiaId) {
           return NextResponse.json(
             { error: 'Não autorizado a consultar participações de outra aldeia' },
             { status: 403 }
           );
         }
       } else {
         // vendedor / user normal não consultam participações de aldeias
         return NextResponse.json(
           { error: 'Não autorizado' },
           { status: 403 }
         );
       }
     }

    // Filtrar por permissões
    if (user.role === 'super_admin') {
      // Super admin vê todas
      if (userId) {
        where.userId = userId;
      }
    } else if (user.role === 'aldeia_admin') {
      const permissionDenied = await requireAnyOfPermissions(
        user.id,
        ['MANAGE_ALDEIA', 'VIEW_VENDAS'],
        user.aldeiaId ?? undefined
      );
      if (permissionDenied) return permissionDenied;

      // Admin vê participações dos jogos da sua aldeia
      const jogos = await prisma.jogo.findMany({
        where: {
          evento: {
            aldeiaId: user.aldeiaId as string,
          },
        },
        select: { id: true },
      });
      const jogoIds = jogos.map((j: { id: string }) => j.id);
      
      if (userId) {
        where = {
          ...where,
          AND: [
            { jogoId: { in: jogoIds } },
            { userId },
          ],
        };
      } else {
        where.jogoId = { in: jogoIds };
      }
    } else if (user.role === 'vendedor') {
      if (!user.aldeiaId) {
        return NextResponse.json({ error: 'Vendedor sem aldeia atribuída' }, { status: 403 });
      }
      const permissionDenied = await requireAnyOfPermissions(
        user.id,
        ['VIEW_VENDAS', 'EXECUTE_VENDA'],
        user.aldeiaId
      );
      if (permissionDenied) return permissionDenied;

      // Vendedor vê apenas as participações que registou
      where.vendedorId = user.id;
    } else {
      // O fallback por email só é seguro com endereço confirmado.
      // Telefone não é usado como prova de titularidade porque não existe
      // estado de verificação de telefone no modelo actual.
      const orConditions: Prisma.ParticipacaoWhereInput[] = [{ userId: user.id }];
      if (user.emailVerificado && user.email) {
        orConditions.push({ emailCliente: user.email });
      }
      where.OR = orConditions;
    }

    // Não permitir inferir vencedores de raspadinhas ainda secretas através
    // de filtros ganhador=true/false. A resposta sanitizada, por si só, não
    // basta: a própria seleção/count poderia revelar o resultado.
    if (ganhador === 'true' || ganhador === 'false') {
      const existingAnd = where.AND;
      const andConditions = Array.isArray(existingAnd)
        ? existingAnd
        : existingAnd
          ? [existingAnd]
          : [];
      where = {
        ...where,
        AND: [
          ...andConditions,
          {
            OR: [
              { jogo: { is: { tipo: { not: 'raspadinha' } } } },
              { revelado: true },
            ],
          },
        ],
      };
    }

    const [participacoes, total] = await Promise.all([
      prisma.participacao.findMany({
        where,
        select: {
          id: true,
          valorPago: true,
          metodoPagamento: true,
          estadoPagamento: true,
          jogoId: true,
          userId: true,
          vendedorId: true,
          nomeCliente: true,
          telefoneCliente: true,
          emailCliente: true,
          ganhador: true,
          premioEntregue: true,
          createdAt: true,
          dadosParticipacao: true,
          hashParticipacao: true,
          hashRaspe: true,
          dadosVerificacao: true,
          seedRaspe: true,
          resultadoRaspe: true,
          revelado: true,
          dataRevelacao: true,
          grelhaId: true,
          user: {
            select: {
              id: true,
              nome: true,
              email: true,
            },
          },
          vendedor: {
            select: {
              id: true,
              nome: true,
            },
          },
          jogo: {
            select: {
              id: true,
              nome: true,
              tipo: true,
              preco: true,
              sorteado: true,
              dataSorteio: true,
              premioId: true,
              evento: {
                select: {
                  id: true,
                  nome: true,
                  aldeia: {
                    select: {
                      id: true,
                      nome: true,
                    },
                  },
                },
              },
              premios: {
                select: {
                  id: true,
                  nome: true,
                  ordem: true,
                  valorDinheiroAlternative: true,
                },
                orderBy: { ordem: 'asc' },
              },
            },
          },
          alteracoes: {
            select: {
              id: true,
              tipoAlteracao: true,
              dadosAnteriores: true,
              motivo: true,
              ip: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
                  nome: true,
                  email: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.participacao.count({ where }),
    ]);

    return NextResponse.json(
      createPaginatedResponse(
        participacoes.map((participacao) => sanitizeScratchParticipation(participacao)),
        total,
        page,
        limit
      )
    );
} catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Erro ao criar participação:', error);
    const errMsg = error instanceof Error ? error.message : 'Erro desconhecido';
    return NextResponse.json(
      { error: 'Erro interno do servidor', details: errMsg },
      { status: 500 }
    );
  }
}

// POST - Criar participação
export async function POST(request: NextRequest) {
  const log = createLogger({ ...extractRequestContext(request), userId: undefined });
  let idempotencyContext: { scope: string; key: string; requestHash: string } | null = null;
  try {
    const user = await getFullUserFromRequest(request);
    log.info('Participação solicitada', { userId: user?.id });
    const body = await request.json();

    const normalizedBody = {
      ...body,
      dadosCliente: body?.dadosCliente ? {
        ...body.dadosCliente,
        telefone: typeof body.dadosCliente?.telefone === 'string'
          ? body.dadosCliente.telefone.replace(/\s+/g, '').replace(/[-().]/g, '')
          : body.dadosCliente?.telefone,
        email: typeof body.dadosCliente?.email === 'string'
          ? body.dadosCliente.email.trim().toLowerCase()
          : body.dadosCliente?.email,
      } : body?.dadosCliente,
    };
    
    const hasDadosCliente = normalizedBody.dadosCliente && normalizedBody.dadosCliente.nome && (normalizedBody.dadosCliente.telefone || normalizedBody.dadosCliente.email);
    
    if (!user && !hasDadosCliente) {
      return NextResponse.json(
        { error: 'Não autorizado. Faça login ou forneça os seus dados de contacto.' },
        { status: 401 }
      );
    }

    const effectiveUser = user;
    const expectedPosOperatorId = request.headers.get("x-pos-operator-id");
    if (expectedPosOperatorId && (!effectiveUser || expectedPosOperatorId !== effectiveUser.id)) {
      return NextResponse.json(
        { error: "A sessão autenticada não corresponde ao operador que iniciou a venda POS." },
        { status: 403 }
      );
    }

    const permResult = effectiveUser ? await resolvePermissions(effectiveUser.id, effectiveUser.aldeiaId ?? undefined) : null;
    const canExecuteVenda = permResult?.hasPermission('EXECUTE_VENDA' as any) ?? false;

    const validation = createParticipacaoSchema.safeParse(normalizedBody);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Dados inválidos', details: validation.error.issues },
        { status: 400 }
      );
    }
    const data = validation.data;
    const idempotencyKey = request.headers.get("idempotency-key")?.trim() || null;
    if (!idempotencyKey) {
      return NextResponse.json({ error: "Cabeçalho Idempotency-Key obrigatório" }, { status: 400 });
    }
    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      return NextResponse.json({ error: "Chave de idempotência inválida" }, { status: 400 });
    }
    const idempotencyScope = effectiveUser
      ? `user:${effectiveUser.id}`
      : `guest:${createHash("sha256").update([
          data.dadosCliente?.email?.trim().toLowerCase() || "",
          data.dadosCliente?.telefone?.replace(/\D/g, "") || "",
        ].join("|")).digest("hex")}`;
    const requestHash = createHash("sha256").update(stableSerialize(data)).digest("hex");
    if (idempotencyKey) {
      idempotencyContext = { scope: idempotencyScope, key: idempotencyKey, requestHash };
    }

    if (idempotencyKey) {
      const existingOperation = await prisma.posOperation.findUnique({
        where: { scope_key: { scope: idempotencyScope, key: idempotencyKey } },
      });
      if (existingOperation) {
        if (existingOperation.requestHash !== requestHash) {
          return NextResponse.json(
            { error: "A chave de idempotência já foi utilizada com dados diferentes." },
            { status: 409 }
          );
        }
        if (existingOperation.response && existingOperation.statusCode) {
          return replayPosOperation(existingOperation);
        }
        return NextResponse.json(
          { error: "A operação ainda não tem uma resposta confirmada. Repita o mesmo pedido." },
          { status: 409, headers: { "Retry-After": "1" } }
        );
      }
    }

    if (data.metodoPagamento === 'mbway' && !effectiveUser) {
      return NextResponse.json(
        { error: 'É necessário iniciar sessão antes de reservar uma participação para MB WAY.' },
        { status: 401 }
      );
    }
    if (data.metodoPagamento === 'stripe' && !effectiveUser) {
      return NextResponse.json(
        { error: 'É necessário iniciar sessão antes de reservar participações para pagamento Stripe.' },
        { status: 401 }
      );
    }
    const stripeOperationId = data.metodoPagamento === 'stripe' ? randomUUID() : null;

    const jogo = await prisma.jogo.findUnique({
      where: { id: data.jogoId },
      include: { evento: true },
    });
    if (!jogo) {
      return NextResponse.json({ error: 'Jogo não encontrado' }, { status: 404 });
    }
    if (data.metodoPagamento === 'mbway' && effectiveUser) {
      const pagamentoPendente = await prisma.participacao.findFirst({
        where: {
          userId: effectiveUser.id,
          jogoId: data.jogoId,
          metodoPagamento: 'mbway',
          estadoPagamento: { in: ['pendente', 'processando'] },
        },
        select: { id: true },
      });
      if (pagamentoPendente) {
        return NextResponse.json(
          { error: 'Já existe um pagamento MB WAY pendente para este jogo. Aguarde a confirmação ou reconciliação antes de iniciar outra participação.', code: 'MBWAY_PAYMENT_PENDING' },
          { status: 409 }
        );
      }
    }
    if (jogo.estado !== 'aberto') {
      return NextResponse.json(
        { error: 'Este jogo não está aberto para participações' },
        { status: 400 }
      );
    }

    // Vendas POS de raspadinha ficam associadas ao operador no registo.
    // Exigir email do jogador para que só a conta desse jogador, após verificar
    // o endereço, possa obter e revelar o resultado.
    if (
      jogo.tipo === 'raspadinha' &&
      effectiveUser &&
      ['vendedor', 'aldeia_admin', 'super_admin'].includes(effectiveUser.role)
    ) {
      const buyerEmail = data.dadosCliente?.email?.trim().toLowerCase();
      const operatorEmail =
        typeof effectiveUser.email === 'string'
          ? effectiveUser.email.trim().toLowerCase()
          : null;
      if (!buyerEmail || (operatorEmail && buyerEmail === operatorEmail)) {
        return NextResponse.json(
          { error: 'Para vender uma raspadinha em POS, indique o email do jogador. O resultado só pode ser revelado pela conta desse jogador com email confirmado.' },
          { status: 400 }
        );
      }
    }

    // Validar se o método de pagamento está aceite pela aldeia
    if (data.metodoPagamento && jogo.aldeiaId) {
      const aldeia = await prisma.aldeia.findUnique({
        where: { id: jogo.aldeiaId },
        select: { metodosPagamentoAceites: true }
      });
      if (aldeia?.metodosPagamentoAceites && !isMethodAllowed(data.metodoPagamento, aldeia.metodosPagamentoAceites)) {
        return NextResponse.json(
          { error: 'Este método de pagamento não está disponível para esta aldeia' },
          { status: 400 }
        );
      }
    }

    // Segurança: pagamento em dinheiro exige vendedor autenticado com permissão de venda.
    // Impede bilhetes "concluido" sem rasto financeiro (stock drenado gratuitamente).
    if (
      data.metodoPagamento === 'dinheiro' &&
      (!effectiveUser || !['vendedor', 'aldeia_admin'].includes(effectiveUser.role) || !canExecuteVenda)
    ) {
      return NextResponse.json(
        { error: 'Pagamento em dinheiro apenas disponível para vendedores ou administradores da aldeia autenticados.' },
        { status: 403 }
      );
    }

    // Segurança: pagamento com saldo exige conta autenticada
    if (data.metodoPagamento === 'saldo' && !effectiveUser) {
      return NextResponse.json(
        { error: 'Deve estar autenticado para pagar com saldo da carteira.' },
        { status: 401 }
      );
    }

    let resolvedUserId: string | null = effectiveUser?.id ?? null;
    if (resolvedUserId) {
      const userExists = await prisma.user.findUnique({
        where: { id: resolvedUserId },
        select: { id: true },
      });
      if (!userExists) resolvedUserId = null;
    }

    const dadosPart = data.dadosParticipacao || {};
    const numerosArr: number[] = (dadosPart as any).numeros || data.numerosSelecionados || [];
    // Poio da Vaca: 1 quadrado = 1 participação; o preço efetivo é o
    // custoQuadrado (fallback para preco) e a quantidade é SEMPRE o número
    // de coordenadas (nunca confiar na quantidade do body).
    const isPoio = jogo.tipo === 'poio_da_vaca';
    let quantidade = data.quantidade;
    if (isPoio) {
      const coords = (dadosPart as any).coordenadas;
      if (!Array.isArray(coords) || coords.length === 0) {
        return NextResponse.json({ error: 'Coordenadas são obrigatórias para Poio da Vaca' }, { status: 400 });
      }
      quantidade = coords.length;
    } else if (jogo.tipo === 'euromilhoes') {
      // Uma participação representa exactamente um número. Nunca confiar
      // na quantidade enviada pelo cliente para stock/caixa/limites.
      if (!Array.isArray(numerosArr) || numerosArr.length === 0) {
        return NextResponse.json({ error: 'Selecione pelo menos um número para o Euromilhões' }, { status: 400 });
      }
      quantidade = numerosArr.length;
    }
    const precoEfetivo = isPoio
      ? (jogo.custoQuadrado || jogo.preco)
      : jogo.preco;
    const valorTotal = jogo.tipo === 'euromilhoes'
      ? (Array.isArray(numerosArr) ? numerosArr.length : 1) * jogo.preco
      : precoEfetivo * quantidade;

    if (data.metodoPagamento === 'saldo') {
      if (((user as any).saldo || 0) < valorTotal) {
        return NextResponse.json(
          { error: 'Saldo insuficiente na carteira' },
          { status: 400 }
        );
      }
    }

    // O stock é decrementado pelo número real de participações criadas
    // (quantidade resolvida — para poio = nº de coordenadas).
    const quantidadeEfetiva = quantidade;
    if (data.metodoPagamento === 'mbway' && quantidadeEfetiva !== 1) {
      return NextResponse.json(
        { error: 'Cada cobrança MB WAY tem de corresponder a uma única participação. Reduza a quantidade ou escolha outro método de pagamento.' },
        { status: 400 }
      );
    }
    const pagamentoConfirmado = data.metodoPagamento === 'dinheiro' || data.metodoPagamento === 'saldo';

    if (jogo.stockAtual < quantidadeEfetiva) {
      return NextResponse.json({ error: 'Stock insuficiente' }, { status: 400 });
    }

    // Preparar a identidade do comprador. A contagem definitiva é feita
    // dentro da transação, depois do lock da linha do jogo, para impedir
    // que duas vendas concorrentes ultrapassem o limite por utilizador.
    const limiteOrConditions: any[] = [];
    if (!user || user.role === 'user') {
      if (hasDadosCliente) {
        if (data.dadosCliente?.email) limiteOrConditions.push({ emailCliente: data.dadosCliente.email });
        if (data.dadosCliente?.telefone) limiteOrConditions.push({ telefoneCliente: data.dadosCliente.telefone });
        const customerUser = await prisma.user.findFirst({
          where: {
            OR: [
              ...(data.dadosCliente?.email ? [{ email: data.dadosCliente.email }] : []),
              ...(data.dadosCliente?.telefone ? [{ telefone: data.dadosCliente.telefone }] : []),
            ]
          },
          select: { id: true }
        });
        if (customerUser) limiteOrConditions.push({ userId: customerUser.id });
      } else if (user) {
        limiteOrConditions.push({ userId: user.id });
        if ((user as any).email) limiteOrConditions.push({ emailCliente: (user as any).email });
        if ((user as any).telefone) limiteOrConditions.push({ telefoneCliente: (user as any).telefone });
      }
    }

    // Isolamento de aldeia
    if (user && user.role === 'vendedor' && jogo.evento.aldeiaId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Não pode vender jogos de outra aldeia' }, { status: 403 });
    }
    if (user && user.role === 'aldeia_admin' && jogo.evento.aldeiaId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Não pode criar participações para outra aldeia' }, { status: 403 });
    }

    // Validação específica do jogo (delegada ao handler)
    const handler = getGameHandler(jogo.tipo);
    if (handler?.validate) {
      try {
        await handler.validate(data, jogo);
      } catch (err: any) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
    }

    // Transação atómica
    const result = await executeWithRetry(async () => {
      return await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        if (idempotencyKey) {
          await tx.posOperation.create({
            data: {
              scope: idempotencyScope,
              key: idempotencyKey,
              requestHash,
            },
          });
        }

        const jogoLocked = await tx.jogo.findUnique({
          where: { id: data.jogoId },
          select: { stockAtual: true, preco: true, tipo: true, nome: true, eventoId: true, limitePorUsuario: true, estado: true, isFinalizado: true, eliminado: true },
        });
        if (
          !jogoLocked ||
          jogoLocked.estado !== 'aberto' ||
          jogoLocked.isFinalizado ||
          jogoLocked.eliminado ||
          jogoLocked.stockAtual < quantidadeEfetiva
        ) {
          throw new Error('JOGO_INDISPONIVEL');
        }

        const updated = await tx.jogo.updateMany({
          where: {
            id: data.jogoId,
            estado: 'aberto',
            isFinalizado: false,
            eliminado: false,
            stockAtual: { gte: quantidadeEfetiva },
          },
          data: {
            stockAtual: { decrement: quantidadeEfetiva },
            totalParticipacoes: { increment: quantidadeEfetiva },
            ...(pagamentoConfirmado ? { totalAngariado: { increment: valorTotal } } : {}),
          },
        });
        if (updated.count === 0) throw new Error('JOGO_INDISPONIVEL');

        // A verificação preliminar reduz consultas no caminho comum, mas não
        // protege contra duas reservas MB WAY concorrentes com chaves distintas.
        // O lock do jogo adquirido acima serializa as vendas; esta consulta vê
        // a reserva confirmada pela operação anterior antes de criar outra.
        if (data.metodoPagamento === 'mbway' && effectiveUser) {
          const pagamentoPendente = await tx.participacao.findFirst({
            where: {
              userId: effectiveUser.id,
              jogoId: data.jogoId,
              metodoPagamento: 'mbway',
              estadoPagamento: { in: ['pendente', 'processando'] },
            },
            select: { id: true },
          });
          if (pagamentoPendente) throw new Error('MBWAY_PAYMENT_PENDING');
        }

        // Releitura depois do UPDATE que adquire o lock da linha: se
        // outra venda/admin alterou o jogo enquanto aguardávamos, usamos
        // o limite actualmente confirmado na base de dados.
        const jogoLimit = await tx.jogo.findUnique({
          where: { id: data.jogoId },
          select: { limitePorUsuario: true },
        });
        const limiteParticipacoes = jogoLimit?.limitePorUsuario ?? 0;
        if (limiteParticipacoes > 0 && limiteOrConditions.length > 0) {
          const count = await tx.participacao.count({
            where: {
              jogoId: data.jogoId,
              estadoPagamento: { in: ["concluido", "pendente"] },
              OR: limiteOrConditions,
            },
          });
          if (count + quantidadeEfetiva > limiteParticipacoes) {
            throw new Error(`LIMITE_PARTICIPACOES_EXCEDIDO:${limiteParticipacoes}`);
          }
        }

        const jogoFinal = await tx.jogo.findUnique({
          where: { id: data.jogoId },
          select: { stockAtual: true },
        });
        if (jogoFinal && jogoFinal.stockAtual <= 0) {
          await tx.jogo.update({ where: { id: data.jogoId }, data: { estado: 'fechado' } });
          const admins = await prisma.user.findMany({
            where: { aldeiaId: jogo.evento.aldeiaId, role: 'aldeia_admin' },
            select: { id: true },
          });
          if (admins.length > 0) {
            await prisma.notificacao.createMany({
              data: admins.map((admin: (typeof admins)[number]) => ({
                userId: admin.id,
                tipo: 'sistema' as const,
                titulo: 'Stock esgotado',
                mensagem: `O jogo "${jogo.nome}" atingiu stock zero e foi fechado automaticamente.`,
                lida: false,
              })),
            });
          }
        }

        // Validação atómica dentro da transação (ex.: limites de prémios da raspadinha).
        // Executa APÓS o lock de stock (updateMany) para serializar vendas concorrentes
        // do mesmo jogo — os counts vêem as participações das transações já commitadas.
        if (handler?.validateInTransaction) {
          await handler.validateInTransaction(tx, data, jogo);
        }

        const participacoes: any[] = [];
        for (let i = 0; i < quantidadeEfetiva; i++) {
          const dados: Record<string, unknown> = {
            dadosParticipacao: JSON.stringify(sanitizeObject(data.dadosParticipacao)),
            valorPago: precoEfetivo,
            metodoPagamento: data.metodoPagamento,
            estadoPagamento: data.metodoPagamento === 'dinheiro' || data.metodoPagamento === 'saldo' ? 'concluido' : 'pendente',
            dataPagamento: pagamentoConfirmado ? new Date() : undefined,
            dataPagamentoOrigem: pagamentoConfirmado ? 'confirmacao' : undefined,
            referenciaPagamento: stripeOperationId ?? undefined,
            jogoId: data.jogoId,
            userId: resolvedUserId,
            vendedorId: canExecuteVenda ? effectiveUser!.id : undefined,
            nomeCliente: data.dadosCliente?.nome ? escapeHtml(String(data.dadosCliente.nome)) : undefined,
            telefoneCliente: data.dadosCliente?.telefone || undefined,
            emailCliente: data.dadosCliente?.email || undefined,
          };

          // Delegar dados específicos ao handler do jogo
          if (handler) {
            const gameData = handler.prepareData(data, jogo, participacoes);
            Object.assign(dados, gameData);
          }

          const participacao = await tx.participacao.create({
            data: dados as never,
            include: {
              jogo: { select: { id: true, nome: true, tipo: true, preco: true, configuracao: true } },
            },
          });
          participacoes.push(participacao);
        }

        // Pós-criação específica do jogo (delegada ao handler)
        if (handler?.postCreate) {
          await handler.postCreate(tx, data, jogo, participacoes);
        }

        // Atualizar total do evento
        await tx.evento.update({
          where: { id: jogoLocked.eventoId },
          data: {
            totalParticipacoes: { increment: quantidadeEfetiva },
            ...(pagamentoConfirmado ? { totalAngariado: { increment: valorTotal } } : {}),
          },
        });

        // --- LÓGICA DE CARTEIRA E CASHBACK ---
        // Uma chamada identificada como POS representa venda a um cliente, mesmo
        // quando o cliente opta por não fornecer dados. Nunca creditar cashback
        // ao operador por uma venda anónima da caixa.
        // Vendedores nunca recebem cashback por operações de caixa. Um aldeia_admin
        // pode continuar a comprar para si com saldo, mas uma venda em dinheiro
        // autorizada por EXECUTE_VENDA é sempre uma operação de caixa.
        const isVendaInterna = !data.dadosCliente &&
          effectiveUser?.id &&
          !expectedPosOperatorId &&
          effectiveUser.role !== 'vendedor' &&
          !(data.metodoPagamento === 'dinheiro' && canExecuteVenda);
        if (isVendaInterna && pagamentoConfirmado && effectiveUser) {
          const jogoConfig = JSON.parse(jogo.configuracao || '{}');
          const cashbackPercent = typeof jogoConfig.cashbackPercent === 'number'
            ? Math.min(jogoConfig.cashbackPercent / 100, 0.5)
            : 0.05;
          const cashbackValor = valorTotal * cashbackPercent;

          if (data.metodoPagamento === 'saldo') {
            const debited = await tx.user.updateMany({
              where: { id: effectiveUser.id, saldo: { gte: valorTotal } },
              data: { saldo: { decrement: valorTotal } },
            });
            if (debited.count === 0) throw new Error('SALDO_INSUFICIENTE');
            await tx.transacao.create({
              data: {
                userId: effectiveUser.id,
                valor: -valorTotal,
                tipo: 'pagamento_jogo',
                descricao: `Pagamento de ${quantidadeEfetiva}x ${jogo.nome}`,
                referencia: jogo.id,
              },
            });
          }

          await tx.user.update({
            where: { id: effectiveUser.id },
            data: { saldo: { increment: cashbackValor } },
          });
          await tx.transacao.create({
            data: {
              userId: effectiveUser.id,
              valor: cashbackValor,
              tipo: 'cashback',
              descricao: `Cashback de compra: ${jogo.nome}`,
              referencia: jogo.id,
            },
          });
        } else if (data.metodoPagamento === 'saldo' && effectiveUser) {
          const debited = await tx.user.updateMany({
            where: { id: effectiveUser.id, saldo: { gte: valorTotal } },
            data: { saldo: { decrement: valorTotal } },
          });
          if (debited.count === 0) throw new Error('SALDO_INSUFICIENTE');
          await tx.transacao.create({
            data: {
              userId: effectiveUser.id,
              valor: -valorTotal,
              tipo: 'pagamento_jogo',
              descricao: `Pagamento de ${quantidadeEfetiva}x ${jogo.nome} (venda externa)`,
              referencia: jogo.id,
            },
          });
        }

        if (data.metodoPagamento === 'dinheiro' && canExecuteVenda) {
          if (!effectiveUser) throw new Error('Utilizador não autenticado');
          const cashbox = await tx.vendedorCashbox.upsert({
            where: { userId: effectiveUser.id },
            create: { userId: effectiveUser.id, saldo: valorTotal },
            update: { saldo: { increment: valorTotal } },
          });

          await tx.vendedorCashboxTransaction.create({
            data: {
              cashboxId: cashbox.id,
              tipo: 'RECEBIDO_DO_JOGADOR',
              valor: valorTotal,
              descricao: `Venda de ${quantidadeEfetiva}x ${jogo.nome} (dinheiro)`,
              referencia: participacoes[0]?.id,
              criadoPorId: effectiveUser.id,
            },
          });
        }

        const responseBody = buildParticipacaoResponse(
          participacoes,
          valorTotal,
          stripeOperationId
        );
        if (idempotencyKey) {
          await tx.posOperation.update({
            where: { scope_key: { scope: idempotencyScope, key: idempotencyKey } },
            data: {
              response: {
                participacaoIds: participacoes.map((participacao) => participacao.id),
                valorTotal,
                stripeOperationId,
              } as Prisma.InputJsonValue,
              statusCode: 201,
            },
          });
        }

        return { participacoes, valorTotal, responseBody };
      });
    });

    // Email de bilhete (pós-transação)
    if (jogo.tipo === 'rifa' && result.participacoes.length > 0) {
      const primeira = result.participacoes[0];
      if (primeira.estadoPagamento === 'concluido' && primeira.emailCliente) {
        const numeros = Array.isArray((data.dadosParticipacao as Record<string, unknown>)?.numeros)
          ? ((data.dadosParticipacao as Record<string, unknown>)?.numeros as number[])
          : [];
        try {
          await sendTicketEmail(
            primeira.emailCliente,
            primeira.nomeCliente || 'Cliente',
            jogo.nome,
            numeros.map((n: number) => n.toString()),
            jogo.evento.nome
          );
        } catch (err: any) {
          console.error('[Email] Erro ao enviar bilhete:', err);
        }
      }
    }

    return NextResponse.json(result.responseBody, { status: 201 });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    log.error('Erro ao criar participação', error);

    if (idempotencyContext && (error as { code?: string }).code === "P2002") {
      try {
        const existingOperation = await prisma.posOperation.findUnique({
          where: {
            scope_key: {
              scope: idempotencyContext.scope,
              key: idempotencyContext.key,
            },
          },
        });
        if (existingOperation) {
          if (existingOperation.requestHash !== idempotencyContext.requestHash) {
            return NextResponse.json(
              { error: "A chave de idempotência já foi utilizada com dados diferentes." },
              { status: 409 }
            );
          }
          if (existingOperation.response && existingOperation.statusCode) {
            return replayPosOperation(existingOperation);
          }
          return NextResponse.json(
            { error: "A operação ainda não tem uma resposta confirmada. Repita o mesmo pedido." },
            { status: 409, headers: { "Retry-After": "1" } }
          );
        }
      } catch (lookupError) {
        log.error("Falha ao recuperar resposta de operação POS idempotente", lookupError);
      }
    }

    if (error.message === 'JOGO_INDISPONIVEL') {
      return NextResponse.json(
        { error: 'O jogo foi fechado, finalizado ou alterado por outra operação. Actualize a página antes de tentar novamente.' },
        { status: 409 },
      );
    }
    if (error.message === 'MBWAY_PAYMENT_PENDING') {
      return NextResponse.json(
        { error: 'Já existe um pagamento MB WAY pendente para este jogo. Aguarde a confirmação ou reconciliação antes de iniciar outra participação.', code: 'MBWAY_PAYMENT_PENDING' },
        { status: 409 }
      );
    }
    if (error.message.startsWith("LIMITE_PARTICIPACOES_EXCEDIDO:")) {
      const limite = Number(error.message.split(":")[1]) || 0;
      return NextResponse.json(
        { error: `Limite de participações excedido. O limite para este jogo é de ${limite} por utilizador.` },
        { status: 400 }
      );
    }
    if (error.message === 'Stock insuficiente' || error.message.includes('Stock insuficiente')) {
      return NextResponse.json({ error: 'Stock insuficiente' }, { status: 400 });
    }
    if (error.message && /já foi vendid[oa]/i.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    // Constraint @@unique([jogoId, numero]) — venda concorrente do mesmo número
    // de rifa: a transação inteira reverte (stock, saldo, cashbox).
    if ((error as { code?: string })?.code === 'P2002') {
      return NextResponse.json(
        { error: 'O número já foi vendido (venda concorrente). Tente novamente.' },
        { status: 409 }
      );
    }
    if (error.message === 'SALDO_INSUFICIENTE') {
      return NextResponse.json({ error: 'Saldo insuficiente na carteira' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
