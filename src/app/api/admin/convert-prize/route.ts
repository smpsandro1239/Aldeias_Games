import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { fromCents, hasExactCents, toCents } from '@/lib/money';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { logAuditInTransaction } from '@/lib/audit';

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    if (user.role !== 'super_admin' && !user.aldeiaId) {
      return NextResponse.json({ error: 'Utilizador sem aldeia atribuída' }, { status: 403 });
    }
    const denied = await requirePermission(
      user.id,
      'MANAGE_ALDEIA',
      user.role === 'super_admin' ? undefined : user.aldeiaId ?? undefined
    );
    if (denied) return denied;

    const { participacaoId, valor, observacoes } = await request.json();

    if (
      typeof participacaoId !== 'string' || participacaoId.trim().length === 0 ||
      typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0 || !hasExactCents(valor)
    ) {
      return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
    }

    if (!observacoes || typeof observacoes !== 'string' || observacoes.trim().length < 3) {
      return NextResponse.json({ error: 'Indique uma observação (mínimo 3 caracteres) para registar na auditoria' }, { status: 400 });
    }

    // HIGH #11: Validar limite máximo de conversão de prémio (prevenir abuso)
    const MAX_PRIZE_CONVERSION = 10000; // €10,000
    if (valor > MAX_PRIZE_CONVERSION) {
      return NextResponse.json({ error: `Valor máximo de conversão: €${MAX_PRIZE_CONVERSION}` }, { status: 400 });
    }

    // Buscar participação
    const participacao = await prisma.participacao.findUnique({
      where: { id: participacaoId },
      include: {
        user: {
          select: { id: true, nome: true, email: true, telefone: true },
        },
        jogo: {
          include: {
            premios: true,
            evento: { select: { aldeiaId: true } },
          },
        },
      },
    });

    if (!participacao) {
      return NextResponse.json({ error: 'Participação não encontrada' }, { status: 404 });
    }

    // Scoping por aldeia
    if (user.role !== 'super_admin' && participacao.jogo.evento?.aldeiaId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Não pode converter prémios de outra aldeia' }, { status: 403 });
    }

    if (!participacao.ganhador) {
      return NextResponse.json({ error: 'Esta participação não é vencedora' }, { status: 400 });
    }

    if (participacao.premioEntregue) {
      return NextResponse.json({ error: 'O prémio desta participação já foi entregue ou convertido' }, { status: 409 });
    }

    if (participacao.jogo.tipo === 'raspadinha' && !participacao.revelado) {
      return NextResponse.json(
        { error: 'A raspadinha tem de ser revelada pelo jogador antes de converter o prémio.' },
        { status: 409 }
      );
    }

    // Transparência: o valor convertido tem de corresponder a um prémio configurado no jogo
    const allowedValues: number[] = [];
    for (const p of participacao.jogo.premios ?? []) {
      if (typeof p.valorDinheiroAlternativeCents === 'number' && p.valorDinheiroAlternativeCents > 0) {
        allowedValues.push(p.valorDinheiroAlternativeCents);
      }
    }
    const config = typeof participacao.jogo.configuracao === 'string'
      ? JSON.parse(participacao.jogo.configuracao)
      : participacao.jogo.configuracao;
    for (const p of (config?.premios ?? [])) {
      if (typeof p?.valorDinheiroAlternativeCents === 'number' && p.valorDinheiroAlternativeCents > 0) {
        allowedValues.push(p.valorDinheiroAlternativeCents);
      }
    }
    if (allowedValues.length === 0 || !allowedValues.some(v => v === toCents(valor))) {
      return NextResponse.json({
        error: `O valor ${valor.toFixed(2)}€ não corresponde a um prémio monetário configurado para este jogo`,
      }, { status: 400 });
    }

    // Só associar uma participação POS sem userId a uma conta cujo email
    // foi confirmado. Telefone não é prova de titularidade no modelo actual.
    let userIdToCredit = participacao.userId;
    if (!userIdToCredit && participacao.emailCliente) {
      const userByVerifiedEmail = await prisma.user.findFirst({
        where: {
          email: participacao.emailCliente,
          emailVerificado: true,
        },
        select: { id: true },
      });
      if (userByVerifiedEmail) userIdToCredit = userByVerifiedEmail.id;
    }

    if (!userIdToCredit) {
      return NextResponse.json({ error: 'Não foi possível identificar o vencedor para crédito. O vencedor não tem conta na aplicação.' }, { status: 400 });
    }

    const ip = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown';
    const userAgent = request.headers.get('user-agent') || undefined;

    // Claim condicional dentro da mesma transacção: impede créditos duplicados
    // em pedidos concorrentes e revalida o tenant no instante da mutação.
    const claimWhere: Prisma.ParticipacaoWhereInput = {
      id: participacaoId,
      ganhador: true,
      premioEntregue: false,
      ...(participacao.jogo.tipo === 'raspadinha' ? { revelado: true } : {}),
      ...(user.role === 'super_admin'
        ? {}
        : { jogo: { is: { evento: { is: { aldeiaId: user.aldeiaId as string } } } } }),
    };

    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.participacao.updateMany({
        where: claimWhere,
        data: { premioEntregue: true },
      });
      if (claimed.count !== 1) {
        throw new Error('PREMIO_ALREADY_CLAIMED_OR_INVALID');
      }

      const valorCents = toCents(valor);
      const updatedUser = await tx.user.update({
        where: { id: userIdToCredit },
        data: { saldoCents: { increment: valorCents } },
        select: { saldoCents: true },
      });
      const transacao = await tx.transacao.create({
        data: {
          valorCents,
          tipo: 'premio_dinheiro',
          descricao: `Conversão de prémio: ${participacao.jogo.nome}`,
          referencia: participacaoId,
          userId: userIdToCredit,
        },
      });
      await tx.alteracaoParticipacao.create({
        data: {
          participacaoId,
          userId: user.id,
          tipoAlteracao: 'convert_prize',
          dadosAnteriores: JSON.stringify({ premioEntregue: false }),
          motivo: `Prémio "${participacao.jogo.nome}" convertido em ${valor.toFixed(2)}€ de saldo. Observações: ${observacoes.trim()}`,
          ip,
        },
      });
      await logAuditInTransaction(tx, {
        userId: user.id,
        aldeiaId: participacao.jogo.evento?.aldeiaId,
        action: 'premio.convertido',
        resource: 'participacao',
        resourceId: participacaoId,
        metadata: {
          valor,
          userIdCreditado: userIdToCredit,
          jogoId: participacao.jogoId,
          jogoNome: participacao.jogo.nome,
          observacoes,
        },
        ip,
        userAgent,
      });
      return { updatedUser, transacao };
    });

    return NextResponse.json({
      success: true,
      message: 'Prémio convertido em saldo com sucesso',
      data: {
        novoSaldo: fromCents(result.updatedUser.saldoCents),
        transacaoId: result.transacao.id,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'PREMIO_ALREADY_CLAIMED_OR_INVALID') {
      return NextResponse.json(
        { error: 'O prémio já foi reclamado, deixou de ser válido ou a participação mudou de aldeia.' },
        { status: 409 }
      );
    }
    console.error('Erro ao converter prémio:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
