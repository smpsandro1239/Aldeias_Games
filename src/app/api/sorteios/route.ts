import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getFullUserFromRequest } from '@/lib/auth'
import { requirePermission } from '@/lib/rbac/checkPermission'
import { checkRateLimit, rateLimitConfigs, createRateLimitResponse } from '@/lib/rate-limit'
import { logSorteio } from '@/lib/audit'
import { createLogger, extractRequestContext } from '@/lib/logger'
import { hashClientSeed, computeFinalHash, computeCommitHash, isValidSha256Hash, hashToIndex } from '@/lib/lottery-utils'
import { normalizePoioConfig } from '@/lib/poio-utils'
import crypto from 'crypto'
import { TipoNotificacao } from '@prisma/client'

// PATCH — commit do sorteio (passo 1 do fluxo provably-fair)
// Se o jogo já tiver pre-commit na criação, apenas fecha e valida participações
// sem regenerar a seed (preserva a prova de compromisso pré-venda).
export async function PATCH(request: NextRequest) {
  const log = createLogger(extractRequestContext(request));
  try {
    const user = await getFullUserFromRequest(request)
    log.info('Sorteio commit/reveal solicitado', { userId: user?.id })
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA')
    if (denied) return denied

    const rateLimit = await checkRateLimit(user.id, rateLimitConfigs.sorteios);
    if (!rateLimit.allowed) return createRateLimitResponse(rateLimit.resetTime)

    const body = await request.json()
    const { jogoId, action } = body;

    if (action === 'commit') {
      const jogo = await prisma.jogo.findUnique({
        where: { id: jogoId },
        include: { evento: { select: { aldeiaId: true } } }
      });
      if (!jogo) return NextResponse.json({ error: 'Jogo não encontrado' }, { status: 404 });
      if (jogo.tipo === 'euromilhoes' || jogo.tipo === 'raspadinha') {
        return NextResponse.json(
          { error: jogo.tipo === 'euromilhoes'
            ? 'O Euromilhões deve ser sorteado pela grelha e pelo resultado oficial.'
            : 'A raspadinha é apurada no momento da compra e não tem commit/reveal final.' },
          { status: 400 }
        );
      }
      if (jogo.isFinalizado) return NextResponse.json({ error: 'Jogo já finalizado' }, { status: 409 });
      if (jogo.estado !== 'aberto' && jogo.estado !== 'fechado') {
        return NextResponse.json({ error: 'Só é possível comprometer um jogo aberto ou fechado.' }, { status: 409 });
      }
      if (user.role === 'aldeia_admin' && jogo.evento.aldeiaId !== user.aldeiaId) {
        return NextResponse.json({ error: 'Não autorizado para este jogo' }, { status: 403 });
      }

      const clientSeedCommit: string | undefined = body.clientSeedCommit;
      if (clientSeedCommit !== undefined) {
        if (typeof clientSeedCommit !== 'string' || !isValidSha256Hash(clientSeedCommit)) {
          return NextResponse.json(
            { error: 'clientSeedCommit deve ser um hash sha256 (64 hex)' },
            { status: 400 }
          );
        }
      }

      // Caminho A: já existe compromisso pré-venda — fechar sem regenerar seed.
      if (jogo.hashSorteio && jogo.seedSorteio) {
        // Narrowing explícito para o typechecker / Prisma (string, não string | null).
        const preCommitHash: string = jogo.hashSorteio;
        const preCommitSeed: string = jogo.seedSorteio;

        if (jogo.estado === 'fechado') {
          return NextResponse.json({ success: true, hash: preCommitHash, alreadyClosed: true });
        }

        await prisma.$transaction(async (tx) => {
          const [participacoesPagas, pagamentosPendentes] = await Promise.all([
            tx.participacao.count({ where: { jogoId, estadoPagamento: 'concluido' } }),
            tx.participacao.count({ where: { jogoId, estadoPagamento: { in: ['pendente', 'processando'] } } }),
          ]);
          if (participacoesPagas === 0) throw new Error('SORTEIO_SEM_PARTICIPACOES_PAGAS');
          if (pagamentosPendentes > 0) throw new Error('SORTEIO_PAGAMENTOS_PENDENTES');

          const closed = await tx.jogo.updateMany({
            where: {
              id: jogoId,
              estado: 'aberto',
              hashSorteio: preCommitHash,
              seedSorteio: preCommitSeed,
              isFinalizado: false,
            },
            data: {
              estado: 'fechado',
              ...(clientSeedCommit && !jogo.clientSeedCommit
                ? { clientSeedCommit }
                : {}),
            },
          });
          if (closed.count !== 1) {
            throw new Error('SORTEIO_JA_COMPROMETIDO');
          }

          if (clientSeedCommit && !jogo.clientSeedCommit) {
            await tx.sorteio.updateMany({
              where: { jogoId, fase: 'pendente', hash: preCommitHash },
              data: { clientSeedCommit },
            });
          }

          await tx.auditLog.create({
            data: {
              userId: user.id,
              aldeiaId: jogo.evento.aldeiaId,
              action: 'sorteio.close_pre_commit',
              resource: 'sorteio',
              resourceId: jogoId,
              ip: request.headers.get('x-forwarded-for') ?? undefined,
              userAgent: request.headers.get('user-agent') ?? undefined,
              metadata: {
                jogoNome: jogo.nome,
                commitHash: preCommitHash,
                clientSeedCommit: clientSeedCommit ?? jogo.clientSeedCommit ?? null,
                preCommit: true,
              },
            },
          });
        });

        return NextResponse.json({ success: true, hash: preCommitHash, preCommit: true });
      }

      // Caminho B: jogos legados sem pre-commit — comportamento anterior.
      if (jogo.hashSorteio || jogo.seedSorteio) {
        return NextResponse.json({ error: 'Jogo já comprometido ou finalizado' }, { status: 409 });
      }

      const serverSeed = crypto.randomBytes(64).toString('hex');
      const commitSalt = crypto.randomBytes(32).toString('hex');
      const committedAt = new Date();
      const committedAtIso = committedAt.toISOString();
      const hashSorteio = computeCommitHash(serverSeed, commitSalt, jogoId, committedAtIso, clientSeedCommit ?? null);

      await prisma.$transaction(async (tx) => {
        const claimed = await tx.jogo.updateMany({
          where: {
            id: jogoId,
            hashSorteio: null,
            seedSorteio: null,
            isFinalizado: false,
            estado: { in: ['aberto', 'fechado'] },
          },
          data: {
            estado: 'fechado',
            seedSorteio: serverSeed,
            hashSorteio: hashSorteio,
            clientSeedCommit: clientSeedCommit ?? null,
          },
        });
        if (claimed.count !== 1) {
          throw new Error('SORTEIO_JA_COMPROMETIDO');
        }

        const [participacoesPagas, pagamentosPendentes] = await Promise.all([
          tx.participacao.count({ where: { jogoId, estadoPagamento: 'concluido' } }),
          tx.participacao.count({ where: { jogoId, estadoPagamento: { in: ['pendente', 'processando'] } } }),
        ]);
        if (participacoesPagas === 0) throw new Error('SORTEIO_SEM_PARTICIPACOES_PAGAS');
        if (pagamentosPendentes > 0) throw new Error('SORTEIO_PAGAMENTOS_PENDENTES');

        await tx.sorteio.create({
          data: {
            seed: serverSeed,
            hash: hashSorteio,
            resultado: '',
            fase: 'pendente',
            preCommitHash: hashSorteio,
            commitSalt,
            clientSeedCommit: clientSeedCommit ?? null,
            createdAt: committedAt,
            jogoId,
          },
        });

        await tx.auditLog.create({
          data: {
            userId: user.id,
            aldeiaId: jogo.evento.aldeiaId,
            action: 'sorteio.commit',
            resource: 'sorteio',
            resourceId: jogoId,
            ip: request.headers.get('x-forwarded-for') ?? undefined,
            userAgent: request.headers.get('user-agent') ?? undefined,
            metadata: {
              jogoNome: jogo.nome,
              commitHash: hashSorteio,
              commitSalt,
              clientSeedCommit: clientSeedCommit ?? null,
              timestamp: committedAtIso,
              jogoFechado: true,
              legacyPath: true,
            },
          },
        });
      });

      return NextResponse.json({ success: true, hash: hashSorteio });
    }
    return NextResponse.json({ error: 'Ação inválida' }, { status: 400 })
  } catch (error) {
    if (error instanceof Error && error.message === 'SORTEIO_JA_COMPROMETIDO') {
      return NextResponse.json({ error: 'O compromisso já foi registado por outra operação.' }, { status: 409 });
    }
    if (error instanceof Error && error.message === 'SORTEIO_PAGAMENTOS_PENDENTES') {
      return NextResponse.json({ error: 'Existem pagamentos pendentes. Aguarde a confirmação ou reconciliação antes de fechar e sortear o jogo.' }, { status: 409 });
    }
    if (error instanceof Error && error.message === 'SORTEIO_SEM_PARTICIPACOES_PAGAS') {
      return NextResponse.json({ error: 'Não é possível comprometer um sorteio sem participações pagas.' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

// POST — reveal do sorteio (passo 2)
export async function POST(request: NextRequest) {
  const log = createLogger(extractRequestContext(request));
  try {
    const user = await getFullUserFromRequest(request)
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA')
    if (denied) return denied
    log.info('Sorteio executado', { userId: user.id })

    const rateLimit = await checkRateLimit(user.id, rateLimitConfigs.sorteios);
    if (!rateLimit.allowed) return createRateLimitResponse(rateLimit.resetTime)

    const { jogoId, clientSeed, dryRun = false } = await request.json()
    const jogo = await prisma.jogo.findUnique({
      where: { id: jogoId },
      include: {
        evento: { select: { aldeiaId: true } },
        participacoes: {
          where: { estadoPagamento: 'concluido' },
          orderBy: { createdAt: 'asc' },
          include: {
            user: { select: { nome: true } },
            vendedor: { select: { nome: true } },
          },
        }
      }
    })

    if (!jogo || jogo.sorteado || jogo.isFinalizado) return NextResponse.json({ error: 'Inválido' }, { status: 400 })
    if (jogo.tipo === 'raspadinha' || jogo.tipo === 'euromilhoes') {
      return NextResponse.json(
        { error: jogo.tipo === 'euromilhoes'
          ? 'O Euromilhões deve ser sorteado pela grelha e pelo resultado oficial.'
          : 'A raspadinha é apurada no momento da compra e não tem um segundo sorteio final.' },
        { status: 400 }
      );
    }
    if (user.role === 'aldeia_admin' && jogo.evento.aldeiaId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Não autorizado para este jogo' }, { status: 403 });
    }
    if (dryRun !== true && jogo.estado !== 'fechado') {
      return NextResponse.json({ error: 'Feche o jogo antes de revelar o sorteio.' }, { status: 409 });
    }
    const serverSeed = dryRun === true ? crypto.randomBytes(64).toString('hex') : jogo.seedSorteio;
    if (!serverSeed) return NextResponse.json({ error: 'Commit necessário' }, { status: 400 })
    if (jogo.participacoes.length === 0) return NextResponse.json({ error: 'Sem participações' }, { status: 400 })

    const seedCliente = dryRun === true
      ? (typeof clientSeed === 'string' ? clientSeed : '')
      : (jogo.clientSeedCommit && typeof clientSeed === 'string' ? clientSeed : '');
    if (jogo.clientSeedCommit) {
      if (!seedCliente) {
        return NextResponse.json({ error: 'Client seed é obrigatória (compromisso realizado no commit)' }, { status: 400 });
      }
      if (hashClientSeed(seedCliente) !== jogo.clientSeedCommit) {
        return NextResponse.json(
          { error: 'Client seed não corresponde ao compromisso (adulterada)' },
          { status: 400 }
        );
      }
    }

    const existingSorteio = await prisma.sorteio.findFirst({
      where: { jogoId, fase: 'pendente' },
      orderBy: { createdAt: 'desc' },
    });

    let vencedorId: string | null = null;
    let winningCoord: string | null = null;
    let numeroSorteado: number | null = null;

    const finalHash = computeFinalHash(serverSeed, seedCliente || 'no-client-seed');

    if (jogo.tipo === 'poio_da_vaca') {
      const cfg = normalizePoioConfig(
        JSON.parse(jogo.configuracao || '{}'),
        jogo.dimensoesCampo
      );
      const totalCells = cfg.letras.length * cfg.numerosPorLetra;
      const roll = hashToIndex(finalHash, totalCells);
      const letraIdx = Math.floor(roll / cfg.numerosPorLetra);
      const num = (roll % cfg.numerosPorLetra) + 1;
      const letra = cfg.letras[letraIdx];
      winningCoord = `${letra}${num}`;

      const vencedor = jogo.participacoes.find((p: (typeof jogo.participacoes)[number]) => {
        const d = JSON.parse(p.dadosParticipacao);
        if (d.letra === letra && d.numero === num) return true;
        if (Array.isArray(d.coordenadas)) {
          return d.coordenadas.some((c: any) => c.y === num && cfg.letras[c.x - 1] === letra);
        }
        return false;
      });
      vencedorId = vencedor?.id ?? null;
    } else {
      const index = hashToIndex(finalHash, jogo.participacoes.length);
      vencedorId = jogo.participacoes[index].id;
      const dadosPart = JSON.parse(jogo.participacoes[index].dadosParticipacao);
      numeroSorteado = dadosPart.numeros?.[0] ?? (dadosPart.numero ?? null);
    }

    const resultado = winningCoord || String(numeroSorteado ?? '');

    if (dryRun === true) {
      const vencedor = jogo.participacoes.find((p: any) => p.id === vencedorId);
      const ipDry: string | undefined = request.headers.get('x-forwarded-for') ?? undefined;
      const uaDry: string | undefined = request.headers.get('user-agent') ?? undefined;
      logSorteio(user.id, jogoId, jogo.nome ?? '', 'teste', undefined, vencedorId ? 1 : 0, ipDry, uaDry);
      return NextResponse.json({
        success: true,
        dryRun: true,
        vencedorId,
        vencedorNome: vencedor?.user?.nome || vencedor?.nomeCliente || (vencedorId ? 'Desconhecido' : 'Sem vencedor'),
        seedRevelada: serverSeed,
        resultado: winningCoord || numeroSorteado,
      });
    }

    const committedHash = jogo.hashSorteio;
    if (
      !committedHash ||
      !existingSorteio ||
      existingSorteio.hash !== committedHash ||
      existingSorteio.seed !== serverSeed
    ) {
      return NextResponse.json(
        { error: 'Compromisso pendente não corresponde ao jogo. É necessária reconciliação.' },
        { status: 409 }
      );
    }

    const sorteioId = existingSorteio.id;
    const revealedAt = new Date();
    const participantesComUser = jogo.participacoes.filter((p: any) => p.userId);
    const nomeJogo = jogo.nome ?? '';
    const resultadoLegivel = winningCoord || `número ${numeroSorteado}`;

    await prisma.$transaction(async (tx) => {
      const jogoClaim = await tx.jogo.updateMany({
        where: {
          id: jogoId,
          isFinalizado: false,
          hashSorteio: committedHash,
          seedSorteio: serverSeed,
        },
        data: {
          sorteado: numeroSorteado,
          dataSorteio: revealedAt,
          isFinalizado: true,
          dadosVerificacao: JSON.stringify({
            clientSeed: seedCliente,
            finalHash,
            winningCoord,
            numeroSorteado,
            algoritmo: 'sha256-modulo-v1',
          }),
        },
      });
      if (jogoClaim.count !== 1) {
        throw new Error('SORTEIO_JA_FINALIZADO');
      }

      const sorteioClaim = await tx.sorteio.updateMany({
        where: {
          id: sorteioId,
          fase: 'pendente',
          hash: committedHash,
          seed: serverSeed,
        },
        data: {
          seed: serverSeed,
          hash: committedHash,
          resultado,
          fase: 'revelado',
          revealedAt,
        },
      });
      if (sorteioClaim.count !== 1) {
        throw new Error('COMPROMISSO_SORTEIO_JA_REVELADO');
      }

      if (vencedorId) {
        const winnerClaim = await tx.participacao.updateMany({
          where: {
            id: vencedorId,
            jogoId,
            estadoPagamento: 'concluido',
            ganhador: false,
          },
          data: { ganhador: true },
        });
        if (winnerClaim.count !== 1) {
          throw new Error('PARTICIPACAO_VENCEDORA_INVALIDA');
        }

        await tx.vencedorSorteio.create({
          data: {
            posicao: 1,
            dadosVencedor: JSON.stringify({ participacaoId: vencedorId }),
            sorteioId,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: jogo.evento.aldeiaId,
          action: 'sorteio.reveal',
          resource: 'sorteio',
          resourceId: jogoId,
          ip: request.headers.get('x-forwarded-for') ?? undefined,
          userAgent: request.headers.get('user-agent') ?? undefined,
          metadata: {
            jogoNome: nomeJogo,
            commitHash: committedHash,
            finalHash,
            resultado,
            vencedorId,
            vencedoresCount: vencedorId ? 1 : 0,
            revealedAt: revealedAt.toISOString(),
          },
        },
      });

      if (participantesComUser.length > 0) {
        await tx.notificacao.createMany({
          data: participantesComUser.map((p: any) => ({
            userId: p.userId,
            tipo: TipoNotificacao.sorteio,
            titulo: 'Sorteio concluído',
            mensagem: vencedorId
              ? `O sorteio de "${nomeJogo}" terminou — resultado: ${resultadoLegivel}. Verificá-lo na página de participações.`
              : `O sorteio de "${nomeJogo}" terminou sem vencedor — resultado: ${resultadoLegivel}. Verificá-lo na página de participações.`,
          })),
        });
      }
    });

    const vencedorRow = vencedorId
      ? jogo.participacoes.find((p: any) => p.id === vencedorId)
      : null;
    return NextResponse.json({
      success: true,
      vencedorId,
      vencedorNome: vencedorRow?.user?.nome || vencedorRow?.nomeCliente || (vencedorId ? 'Desconhecido' : 'Sem vencedor'),
      seedRevelada: serverSeed,
      resultado: winningCoord || numeroSorteado,
      notificados: participantesComUser.length,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      ['SORTEIO_JA_FINALIZADO', 'COMPROMISSO_SORTEIO_JA_REVELADO', 'PARTICIPACAO_VENCEDORA_INVALIDA'].includes(error.message)
    ) {
      return NextResponse.json({ error: 'O sorteio foi alterado por outra operação ou já foi concluído.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
