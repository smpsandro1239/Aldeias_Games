import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission, requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';
import { sanitizeScratchParticipation } from '../_lib/security';

interface Context {
  params: Promise<{ id: string }>
}

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    const user = await getFullUserFromRequest(request);

    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const participacao = await prisma.participacao.findUnique({
      where: { id },
      include: {
        jogo: { include: { evento: { include: { aldeia: true } } } },
        user: {
          select: {
            id: true,
            nome: true,
            email: true,
            telefone: true,
            role: true,
            fotoUrl: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!participacao) return NextResponse.json({ error: 'Não encontrada' }, { status: 404 });

    // Um jogador pode consultar bilhetes associados ao seu email apenas
    // quando a conta confirmou esse endereço; operadores não usam este fallback.
    const verifiedEmailMatch =
      user.role === 'user' &&
      user.emailVerificado === true &&
      participacao.emailCliente === user.email;
    if (user.role === 'user' && participacao.userId !== user.id && !verifiedEmailMatch) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    // Utilizadores comuns só podem consultar a própria participação; os restantes
    // perfis ficam limitados à aldeia da participação. super_admin é excepção.
    if (user.role !== 'user') {
      const aldeiaId = participacao.jogo.evento?.aldeiaId;
      const scopeDenied = aldeiaScopeDenied(user, aldeiaId);
      if (scopeDenied) return scopeDenied;

      // Estar na aldeia não concede, por si só, acesso a dados pessoais.
      const permissionDenied = await requireAnyOfPermissions(
        user.id,
        ['MANAGE_ALDEIA', 'EXECUTE_VENDA'],
        aldeiaId
      );
      if (permissionDenied) return permissionDenied;
    }

    return NextResponse.json({ data: sanitizeScratchParticipation(participacao) });
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    const user = await getFullUserFromRequest(request);

    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const participacao = await prisma.participacao.findUnique({
      where: { id },
      include: { jogo: { select: { tipo: true, evento: { select: { aldeiaId: true } } } } },
    });

    if (!participacao) return NextResponse.json({ error: 'Não encontrada' }, { status: 404 });

    const aldeiaId = participacao.jogo.evento?.aldeiaId;
    const scopeDenied = aldeiaScopeDenied(user, aldeiaId);
    if (scopeDenied) return scopeDenied;

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', aldeiaId);
    if (denied) return denied;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Corpo do pedido inválido' }, { status: 400 });
    }

    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: 'Corpo do pedido inválido' }, { status: 400 });
    }

    const payload = body as Record<string, unknown>;
    const allowedKeys = ['premioEntregue', 'metodoEntrega', 'observacoes'] as const;
    if (Object.keys(payload).some((key) => !allowedKeys.includes(key as typeof allowedKeys[number]))) {
      return NextResponse.json(
        { error: 'O pedido contém campos não permitidos. Use os fluxos próprios para estados financeiros e revelação.' },
        { status: 400 }
      );
    }

    if (typeof payload.premioEntregue !== 'boolean') {
      return NextResponse.json({ error: 'premioEntregue tem de ser booleano' }, { status: 400 });
    }

    if (payload.premioEntregue !== true) {
      return NextResponse.json(
        { error: 'A anulação da entrega exige um fluxo de estorno financeiro próprio.' },
        { status: 409 }
      );
    }

    const metodoEntrega = typeof payload.metodoEntrega === 'string' ? payload.metodoEntrega.trim() : '';
    const observacoes = typeof payload.observacoes === 'string' ? payload.observacoes.trim() : '';

    if (!participacao.ganhador) {
      return NextResponse.json({ error: 'Esta participação não é vencedora' }, { status: 400 });
    }
    if (participacao.jogo.tipo === 'raspadinha' && !participacao.revelado) {
      return NextResponse.json(
        { error: 'A raspadinha tem de ser revelada pelo jogador antes de registar a entrega do prémio.' },
        { status: 409 }
      );
    }
    if (participacao.premioEntregue) {
      return NextResponse.json({ error: 'O prémio desta participação já foi entregue' }, { status: 409 });
    }
    if (!metodoEntrega) {
      return NextResponse.json({ error: 'Indique o método de entrega (ex.: presencial, correio)' }, { status: 400 });
    }
    if (observacoes.length < 3) {
      return NextResponse.json({ error: 'Indique uma observação (mínimo 3 caracteres) para registar na auditoria' }, { status: 400 });
    }

    const ip = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown';
    const where: Prisma.ParticipacaoWhereInput = {
      id,
      ganhador: true,
      premioEntregue: false,
      ...(participacao.jogo.tipo === 'raspadinha' ? { revelado: true } : {}),
      ...(user.role === 'super_admin'
        ? {}
        : { jogo: { is: { evento: { is: { aldeiaId: aldeiaId as string } } } } }),
    };

    const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const changed = await tx.participacao.updateMany({
        where,
        data: { premioEntregue: true },
      });

      if (changed.count !== 1) {
        throw new Error('PARTICIPACAO_PREMIO_CONFLITO');
      }

      await tx.alteracaoParticipacao.create({
        data: {
          participacaoId: id,
          userId: user.id,
          tipoAlteracao: 'entrega_premio',
          dadosAnteriores: JSON.stringify({ premioEntregue: false }),
          motivo: `Entrega do prémio registada por ${user.nome}. Método: ${metodoEntrega}. Observações: ${observacoes}`,
          ip,
        },
      });

      return tx.participacao.findUniqueOrThrow({ where: { id } });
    });

    return NextResponse.json({ success: true, data: updated });

  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'PARTICIPACAO_PREMIO_CONFLITO') {
      return NextResponse.json(
        { error: 'O estado do prémio foi alterado por outro pedido. Actualize a participação.' },
        { status: 409 }
      );
    }
    console.error('Erro ao atualizar participação:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    const user = await getFullUserFromRequest(request);

    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const participacao = await prisma.participacao.findUnique({
      where: { id },
      include: { jogo: { select: { evento: { select: { aldeiaId: true } } } } },
    });
    if (!participacao) return NextResponse.json({ error: 'Não encontrada' }, { status: 404 });

    const aldeiaId = participacao.jogo.evento?.aldeiaId;
    const scopeDenied = aldeiaScopeDenied(user, aldeiaId);
    if (scopeDenied) return scopeDenied;

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', aldeiaId);
    if (denied) return denied;

    // Uma eliminação física pode desligar NumeroVendido e AlteracaoParticipacao
    // da participação e deixar transacções financeiras com referências órfãs.
    // Até existir um fluxo formal de cancelamento/reembolso com preservação de
    // evidência, a API falha em segurança e não remove participações.
    return NextResponse.json(
      {
        error: 'A eliminação física de participações está bloqueada para preservar o histórico financeiro e de auditoria. Use um fluxo formal de cancelamento/reembolso.',
      },
      { status: 409 }
    );
  } catch (error) {
    console.error('Erro ao eliminar participação:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
