import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission, requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';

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

    // Verificar se o usuário pode ver esta participação
    if (user.role === 'user' && participacao.userId !== user.id) {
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

    return NextResponse.json({ data: participacao });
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
      include: { jogo: { select: { evento: { select: { aldeiaId: true } } } } },
    });

    if (!participacao) return NextResponse.json({ error: 'Não encontrada' }, { status: 404 });

    // Validar o tenant antes de consultar permissões ou preparar mutações.
    const aldeiaId = participacao.jogo.evento?.aldeiaId;
    const scopeDenied = aldeiaScopeDenied(user, aldeiaId);
    if (scopeDenied) return scopeDenied;

    // As permissões de membros são resolvidas no contexto da aldeia concreta.
    const denied = await requireAnyOfPermissions(user.id, ['MANAGE_ALDEIA', 'EXECUTE_VENDA'], aldeiaId);
    if (denied) return denied;

    const body = await request.json();

    const ip = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown';

    // Lista de campos permitidos para atualização via admin/vendedor
    const updateData: Prisma.ParticipacaoUpdateInput = {};
    if (body.estadoPagamento) updateData.estadoPagamento = body.estadoPagamento;
    if (body.revelado !== undefined) updateData.revelado = body.revelado;

    // Entrega de prémio: operação sensível, exclusiva de quem gere a aldeia
    if (body.premioEntregue !== undefined) {
      const adminDenied = await requirePermission(user.id, 'MANAGE_ALDEIA');
      if (adminDenied) return adminDenied;

      if (body.premioEntregue === true) {
        if (!participacao.ganhador) {
          return NextResponse.json({ error: 'Esta participação não é vencedora' }, { status: 400 });
        }
        if (participacao.premioEntregue) {
          return NextResponse.json({ error: 'O prémio desta participação já foi entregue' }, { status: 400 });
        }
        const metodoEntrega = typeof body.metodoEntrega === 'string' ? body.metodoEntrega.trim() : '';
        const observacoes = typeof body.observacoes === 'string' ? body.observacoes.trim() : '';
        if (!metodoEntrega) {
          return NextResponse.json({ error: 'Indique o método de entrega (ex.: presencial, correio)' }, { status: 400 });
        }
        if (observacoes.length < 3) {
          return NextResponse.json({ error: 'Indique uma observação (mínimo 3 caracteres) para registar na auditoria' }, { status: 400 });
        }

        updateData.premioEntregue = true;
        await prisma.alteracaoParticipacao.create({
          data: {
            participacaoId: id,
            userId: user.id,
            tipoAlteracao: 'entrega_premio',
            dadosAnteriores: JSON.stringify({ premioEntregue: false }),
            motivo: `Entrega do prémio registada por ${user.nome}. Método: ${metodoEntrega}. Observações: ${observacoes}`,
            ip,
          },
        });
      } else {
        if (!participacao.premioEntregue) {
          return NextResponse.json({ error: 'O prémio desta participação ainda não foi entregue' }, { status: 400 });
        }
        updateData.premioEntregue = false;
        await prisma.alteracaoParticipacao.create({
          data: {
            participacaoId: id,
            userId: user.id,
            tipoAlteracao: 'desfazer_entrega_premio',
            dadosAnteriores: JSON.stringify({ premioEntregue: true }),
            motivo: `Entrega do prémio anulada por ${user.nome}${typeof body.observacoes === 'string' && body.observacoes.trim() ? `: ${body.observacoes.trim()}` : ''}`,
            ip,
          },
        });
      }
    }

    const updated = await prisma.participacao.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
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

    // Repetir a condição do tenant no DELETE para evitar TOCTOU entre leitura e remoção.
    const where: Prisma.ParticipacaoWhereInput = user.role === 'super_admin'
      ? { id }
      : {
          id,
          jogo: { is: { evento: { is: { aldeiaId: user.aldeiaId as string } } } },
        };
    const deleted = await prisma.participacao.deleteMany({ where });
    if (deleted.count !== 1) {
      return NextResponse.json({ error: 'Acesso negado a esta aldeia' }, { status: 403 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
