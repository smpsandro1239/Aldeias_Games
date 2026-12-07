import { NextRequest, NextResponse } from 'next/server';
import { fromCents } from '@/lib/money';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { getPaginationFromRequest, createPaginatedResponse } from '@/lib/pagination';
import { resolvePermissions } from '@/lib/rbac/resolvePermissions';
import { requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { Prisma } from '@prisma/client';
import { sanitizeScratchParticipation } from './_lib/security';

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
          valorPagoCents: true,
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
        participacoes.map((participacao) => {
          const safe = sanitizeScratchParticipation(participacao);
          return { ...safe, valorPago: fromCents(safe.valorPagoCents) };
        }),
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
