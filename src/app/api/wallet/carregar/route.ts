import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { isMethodAllowed } from '@/lib/payment-commissions';
import { checkRateLimit, rateLimitConfigs, createRateLimitResponse } from '@/lib/rate-limit';
import { fromCents, hasExactCents, toCents } from '@/lib/money';

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request) as any;
    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    // Apenas admins e vendedores podem registar carregamentos (para tracking)
    const body = await request.json();
    const { 
      valor, 
      metodoCarregamento,
      nomeTitularConta,
      iban,
      telefoneMBWay,
      descricao,
      eventoId,
      aldeiaId 
    } = body;

    // Utilizadores normais podem fazer pedido ao vendedor
    const isUserManualRequest = user.role === 'user' &&
      ['dinheiro', 'transferencia'].includes(metodoCarregamento);
    if (metodoCarregamento === 'vendedor') {
      // Todos os utilizadores podem pedir ao vendedor
    } else if (body.vendedorId) {
      // Todos os utilizadores podem carregar quando escolhem um vendedor responsável
    } else if (isUserManualRequest) {
      // O pedido fica pendente e só é creditado após confirmação administrativa.
    } else {
      const denied = await requireAnyOfPermissions(user.id, ['EXECUTE_VENDA', 'MANAGE_ALDEIA']);
      if (denied) return denied;
    }

    if (typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0 || !hasExactCents(valor)) {
      return NextResponse.json({ error: 'Valor inválido' }, { status: 400 });
    }
    const valorCents = toCents(valor);

    if (metodoCarregamento !== undefined &&
        !['vendedor', 'dinheiro', 'mbway', 'transferencia'].includes(metodoCarregamento)) {
      return NextResponse.json({ error: 'Método de carregamento inválido' }, { status: 400 });
    }
    if (body.vendedorId !== undefined && typeof body.vendedorId !== 'string') {
      return NextResponse.json({ error: 'Vendedor inválido' }, { status: 400 });
    }

    // Resolver o vendedor e a aldeia a partir de registos internos. Nunca
    // aceitar vendedorId/aldeiaId do cliente sem validar o vínculo.
    let aldeiaTargetId = aldeiaId || user.aldeiaId || undefined;
    let vendedorValidado: { id: string; role: string; aldeiaId: string | null; deletedAt: Date | null } | null = null;

    if (body.vendedorId) {
      vendedorValidado = await prisma.user.findUnique({
        where: { id: body.vendedorId },
        select: { id: true, role: true, aldeiaId: true, deletedAt: true },
      });
      if (!vendedorValidado || vendedorValidado.role !== 'vendedor' || vendedorValidado.deletedAt) {
        return NextResponse.json({ error: 'Vendedor não encontrado ou inactivo' }, { status: 404 });
      }
      aldeiaTargetId = aldeiaTargetId || vendedorValidado.aldeiaId || undefined;
      if (!aldeiaTargetId || vendedorValidado.aldeiaId !== aldeiaTargetId ||
          (user.aldeiaId && user.aldeiaId !== aldeiaTargetId) ||
          (aldeiaId && aldeiaId !== aldeiaTargetId)) {
        return NextResponse.json({ error: 'O vendedor não pertence à aldeia seleccionada' }, { status: 403 });
      }
    } else if (user.role !== 'super_admin' && aldeiaTargetId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Não pode registar carregamentos noutra aldeia' }, { status: 403 });
    }

    if (!aldeiaTargetId) {
      return NextResponse.json({ error: 'A aldeia do carregamento é obrigatória' }, { status: 400 });
    }

    if (eventoId) {
      const evento = await prisma.evento.findUnique({
        where: { id: eventoId },
        select: { aldeiaId: true },
      });
      if (!evento || evento.aldeiaId !== aldeiaTargetId) {
        return NextResponse.json({ error: 'O evento não pertence à aldeia do carregamento' }, { status: 403 });
      }
    }

    // Validar se o método de carregamento está aceite pela aldeia
    if (aldeiaTargetId && metodoCarregamento) {
      const aldeia = await prisma.aldeia.findUnique({
        where: { id: aldeiaTargetId },
        select: { metodosPagamentoAceites: true }
      });
      if (aldeia?.metodosPagamentoAceites && !isMethodAllowed(metodoCarregamento, aldeia.metodosPagamentoAceites)) {
        return NextResponse.json({ 
          error: 'Este método de pagamento não está disponível para esta aldeia' 
        }, { status: 400 });
      }
    }

    // Limite máximo de carregamento por transação (prevenir abuso)
    const MAX_CARREGAMENTO_CENTS = 1_000_000; // €10,000
    if (valorCents > MAX_CARREGAMENTO_CENTS) {
      return NextResponse.json({ 
        error: `Valor máximo de carregamento: €${fromCents(MAX_CARREGAMENTO_CENTS)}` 
      }, { status: 400 });
    }

    // Pedidos associados a vendedor exigem uma chave estável para evitar
    // duplicação por duplo clique, timeout ou repetição automática do cliente.
    if (body.vendedorId && vendedorValidado) {
      const idempotencyKey = request.headers.get('Idempotency-Key')?.trim() || '';
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
        return NextResponse.json(
          { error: 'Cabeçalho Idempotency-Key obrigatório (8 a 128 caracteres)' },
          { status: 400 },
        );
      }

      const requestHash = createHash('sha256').update(JSON.stringify({
        userId: user.id,
        vendedorId: vendedorValidado.id,
        aldeiaId: aldeiaTargetId,
        valorCents,
        metodoCarregamento: metodoCarregamento || 'vendedor',
        eventoId: eventoId || null,
      })).digest('hex');

      const findExisting = () => prisma.pedidoCarregamento.findFirst({
        where: { userId: user.id, clientRequestId: idempotencyKey },
        include: {
          vendedor: { select: { id: true, nome: true, telefone: true } },
          user: { select: { id: true, nome: true } },
        },
      });

      const notifyVendorIfNeeded = async (pedido: any) => {
        if (pedido.notificadoVendedor) return;
        const metodoLabel = metodoCarregamento === 'vendedor' ? 'presencialmente' :
          metodoCarregamento === 'dinheiro' ? 'em dinheiro' :
          metodoCarregamento === 'mbway' ? 'via MB WAY' :
          metodoCarregamento === 'transferencia' ? 'por transferência' :
          metodoCarregamento || 'presencialmente';

        await prisma.$transaction(async (tx) => {
          const claim = await tx.pedidoCarregamento.updateMany({
            where: { id: pedido.id, notificadoVendedor: false },
            data: { notificadoVendedor: true },
          });
          if (claim.count !== 1) return;
          await tx.notificacao.create({
            data: {
              userId: vendedorValidado!.id,
              tipo: 'sistema',
              titulo: '💰 Novo pedido de carregamento',
              mensagem: `Utilizador ${user.nome} pediu um carregamento de €${fromCents(valorCents).toFixed(2)} ${metodoLabel}. Confirme ao receber o pagamento.`,
              estado: 'pendente',
              dadosAdicionais: {
                pedidoId: pedido.id,
                valor: fromCents(valorCents),
                metodoCarregamento: metodoCarregamento || 'vendedor',
                user: { nome: user.nome, email: user.email, telefone: user.telefone },
              },
            },
          });
        });
      };

      const existing = await findExisting();
      if (existing) {
        if (existing.requestHash !== requestHash) {
          return NextResponse.json(
            { error: 'Idempotency-Key já utilizada com dados diferentes' },
            { status: 409 },
          );
        }
        try {
          await notifyVendorIfNeeded(existing);
        } catch (error) {
          console.error('Erro ao recuperar notificação do pedido de carregamento:', error);
        }
        return NextResponse.json({
          success: true,
          duplicate: true,
          data: {
            id: existing.id,
            valor: fromCents(existing.valorCents),
            estado: existing.estado,
            vendedor: existing.vendedor,
            dataHora: existing.createdAt,
          },
        });
      }

      try {
        const pedido = await prisma.$transaction(async (tx) => {
          const created = await tx.pedidoCarregamento.create({
            data: {
              valorCents,
              estado: 'pendente',
              userId: user.id,
              vendedorId: vendedorValidado!.id,
              aldeiaId: aldeiaTargetId!,
              metodoPagamento: metodoCarregamento || 'vendedor',
              clientRequestId: idempotencyKey,
              requestHash,
            },
            include: {
              vendedor: { select: { id: true, nome: true, telefone: true } },
              user: { select: { id: true, nome: true } },
            },
          });

          const metodoLabel = metodoCarregamento === 'vendedor' ? 'presencialmente' :
            metodoCarregamento === 'dinheiro' ? 'em dinheiro' :
            metodoCarregamento === 'mbway' ? 'via MB WAY' :
            metodoCarregamento === 'transferencia' ? 'por transferência' :
            metodoCarregamento || 'presencialmente';

          await tx.notificacao.create({
            data: {
              userId: vendedorValidado!.id,
              tipo: 'sistema',
              titulo: '💰 Novo pedido de carregamento',
              mensagem: `Utilizador ${user.nome} pediu um carregamento de €${fromCents(valorCents).toFixed(2)} ${metodoLabel}. Confirme ao receber o pagamento.`,
              estado: 'pendente',
              dadosAdicionais: {
                pedidoId: created.id,
                valor: fromCents(valorCents),
                metodoCarregamento: metodoCarregamento || 'vendedor',
                user: { nome: user.nome, email: user.email, telefone: user.telefone },
              },
            },
          });
          await tx.pedidoCarregamento.update({
            where: { id: created.id },
            data: { notificadoVendedor: true },
          });
          return created;
        });

        return NextResponse.json({
          success: true,
          data: {
            id: pedido.id,
            valor: fromCents(pedido.valorCents),
            estado: pedido.estado,
            vendedor: pedido.vendedor,
            dataHora: pedido.createdAt,
          },
        }, { status: 201 });
      } catch (error) {
        const isUniqueConflict = Boolean(
          error && typeof error === 'object' && 'code' in error &&
          (error as { code?: string }).code === 'P2002',
        );
        if (!isUniqueConflict) throw error;

        const concurrent = await findExisting();
        if (!concurrent) throw error;
        if (concurrent.requestHash !== requestHash) {
          return NextResponse.json(
            { error: 'Idempotency-Key já utilizada com dados diferentes' },
            { status: 409 },
          );
        }
        return NextResponse.json({
          success: true,
          duplicate: true,
          data: {
            id: concurrent.id,
            valor: fromCents(concurrent.valorCents),
            estado: concurrent.estado,
            vendedor: concurrent.vendedor,
            dataHora: concurrent.createdAt,
          },
        });
      }
    }

    if (!metodoCarregamento || !['dinheiro', 'mbway', 'transferencia'].includes(metodoCarregamento)) {
      return NextResponse.json({ error: 'Método de carregamento inválido' }, { status: 400 });
    }

    // Pedidos sem vendedor atribuído também usam PedidoCarregamento:
    // o painel administrativo consegue confirmá-los e o saldo só é creditado
    // pela rota de confirmação, nunca nesta criação.
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim() || '';
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
      return NextResponse.json(
        { error: 'Cabeçalho Idempotency-Key obrigatório (8 a 128 caracteres)' },
        { status: 400 },
      );
    }

    const requestHash = createHash('sha256').update(JSON.stringify({
      userId: user.id,
      valorCents,
      metodoCarregamento,
      aldeiaId: aldeiaTargetId,
      eventoId: eventoId || null,
      nomeTitularConta: typeof nomeTitularConta === 'string' ? nomeTitularConta.trim() : null,
      iban: typeof iban === 'string' ? iban.replace(/\s/g, '').toUpperCase() : null,
      telefoneMBWay: typeof telefoneMBWay === 'string' ? telefoneMBWay.replace(/\D/g, '') : null,
      descricao: typeof descricao === 'string' ? descricao.trim() : null,
    })).digest('hex');

    const findExisting = () => prisma.pedidoCarregamento.findFirst({
      where: { userId: user.id, clientRequestId: idempotencyKey },
    });
    const replayExisting = (existing: NonNullable<Awaited<ReturnType<typeof findExisting>>>) => {
      if (existing.requestHash !== requestHash) {
        return NextResponse.json(
          { error: 'Idempotency-Key já utilizada com dados diferentes' },
          { status: 409 },
        );
      }
      return NextResponse.json({
        success: true,
        duplicate: true,
        data: {
          carregamentoId: existing.id,
          valor: fromCents(existing.valorCents),
          metodoPagamento: existing.metodoPagamento,
          estado: existing.estado,
          dataHora: existing.createdAt,
        },
        message: 'O pedido de carregamento já tinha sido registado. Aguarde confirmação administrativa.',
      });
    };

    const existing = await findExisting();
    if (existing) return replayExisting(existing);

    const rateLimit = await checkRateLimit(`wallet-topup:${user.id}`, rateLimitConfigs.pagamentos);
    if (!rateLimit.allowed) return createRateLimitResponse(rateLimit.resetTime);

    const [adminsDaAldeia, eventoInfo, aldeiaInfo] = await Promise.all([
      prisma.user.findMany({
        where: {
          OR: [
            { role: 'super_admin' },
            { role: 'aldeia_admin', aldeiaId: aldeiaTargetId },
          ],
        },
        select: { id: true },
      }),
      eventoId
        ? prisma.evento.findUnique({ where: { id: eventoId }, select: { nome: true } })
        : Promise.resolve(null),
      prisma.aldeia.findUnique({ where: { id: aldeiaTargetId }, select: { nome: true } }),
    ]);

    let pedido: Prisma.PedidoCarregamentoGetPayload<{ select: { id: true; valorCents: true; metodoPagamento: true; estado: true; createdAt: true } }>;
    try {
      pedido = await prisma.$transaction(async (tx) => {
        const created = await tx.pedidoCarregamento.create({
          data: {
            valorCents,
            estado: 'pendente',
            userId: user.id,
            vendedorId: null,
            aldeiaId: aldeiaTargetId!,
            metodoPagamento: metodoCarregamento,
            clientRequestId: idempotencyKey,
            requestHash,
          },
        });

        if (adminsDaAldeia.length > 0) {
          await tx.notificacao.createMany({
            data: adminsDaAldeia.map((admin) => ({
              userId: admin.id,
              tipo: 'sistema',
              titulo: '💰 Pedido de carregamento pendente',
              mensagem: `${user.nome} pediu um carregamento de €${fromCents(valorCents).toFixed(2)} via ${metodoCarregamento}${eventoInfo ? ` para o evento ${eventoInfo.nome}` : ''}. Confirme a recepção do pagamento antes de creditar o saldo.`,
              estado: 'pendente',
              dadosAdicionais: {
                pedidoId: created.id,
                valor: fromCents(valorCents),
                metodoCarregamento,
                solicitante: { id: user.id, nome: user.nome, email: user.email },
                conta: {
                  nomeTitular: nomeTitularConta || null,
                  iban: iban || null,
                  telefoneMBWay: telefoneMBWay || null,
                },
                aldeiaId: aldeiaTargetId,
                eventoId: eventoId || null,
              },
            })),
          });
        }

        await tx.notificacao.create({
          data: {
            userId: user.id,
            tipo: 'sistema',
            titulo: 'Pedido de carregamento registado',
            mensagem: `O teu pedido de carregamento de €${fromCents(valorCents).toFixed(2)} por ${metodoCarregamento} foi registado e aguarda confirmação administrativa. O saldo ainda não foi creditado.`,
            estado: 'pendente',
            dadosAdicionais: {
              pedidoId: created.id,
              valor: fromCents(valorCents),
              metodoCarregamento,
              estado: 'pendente',
              aldeiaId: aldeiaTargetId,
            },
          },
        });
        return created;
      });
    } catch (error) {
      const isUniqueConflict = Boolean(
        error && typeof error === 'object' && 'code' in error &&
        (error as { code?: string }).code === 'P2002',
      );
      if (!isUniqueConflict) throw error;
      const concurrent = await findExisting();
      if (!concurrent) throw error;
      return replayExisting(concurrent);
    }

    return NextResponse.json({
      success: true,
      data: {
        carregamentoId: pedido.id,
        valor: fromCents(pedido.valorCents),
        metodoPagamento: pedido.metodoPagamento,
        estado: pedido.estado,
        saldoAtual: fromCents(user.saldoCents ?? 0),
        solicitante: { nome: user.nome, email: user.email },
        conta: {
          nomeTitular: nomeTitularConta || null,
          iban: iban ? `****${iban.slice(-4)}` : null,
          telefoneMBWay: telefoneMBWay || null,
        },
        dataHora: pedido.createdAt,
        aldeia: aldeiaInfo?.nome,
        evento: eventoInfo?.nome,
        adminNotificados: adminsDaAldeia.length,
      },
      message: 'Pedido de carregamento registado. O saldo só será creditado após confirmação administrativa.',
    }, { status: 201 });

  } catch (error) {
    console.error('Erro ao carregar saldo:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request) as any;
    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const aldeiaIdParam = searchParams.get('aldeiaId');
    const eventoId = searchParams.get('eventoId');
    const pageParam = Number(searchParams.get('page') || '1');
    const limitParam = Number(searchParams.get('limit') || '50');
    const page = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1;
    const limit = Number.isSafeInteger(limitParam) && limitParam > 0
      ? Math.min(limitParam, 100)
      : 50;

    const where: Prisma.TransacaoWhereInput = {
      tipo: 'carregamento_saldo',
    };

    if (user.role === 'user') {
      // Utilizador normal vê apenas os seus próprios carregamentos
      where.userId = user.id;
    } else if (user.role === 'aldeia_admin' || user.role === 'vendedor') {
      // O contexto vem exclusivamente da sessão; um parâmetro do cliente
      // nunca pode alargar o âmbito de um utilizador sem aldeia atribuída.
      if (!user.aldeiaId) {
        return NextResponse.json({ error: 'Utilizador sem aldeia associada' }, { status: 403 });
      }
      (where as any).dadosAdicionais = {
        path: ['aldeiaId'],
        equals: user.aldeiaId,
      };
    } else if (aldeiaIdParam) {
      // super_admin — pode filtrar por qualquer aldeia
      (where as any).dadosAdicionais = {
        path: ['aldeiaId'],
        equals: aldeiaIdParam,
      };
    }

    if (eventoId) {
      // O filtro de evento tem de ser combinado com o âmbito já estabelecido.
      // Substituir dadosAdicionais aqui eliminaria o filtro de aldeia e permitiria
      // a um vendedor/admin de aldeia consultar carregamentos de outra aldeia.
      const filtrosExistentes = (where as any).dadosAdicionais
        ? [{ dadosAdicionais: (where as any).dadosAdicionais }]
        : [];
      (where as any).dadosAdicionais = undefined;
      (where as any).AND = [
        ...filtrosExistentes,
        {
          dadosAdicionais: {
            path: ['eventoId'],
            equals: eventoId,
          },
        },
      ];
    }

    const [carregamentos, total] = await Promise.all([
      prisma.transacao.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: {
            select: { nome: true, email: true, telefone: true }
          }
        }
      }),
      prisma.transacao.count({ where })
    ]);

    return NextResponse.json({
      data: carregamentos.map((transacao) => ({
        ...transacao,
        valor: fromCents(transacao.valorCents),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Erro ao listar carregamentos:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
