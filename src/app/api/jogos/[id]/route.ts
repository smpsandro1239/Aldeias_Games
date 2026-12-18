import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { updateJogoSchema } from '@/lib/validations';
import { logCRUD as logAudit } from '@/lib/audit';
import { notifyJogoEditado, notifyPoolRedefinido } from '@/lib/jogo-audit-notify';
import { buildRaspadinhaPool, validateRaspadinhaPrizeConfig, validateRaspadinhaLimits } from '@/app/api/participacoes/_lib/raspadinha';
import { fromCents, toCents } from '@/lib/money';

interface RouteContext {
  params: Promise<{ id: string }>;
}

// Compara os prémios enviados com os existentes na BD. Devolve true apenas
// quando há alterações relevantes (nome, percentagem, valor, ordem) ou
// mudança no número de prémios. Se nenhuma lista for enviada, assume
// "sem alteração".
function premiosMudaram(
  novos: Array<{ nome: string; percentagem?: number; valorDinheiroAlternativeCents?: number; ordem?: number }> | undefined,
  atuais: Array<{ nome: string; percentagem?: number | null; valorDinheiroAlternativeCents?: number | null; ordem?: number }> | undefined
): boolean {
  if (!novos) return false;
  const atuaisArr = atuais || [];
  if (novos.length !== atuaisArr.length) return true;

  const normalizar = (p: { nome: string; percentagem?: number | null; valorDinheiroAlternativeCents?: number | null; ordem?: number }) =>
    `${p.ordem ?? 0}|${p.nome ?? ''}|${p.percentagem ?? 0}|${p.valorDinheiroAlternativeCents ?? 0}`;
  const a = novos.map(normalizar).sort().join(';;');
  const b = atuaisArr.map(normalizar).sort().join(';;');
  return a !== b;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const jogo = await prisma.jogo.findUnique({
      where: { id },
      include: {
        evento: { select: { id: true, nome: true, slug: true, aldeiaId: true, aldeia: { select: { id: true, nome: true, slug: true } } } },
        premios: { select: { id: true, nome: true, descricao: true, ordem: true, valorDinheiroAlternativeCents: true } }
      }
    });
    if (!jogo) return NextResponse.json({ error: 'Jogo não encontrado' }, { status: 404 });

    const rawConfig = (jogo as any).configuracao;
    let safeConfig: Record<string, unknown> | null = null;
    if (rawConfig) {
      try {
        const parsed = typeof rawConfig === 'string' ? JSON.parse(rawConfig) : rawConfig;
        // Campos sensíveis que nunca saem na API pública:
        // probabilidadeVitoria/odds (manipulação de odds) e pool
        // (raspadinha — revelaria exatamente que prémios ainda faltam sair).
        const { probabilidadeVitoria, odds, pool, ...safeFields } = parsed;
        safeConfig = safeFields;
      } catch {
        safeConfig = null;
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { configuracao, probabilidadeVitoria, odds, seedSorteio: _seedSorteio, ...publicJogo } = jogo as any;
    return NextResponse.json({ data: { ...publicJogo, configuracao: safeConfig } });
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const user = await getFullUserFromRequest(request);
    
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const jogo = await prisma.jogo.findUnique({
      where: { id },
      include: {
        evento: true,
        premios: { select: { id: true, nome: true, percentagem: true, valorDinheiroAlternativeCents: true, ordem: true } },
      },
    });
    if (!jogo) return NextResponse.json({ error: 'Jogo não encontrado' }, { status: 404 });

    if (user.role === 'aldeia_admin' && user.aldeiaId !== jogo.evento.aldeiaId) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    const body = await request.json();
    const validation = updateJogoSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json({ error: 'Dados inválidos', details: validation.error.issues }, { status: 400 });
    }

    const { premios: premiosData, ...otherData } = validation.data;
    const updateData = { ...otherData } as Prisma.JogoUpdateInput;
    let poolMudou = false;
    let limitesMudaram = false;

    // ---- Raspadinha: preservar/regenerar o pool de prémios ----
    // A API pública já não devolve `configuracao.pool` (M5) — se o admin
    // editar o jogo sem alterar prémios, o pool existente tem de ser
    // preservado, senão o jogo deixa de sortear prémios.
    if (jogo.tipo === 'raspadinha') {
      const configAtual = (() => {
        try { return JSON.parse(jogo.configuracao || '{}'); } catch { return {}; }
      })() as Record<string, any>;
      const poolAtual = Array.isArray(configAtual.pool) ? (configAtual.pool as string[]) : null;

      const bodyConfig = (validation.data.configuracao || {}) as Record<string, any>;
      // Limites de prémios fazem parte das regras económicas do pool e também
      // ficam congelados após a primeira participação, mesmo quando o pool
      // físico não precisa de ser reconstruído.
      const limiteKeys = ['maxGanhadores', 'maxPremioTotal', 'maxPremioTotalCents'];
      limitesMudaram = limiteKeys.some((key) =>
        Object.prototype.hasOwnProperty.call(bodyConfig, key) &&
        bodyConfig[key] !== configAtual[key]
      );
      const premiosNovos = (premiosData && premiosData.length > 0
        ? premiosData
        : Array.isArray(bodyConfig.premios)
          ? (bodyConfig.premios as Array<{ nome: string; percentagem?: number; valorDinheiroAlternativeCents?: number; ordem?: number }>)
          : undefined) as Array<{ nome: string; percentagem?: number; valorDinheiroAlternativeCents?: number; ordem?: number }> | undefined;

      let pool: string[] | null = poolAtual;

      // O pool é estado financeiro/aleatório imutável depois da primeira venda.
      // Nunca aceitar um pool arbitrário enviado pelo cliente.
      if (Array.isArray(bodyConfig.pool)) {
        return NextResponse.json(
          { error: 'O pool de prémios é gerido pelo servidor e não pode ser enviado pelo cliente.' },
          { status: 400 }
        );
      }

      const limitsError = validateRaspadinhaLimits({ ...configAtual, ...bodyConfig });
      if (limitsError) {
        return NextResponse.json({ error: limitsError }, { status: 400 });
      }

      const stockMudou =
        typeof validation.data.stockInicial === 'number' &&
        validation.data.stockInicial !== jogo.stockInicial;
      const premiosForamAlterados = premiosMudaram(premiosNovos, jogo.premios);

      if (premiosForamAlterados || stockMudou) {
        const stock = typeof validation.data.stockInicial === 'number'
          ? validation.data.stockInicial
          : jogo.stockInicial;
        const premiosParaPool = premiosNovos || jogo.premios.map((premio) => ({
          nome: premio.nome,
          percentagem: premio.percentagem ?? 0,
          valorDinheiroAlternativeCents: premio.valorDinheiroAlternativeCents ?? undefined,
        }));
        const prizeConfigError = validateRaspadinhaPrizeConfig(premiosParaPool, stock);
        if (prizeConfigError) {
          return NextResponse.json({ error: prizeConfigError }, { status: 400 });
        }
        pool = buildRaspadinhaPool(premiosParaPool, stock);
        poolMudou = true;
        if (stockMudou) updateData.stockAtual = stock;
      }
      // Sem alterações aos prémios: o pool persistido é preservado.

      if (poolMudou || validation.data.configuracao !== undefined) {
        const configNova = { ...configAtual, ...bodyConfig, pool };
        updateData.configuracao = JSON.stringify(configNova);
      }
    } else if (updateData.configuracao) {
      updateData.configuracao = JSON.stringify(updateData.configuracao);
    }

    if (updateData.estado === 'fechado' && jogo.estado !== 'fechado') {
      const participacoesAtivas = await prisma.participacao.count({
        where: { jogoId: id, estadoPagamento: 'concluido' },
      });
      if (participacoesAtivas > 0) {
        return NextResponse.json(
          { error: `Não é possível fechar o jogo: existem ${participacoesAtivas} participação(ões) confirmada(s). Remova ou cancele as participações primeiro.` },
          { status: 400 }
        );
      }
    }

     const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
       if (jogo.tipo === 'raspadinha' && (poolMudou || limitesMudaram)) {
         // Adquirir primeiro o mesmo lock de linha usado pelo fluxo de compra.
         // Assim, uma compra concorrente termina antes da contagem, ou espera
         // pela alteração do pool; não existe janela count→UPDATE sem serialização.
         await tx.jogo.updateMany({
           where: { id },
           data: { updatedAt: new Date() },
         });
         const participacoesExistentes = await tx.participacao.count({ where: { jogoId: id } });
         if (participacoesExistentes > 0) {
           throw new Error('RASPADINHA_POOL_IMUTAVEL_APOS_VENDAS');
         }
       }

       // Se vierem novos prémios, remover os antigos primeiro
       if (premiosData) {
         await tx.premio.deleteMany({
           where: { jogoId: id } as any
         });
       }

       return await tx.jogo.update({
         where: { id },
         data: {
           ...updateData,
           premios: premiosData ? {
              create: premiosData.map((p: any) => ({
               ...p,
               aldeiaId: jogo.evento.aldeiaId,
             }))
           } : undefined
         },
       });
     });

      if (jogo.tipo === 'raspadinha' && poolMudou) {
        try {
          await notifyPoolRedefinido({
            jogoNome: jogo.nome,
            aldeiaId: jogo.evento.aldeiaId,
            autorNome: user.nome || 'Administrador',
          });
        } catch (notifyError) {
          console.error('[jogos/PUT] Erro ao notificar pool redefinido:', notifyError);
        }
      }

      // Audit log for game update
      await logAudit(
        user.id,
        'update',
        'jogo',
        id,
        { 
          old: { nome: jogo.nome, estado: jogo.estado, preco: fromCents(jogo.precoCents), stockAtual: jogo.stockAtual },
          new: { nome: updated.nome, estado: updated.estado, preco: fromCents(updated.precoCents), stockAtual: updated.stockAtual }
        },
        request.headers.get('x-forwarded-for') || 'unknown',
        request.headers.get('user-agent') || 'unknown'
      );

      // Transparência: notificar admins da aldeia sobre edição
      if (jogo.estado !== updated.estado || jogo.nome !== updated.nome || jogo.precoCents !== updated.precoCents) {
        const campos: string[] = [];
        if (jogo.nome !== updated.nome) campos.push('nome');
        if (jogo.precoCents !== updated.precoCents) campos.push('preço');
        if (jogo.estado !== updated.estado) campos.push('estado');
        await notifyJogoEditado({
          jogoNome: updated.nome,
          aldeiaId: jogo.evento.aldeiaId,
          autorNome: user.nome || 'Administrador',
          campos,
        });
      }

     return NextResponse.json({ success: true, data: updated });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'RASPADINHA_POOL_IMUTAVEL_APOS_VENDAS') {
      return NextResponse.json(
        { error: 'Não é possível alterar prémios ou regenerar o pool de uma raspadinha depois da primeira participação.' },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
   try {
    const { id } = await context.params;
    const user = await getFullUserFromRequest(request);
    
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const jogo = await prisma.jogo.findUnique({ where: { id }, include: { evento: true } });
    if (!jogo) return NextResponse.json({ error: 'Jogo não encontrado' }, { status: 404 });

    if (user.role === 'aldeia_admin' && user.aldeiaId !== jogo.evento.aldeiaId) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    // Hard-delete só é permitido se não existirem participações (histórico preservado).
    // Com participações, a eliminação é feita via pedido de eliminação (soft-delete,
    // aprovação de 2 pessoas, exceto super admin que auto-aprova).
    const totalParticipacoes = await prisma.participacao.count({ where: { jogoId: id } });
    if (totalParticipacoes > 0) {
      return NextResponse.json(
        { error: 'Este jogo já tem participações. Use o pedido de eliminação (soft-delete) para o arquivar, ou o super administrador pode eliminar diretamente.' },
        { status: 400 }
      );
    }

     await prisma.jogo.delete({ where: { id } });

      // Audit log
      await logAudit(
        user.id,
        'delete',
        'jogo',
        id,
        { nome: jogo.nome, tipo: jogo.tipo, eventoId: jogo.eventoId, modo: 'hard' },
        request.headers.get('x-forwarded-for') || 'unknown',
        request.headers.get('user-agent') || 'unknown'
      );

     return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json({ error: 'Erro ao eliminar' }, { status: 500 });
  }
}
