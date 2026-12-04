import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { computeCommitHash, computeFinalHash } from '@/lib/lottery-utils'

export async function GET(request: NextRequest, context: { params: Promise<{id: string}> }) {
  try {
    const { id } = await context.params;
    const jogoId = id;

    // Find the jogo
    const jogo = await prisma.jogo.findUnique({
      where: { id: jogoId },
      select: {
        id: true,
        nome: true,
        tipo: true,
        dadosVerificacao: true,
        evento: {
          select: {
            id: true,
            nome: true,
            aldeiaId: true,
            aldeia: {
              select: {
                id: true,
                nome: true
              }
            }
          }
        }
      }
    })

    if (!jogo) {
      return NextResponse.json(
        { error: 'Jogo não encontrado' },
        { status: 404 }
      )
    }

    // Find the most recent sorteio for this jogo
    const sorteio = await prisma.sorteio.findFirst({
      where: { jogoId: jogoId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        hash: true,
        resultado: true,
        fase: true,
        preCommitHash: true,
        commitSalt: true,
        clientSeedCommit: true,
        revealedAt: true,
        createdAt: true,
        vencedores: {
          select: {
            posicao: true,
            dadosVencedor: true
          },
          orderBy: { posicao: 'asc' }
        }
      }
    })

    if (!sorteio) {
      return NextResponse.json(
        { error: 'Nenhum sorteio encontrado para este jogo' },
        { status: 404 }
      )
    }

    // A seed pendente nunca é lida por esta rota pública. Só carregar o segredo
    // depois de o estado persistido confirmar que o reveal foi concluído.
    const revealPersistido = sorteio.fase === 'revelado'
      ? await prisma.sorteio.findUnique({
          where: { id: sorteio.id },
          select: { seed: true },
        })
      : null;
    const seedReveladaPersistida = revealPersistido?.seed ?? null;

    // Prepare verification data
    let dadosVerificacao: Record<string, unknown> = {};
    try {
      dadosVerificacao = jogo.dadosVerificacao ? JSON.parse(jogo.dadosVerificacao) : {};
    } catch {
      dadosVerificacao = {};
    }

    const timestampCompromisso = sorteio.createdAt.toISOString();
    const seedRevelada = typeof seedReveladaPersistida === 'string'
      ? seedReveladaPersistida
      : null;
    const saltCompromisso = typeof sorteio.commitSalt === 'string' ? sorteio.commitSalt : null;
    const commitRecalculado = seedRevelada && saltCompromisso
      ? computeCommitHash(
          seedRevelada,
          saltCompromisso,
          jogo.id,
          timestampCompromisso,
          sorteio.clientSeedCommit,
        )
      : null;
    const clientSeedRevelada = typeof dadosVerificacao.clientSeed === 'string'
      ? dadosVerificacao.clientSeed
      : '';
    const finalHashRecalculado = seedRevelada
      ? computeFinalHash(seedRevelada, clientSeedRevelada || 'no-client-seed')
      : null;

    const verificationData = {
      jogo: {
        id: jogo.id,
        nome: jogo.nome,
        tipo: jogo.tipo,
        evento: jogo.evento
      },
      sorteio: {
        id: sorteio.id,
        fase: sorteio.fase,
        commit: {
          hash: sorteio.preCommitHash,
          salt: sorteio.commitSalt,
          clientSeedCommit: sorteio.clientSeedCommit,
          // We'll use the sorteio.createdAt as the timestamp used in the commitment
          timestamp: sorteio.createdAt.toISOString()
        },
        reveal: sorteio.fase === 'revelado' ? {
          seed: seedRevelada,
          hash: sorteio.hash,
          clientSeed: typeof dadosVerificacao.clientSeed === 'string' ? dadosVerificacao.clientSeed : '',
          clientSeedCommit: sorteio.clientSeedCommit,
          finalHash: typeof dadosVerificacao.finalHash === 'string' ? dadosVerificacao.finalHash : null,
          resultado: sorteio.resultado ? (() => { try { return JSON.parse(sorteio.resultado); } catch { return sorteio.resultado; } })() : null,
          reveladoEm: sorteio.revealedAt?.toISOString() ?? null
        } : null,
        vencedores: sorteio.vencedores.map((v: any) => ({
          posicao: v.posicao,
          dados: v.dadosVencedor ? JSON.parse(v.dadosVencedor) : null
        }))
      },
      // Verification instructions
      verificacao: {
        algoritmo: 'SHA-256',
        descricao: 'O compromisso vincula a seed do servidor, o salt, o identificador do jogo e o instante exacto do compromisso.',
        finalHash: typeof dadosVerificacao.finalHash === 'string' ? dadosVerificacao.finalHash : null,
        clientSeed: clientSeedRevelada,
        commitValido: commitRecalculado !== null
          ? commitRecalculado === sorteio.hash && commitRecalculado === sorteio.preCommitHash
          : null,
        finalHashValido: finalHashRecalculado !== null
          ? finalHashRecalculado === dadosVerificacao.finalHash
          : null,
        passos: [
          '1. Obtenha a seed do servidor revelada, commit.salt, jogo.id e commit.timestamp.',
          '2. Calcule SHA256(`${seed}:${commit.clientSeedCommit || "no-client-seed"}:${commit.salt}:${jogo.id}:${commit.timestamp}`).',
          '3. Compare o resultado com commit.hash. Deve coincidir exactamente.',
          '4. Calcule SHA256(`${seed}:${clientSeed || "no-client-seed"}`) e compare com finalHash.',
          '5. Reproduza a selecção do vencedor com o algoritmo e o tipo de jogo publicados.'
        ]
      }
    }

    return NextResponse.json(verificationData)
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Error fetching verification data:', error)
    return NextResponse.json(
      { error: 'Erro interno do servidor' },
      { status: 500 }
    )
  }
}