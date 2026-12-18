import crypto from 'crypto';
import { GameHandler, JogoWithEvento, ParticipacaoRequestData } from './types';
import { Prisma } from '@prisma/client';
import { toCents } from '@/lib/money';

interface RaspadinhaPremio {
  nome: string;
  valor?: number;
  percentagem?: number;
  valorDinheiroAlternativeCents?: number;
  /** Campo legado aceite apenas ao ler configurações antigas. */
  valorDinheiroAlternative?: number;
}

interface RaspadinhaConfig {
  premios: RaspadinhaPremio[];
  [key: string]: unknown;
}

interface RaspadinhaOutcome {
  hasWin: boolean;
  winningPrize: RaspadinhaPremio | null;
  roll: number;
}

/** Validação partilhada pela criação e edição de raspadinhas. */
export function validateRaspadinhaLimits(configuracao: unknown): string | null {
  let config: Record<string, unknown>;
  try {
    config = typeof configuracao === 'string'
      ? JSON.parse(configuracao)
      : (configuracao as Record<string, unknown>) || {};
  } catch {
    return 'A configuração de limites da raspadinha não é JSON válido.';
  }

  const maxGanhadores = config.maxGanhadores;
  if (maxGanhadores !== undefined && maxGanhadores !== null &&
      (typeof maxGanhadores !== 'number' || !Number.isSafeInteger(maxGanhadores) || maxGanhadores < 0)) {
    return 'maxGanhadores tem de ser um inteiro positivo ou zero (sem limite).';
  }

  const maxPremioTotalCents = config.maxPremioTotalCents;
  if (maxPremioTotalCents !== undefined && maxPremioTotalCents !== null &&
      (typeof maxPremioTotalCents !== 'number' || !Number.isSafeInteger(maxPremioTotalCents) || maxPremioTotalCents < 0)) {
    return 'maxPremioTotalCents tem de ser um inteiro não negativo.';
  }

  const maxPremioTotal = config.maxPremioTotal;
  if (maxPremioTotal !== undefined && maxPremioTotal !== null &&
      (typeof maxPremioTotal !== 'number' || !Number.isFinite(maxPremioTotal) || maxPremioTotal < 0)) {
    return 'maxPremioTotal tem de ser um valor monetário finito e não negativo.';
  }
  if (typeof maxPremioTotal === 'number') {
    try {
      if (!Number.isSafeInteger(toCents(maxPremioTotal))) {
        return 'maxPremioTotal excede o limite monetário suportado.';
      }
    } catch {
      return 'maxPremioTotal excede o limite monetário suportado.';
    }
  }
  return null;
}

/** Devolve apenas contagens por tier; nunca expõe a ordem do pool. */
export function getRaspadinhaPoolRestante(configuracao: unknown): Array<{ nome: string; qtd: number }> {
  try {
    const config = typeof configuracao === 'string'
      ? JSON.parse(configuracao)
      : configuracao as Record<string, unknown> | null;
    const pool = config && Array.isArray(config.pool) ? config.pool : [];
    const counts = new Map<string, number>();
    for (const item of pool) {
      if (typeof item !== 'string' || item === 'Sem prémio') continue;
      counts.set(item, (counts.get(item) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([nome, qtd]) => ({ nome, qtd }));
  } catch {
    return [];
  }
}

export function validateRaspadinhaPrizeConfig(
  premios: RaspadinhaPremio[],
  stock: number,
): string | null {
  if (!Number.isSafeInteger(stock) || stock < 1) {
    return 'O stock da raspadinha tem de ser um inteiro positivo.';
  }
  if (!Array.isArray(premios) || premios.length === 0) {
    return 'A raspadinha tem de ter pelo menos um prémio configurado.';
  }

  const nomes = new Set<string>();
  let totalPercentagem = 0;
  for (const premio of premios) {
    if (!premio || typeof premio.nome !== 'string' || premio.nome.trim().length < 2) {
      return 'Cada prémio da raspadinha tem de ter um nome com pelo menos 2 caracteres.';
    }
    const nome = premio.nome.trim();
    if (nome.toLocaleLowerCase('pt-PT') === 'sem prémio') {
      return 'O nome "Sem prémio" é reservado para bilhetes perdedores.';
    }
    if (nomes.has(nome)) return `O nome do prémio "${nome}" está duplicado.`;
    nomes.add(nome);

    const percentagem = premio.percentagem ?? 0;
    if (!Number.isFinite(percentagem) || percentagem < 0 || percentagem > 100) {
      return `A percentagem do prémio "${nome}" tem de estar entre 0 e 100.`;
    }
    totalPercentagem += percentagem;

    const valorCents = premio.valorDinheiroAlternativeCents;
    if (valorCents !== undefined && (!Number.isSafeInteger(valorCents) || valorCents < 0)) {
      return `O valor em cêntimos do prémio "${nome}" é inválido.`;
    }
    const valorLegado = premio.valorDinheiroAlternative ?? premio.valor;
    if (valorLegado !== undefined && (!Number.isFinite(valorLegado) || valorLegado < 0)) {
      return `O valor do prémio "${nome}" é inválido.`;
    }
  }

  if (!Number.isFinite(totalPercentagem) || totalPercentagem > 100) {
    return 'A soma das percentagens dos prémios não pode exceder 100%.';
  }
  return null;
}

export function determineRaspadinhaOutcome(config: RaspadinhaConfig, forceLoss = false): RaspadinhaOutcome {
  const premios = config.premios || [];
  const rollInt = crypto.randomInt(0, 10000);
  const roll = rollInt / 10000;

  if (forceLoss) {
    return { hasWin: false, winningPrize: null, roll };
  }

  let cumulativeBp = 0;
  for (const premio of premios) {
    const probBp = Math.round((premio.percentagem || 0) * 100);
    cumulativeBp += probBp;
    if (rollInt < cumulativeBp) {
      const valorCents = premio.valorDinheiroAlternativeCents
        ?? toCents(premio.valorDinheiroAlternative ?? premio.valor ?? 0);
      // Tier de 0€ representa um bilhete perdedor, nunca um prémio reclamável.
      return valorCents > 0
        ? { hasWin: true, winningPrize: premio, roll }
        : { hasWin: false, winningPrize: null, roll };
    }
  }

  return { hasWin: false, winningPrize: null, roll };
}

// Pool de prémios — sorteio sem reposição.
// O número total de prémios é round(stock × percentagem total / 100).
// Os maiores restos distribuem as unidades entre tiers sem truncar sempre
// os últimos prémios; empates são resolvidos criptograficamente. O pool é
// depois baralhado com Fisher-Yates criptográfico.
export function buildRaspadinhaPool(premios: RaspadinhaPremio[], stock: number): string[] {
  const validationError = validateRaspadinhaPrizeConfig(premios, stock);
  if (validationError) throw new Error(validationError);

  const totalPercentagem = premios.reduce((sum, premio) => sum + (premio.percentagem ?? 0), 0);
  const targetPrizeCount = Math.round(stock * totalPercentagem / 100);
  const allocations = premios.map((premio) => {
    const quota = stock * (premio.percentagem ?? 0) / 100;
    return {
      nome: (premio.valorDinheiroAlternativeCents
        ?? toCents(premio.valorDinheiroAlternative ?? premio.valor ?? 0)) > 0
        ? premio.nome
        : 'Sem prémio',
      quantidade: Math.floor(quota),
      resto: quota - Math.floor(quota),
      tieBreak: crypto.randomBytes(4).readUInt32BE(0),
    };
  });

  // Método dos maiores restos: distribui as unidades restantes pelo maior
  // resto fracionário, com desempate criptográfico (não favorece a ordem dos tiers).
  const restantes = targetPrizeCount - allocations.reduce((sum, item) => sum + item.quantidade, 0);
  const prioridade = [...allocations].sort((a, b) => b.resto - a.resto || a.tieBreak - b.tieBreak);
  for (let i = 0; i < restantes; i++) prioridade[i].quantidade += 1;

  const pool: string[] = [];
  for (const allocation of allocations) {
    for (let i = 0; i < allocation.quantidade; i++) pool.push(allocation.nome);
  }
  while (pool.length < stock) pool.push('Sem prémio');

  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

// Consome um item aleatório do pool (sem reposição). "Sem prémio" → perde;
// nome de prémio → ganha o prémio correspondente da lista configurada.
export function drawFromPool(pool: string[], premios: RaspadinhaPremio[]): RaspadinhaOutcome {
  if (!Array.isArray(pool) || pool.length === 0) {
    return { hasWin: false, winningPrize: null, roll: 0 };
  }
  const len = pool.length;
  const idx = crypto.randomInt(0, len);
  const [item] = pool.splice(idx, 1);
  if (item === 'Sem prémio') return { hasWin: false, winningPrize: null, roll: idx / len };
  const candidate = premios.find((p) => p.nome === item) || null;
  const candidateValueCents = candidate
    ? candidate.valorDinheiroAlternativeCents
      ?? toCents(candidate.valorDinheiroAlternative ?? candidate.valor ?? 0)
    : 0;
  const winningPrize = candidateValueCents > 0 ? candidate : null;
  return {
    hasWin: winningPrize !== null,
    winningPrize,
    roll: len > 0 ? idx / len : 0,
  };
}

export function buildGridFromOutcome(outcome: RaspadinhaOutcome, config: RaspadinhaConfig): RaspadinhaPremio[] {
  const premios = config.premios || [];
  const grid: RaspadinhaPremio[] = [];

  if (premios.length === 0) {
    return Array.from({ length: 9 }, () => ({ nome: 'Sem prémio', valorDinheiroAlternativeCents: 0 }));
  }

  if (outcome.hasWin && outcome.winningPrize) {
    const winningPrize = outcome.winningPrize;
    for (let i = 0; i < 3; i++) grid.push({ ...winningPrize });

    const otherPrizes = premios.filter((p) => p.nome !== winningPrize.nome);
    const fillerPool = otherPrizes.length > 0 ? otherPrizes : premios;

    for (let i = 0; i < 6; i++) {
      const pick = fillerPool[crypto.randomInt(0, fillerPool.length)];
      grid.push({ ...pick });
    }

    const counts = new Map<string, number>();
    grid.forEach((p) => counts.set(p.nome, (counts.get(p.nome) || 0) + 1));

    for (const [nome, count] of counts) {
      if (nome !== winningPrize.nome && count >= 3) {
        const idx = grid.findIndex((p) => p.nome === nome);
        if (idx !== -1) {
          grid[idx] = { ...fillerPool[crypto.randomInt(0, fillerPool.length)] };
        }
      }
    }
  } else {
    const maxPerPrize = 2;
    const counts = new Map<string, number>();

    for (let i = 0; i < 9; i++) {
      let attempts = 0;
      while (attempts < 50) {
        const pick = premios[crypto.randomInt(0, premios.length)];
        const currentCount = counts.get(pick.nome) || 0;
        if (currentCount < maxPerPrize) {
          grid.push({ ...pick });
          counts.set(pick.nome, currentCount + 1);
          break;
        }
        attempts++;
      }
      if (i >= grid.length) {
        grid.push({ nome: 'Sem prémio', valorDinheiroAlternativeCents: 0 });
      }
    }
  }

  for (let i = grid.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [grid[i], grid[j]] = [grid[j], grid[i]];
  }

  return grid;
}

function generateSeed(): string {
  return crypto.randomBytes(32).toString('hex');
}

function generateHash(seed: string, resultado: string, salt: string, timestamp?: string): string {
  const data = timestamp
    ? `${seed}:${resultado}:${salt}:${timestamp}`
    : `${seed}:${resultado}:${salt}`;
  return crypto.createHash('sha256').update(data).digest('hex');
}

function parseConfig(jogo: JogoWithEvento): RaspadinhaConfig {
  return typeof jogo.configuracao === 'string'
    ? JSON.parse(jogo.configuracao)
    : (jogo.configuracao as RaspadinhaConfig);
}

function getConfiguredPremios(jogo: JogoWithEvento) {
  const config = parseConfig(jogo);
  return config.premios || [];
}

export const raspadinhaHandler: GameHandler = {
  async validate(data: ParticipacaoRequestData, jogo: JogoWithEvento) {
    const premios = getConfiguredPremios(jogo);

    const prizeConfigError = validateRaspadinhaPrizeConfig(premios, jogo.stockInicial);
    if (prizeConfigError) throw new Error(prizeConfigError);
    const limitsError = validateRaspadinhaLimits(parseConfig(jogo));
    if (limitsError) throw new Error(limitsError);

    if (jogo.stockAtual < (data.quantidade || 1)) {
      throw new Error('Stock insuficiente');
    }
  },

  async validateInTransaction(
    tx: Prisma.TransactionClient,
    data: ParticipacaoRequestData,
    jogo: JogoWithEvento
  ) {
    const config = parseConfig(jogo);
    const maxGanhadores =
      typeof config.maxGanhadores === 'number' && Number.isSafeInteger(config.maxGanhadores) && config.maxGanhadores > 0
        ? config.maxGanhadores
        : null;

    let ganhadoresRestantes: number | null = null;
    if (maxGanhadores !== null) {
      const ganhadoresExistentes = await tx.participacao.count({
        where: {
          jogoId: jogo.id,
          ganhador: true,
          resultadoRaspe: { not: 'sem_premio' },
          estadoPagamento: { in: ['concluido', 'pendente', 'processando'] },
        },
      });
      ganhadoresRestantes = Math.max(0, maxGanhadores - ganhadoresExistentes);
    }

    const maxPremioTotalCents =
      typeof config.maxPremioTotalCents === 'number' && Number.isSafeInteger(config.maxPremioTotalCents) && config.maxPremioTotalCents > 0
        ? config.maxPremioTotalCents
        : typeof config.maxPremioTotal === 'number' && Number.isFinite(config.maxPremioTotal) && config.maxPremioTotal > 0
          ? toCents(config.maxPremioTotal)
          : null;

    let premioBudgetRestante: number | null = null;
    if (maxPremioTotalCents !== null) {
      const winningParticipacoes = await tx.participacao.findMany({
        where: {
          jogoId: jogo.id,
          ganhador: true,
          resultadoRaspe: { not: 'sem_premio' },
          estadoPagamento: { in: ['concluido', 'pendente', 'processando'] },
        },
        select: { dadosParticipacao: true },
      });

      let totalPremiosDistribuidos = 0;
      for (const participacao of winningParticipacoes) {
        try {
          const dados = JSON.parse(participacao.dadosParticipacao);
          const prizeValue = dados.winningPrize?.valorDinheiroAlternativeCents ?? 0;
          if (!Number.isSafeInteger(prizeValue) || prizeValue < 0) {
            throw new Error('PREMIO_POOL_VALOR_HISTORICO_INVALIDO');
          }
          totalPremiosDistribuidos += prizeValue;
        } catch (error) {
          if (error instanceof Error && error.message === 'PREMIO_POOL_VALOR_HISTORICO_INVALIDO') throw error;
          throw new Error('PREMIO_POOL_HISTORICO_INTEGRO_INDISPONIVEL');
        }
      }
      premioBudgetRestante = Math.max(0, maxPremioTotalCents - totalPremiosDistribuidos);
    }

    // Sorteio sem reposição: consome itens do pool de prémios configurado na
    // criação do jogo. A leitura é feita DENTRO da transação (a linha do jogo
    // está locked pelo updateMany de stock), garantindo atomicidade.
    const fresh = await tx.jogo.findUnique({
      where: { id: jogo.id },
      select: { configuracao: true },
    });
    const freshConfig = fresh
      ? (typeof fresh.configuracao === 'string' ? JSON.parse(fresh.configuracao) : fresh.configuracao) as RaspadinhaConfig
      : config;
    const pool = Array.isArray(freshConfig.pool) ? [...(freshConfig.pool as string[])] : null;

    if (!pool) {
      // Jogos legacy sem pool não permitem limitar prémio a prémio dentro do
      // mesmo pedido; falhar fechado quando um lote poderia ultrapassar os limites.
      const quantidadeSolicitada = data.quantidade || 1;
      const maiorPremioCents = (freshConfig.premios || []).reduce((max, premio) => {
        const value = premio.valorDinheiroAlternativeCents ?? 0;
        return Number.isSafeInteger(value) && value > max ? value : max;
      }, 0);
      if (
        (ganhadoresRestantes !== null && quantidadeSolicitada > ganhadoresRestantes) ||
        (premioBudgetRestante !== null && maiorPremioCents > premioBudgetRestante)
      ) {
        (data as Record<string, unknown>)._limiteAtingido = true;
      }
    }

    if (pool) {
      const results: RaspadinhaOutcome[] = [];
      const qtd = data.quantidade || 1;
      const limiteAtingido = (data as Record<string, unknown>)._limiteAtingido === true;
      for (let i = 0; i < qtd; i++) {
        if (limiteAtingido || ganhadoresRestantes === 0) {
          // O limite já foi atingido; não consumir mais prémios do pool.
          results.push({ hasWin: false, winningPrize: null, roll: 0 });
          continue;
        }

        const drawn = drawFromPool(pool, freshConfig.premios || []);
        if (drawn.hasWin && drawn.winningPrize) {
          const prizeValue = drawn.winningPrize.valorDinheiroAlternativeCents ?? 0;
          if (premioBudgetRestante !== null && prizeValue > premioBudgetRestante) {
            // O bilhete perde e o item excedente fica consumido: nunca se
            // ultrapassa o limite financeiro através de uma compra em lote.
            results.push({ hasWin: false, winningPrize: null, roll: drawn.roll });
            continue;
          }
          if (ganhadoresRestantes !== null) ganhadoresRestantes -= 1;
          if (premioBudgetRestante !== null) premioBudgetRestante -= prizeValue;
        }
        results.push(drawn);
      }
      (data as Record<string, unknown>)._poolResults = results;
      await tx.jogo.update({
        where: { id: jogo.id },
        data: { configuracao: JSON.stringify({ ...freshConfig, pool }) },
      });
    }
  },

  prepareData(data: ParticipacaoRequestData, jogo: JogoWithEvento, existing: any[] = []) {
    const config: RaspadinhaConfig = typeof jogo.configuracao === 'string'
      ? JSON.parse(jogo.configuracao)
      : jogo.configuracao as RaspadinhaConfig;
    const forceLoss = (data as Record<string, unknown>)._limiteAtingido === true;

    let outcome: RaspadinhaOutcome;
    const poolResults = (data as Record<string, unknown>)._poolResults as RaspadinhaOutcome[] | undefined;
    if (Array.isArray(poolResults) && poolResults.length > 0) {
      // Jogos com pool: cada bilhete usa o resultado já sorteado na transação.
      outcome = poolResults[existing.length] || determineRaspadinhaOutcome(config, forceLoss);
    } else {
      // Jogos antigos sem pool: fallback estatístico (probabilidade independente).
      outcome = determineRaspadinhaOutcome(config, forceLoss);
    }

    const grid = buildGridFromOutcome(outcome, config);
    const rngSeed = crypto.randomBytes(32).toString('hex');
    const uniqueSalt = crypto.randomBytes(32).toString('hex');
    const timestamp = new Date().toISOString();

    const resultadoStr = outcome.hasWin ? (outcome.winningPrize?.nome || 'sem_premio') : 'sem_premio';
    const hash = generateHash(rngSeed, resultadoStr, uniqueSalt, timestamp);

    return {
      ganhador: outcome.hasWin,
      seedRaspe: rngSeed,
      hashRaspe: hash,
      resultadoRaspe: resultadoStr,
      dadosParticipacao: JSON.stringify({
        grid,
        winningPrize: outcome.hasWin ? outcome.winningPrize : null,
        hasWin: outcome.hasWin,
        poolDrawn: Array.isArray(poolResults) && !forceLoss,
        generatedAt: timestamp,
        rngSeed,
        uniqueSalt,
        roll: outcome.roll,
      }),
    };
  },

  async postCreate(
    tx: Prisma.TransactionClient,
    _data: ParticipacaoRequestData,
    jogo: JogoWithEvento,
    participacoes: any[]
  ) {
    // Uma compra em lote pode ter bilhetes perdedores antes do vencedor.
    const participacao = participacoes.find((item) => item.ganhador);
    if (!participacao) return;

    const config = parseConfig(jogo);
    const maxGanhadores =
      typeof config.maxGanhadores === 'number' && config.maxGanhadores > 0
        ? config.maxGanhadores
        : null;
    if (maxGanhadores === null) return;

    if (participacao.estadoPagamento !== 'concluido') return;

    const ganhadoresCount = await tx.participacao.count({
      where: {
        jogoId: jogo.id,
        ganhador: true,
        resultadoRaspe: { not: 'sem_premio' },
        estadoPagamento: { in: ['concluido', 'pendente', 'processando'] },
      },
    });

    if (ganhadoresCount >= maxGanhadores) {
      const admins = await tx.user.findMany({
        where: { aldeiaId: jogo.evento.aldeiaId, role: 'aldeia_admin' },
        select: { id: true },
      });

      const vendedorIds = new Set<string>();
      if (participacao.vendedorId) {
        vendedorIds.add(participacao.vendedorId);
      }

      const notificacaoData = [
        ...admins.map((admin: { id: string }) => ({
          userId: admin.id,
          tipo: 'sistema' as const,
          titulo: 'Limite de ganhadores atingido',
          mensagem: `O jogo "${jogo.nome}" atingiu o limite de ${maxGanhadores} ganhadores. ` +
            `Os resultados individuais permanecem reservados até à revelação pelos respectivos jogadores. ` +
            `O jogo continua aberto para vendas (sem prémios adicionais).`,
          lida: false,
        })),
      ];

      for (const vid of vendedorIds) {
        notificacaoData.push({
          userId: vid,
          tipo: 'sistema' as const,
          titulo: 'Limite de ganhadores atingido',
          mensagem: `O jogo "${jogo.nome}" atingiu o limite de ${maxGanhadores} ganhadores. ` +
            `A partir de agora, todas as participações serão sem prémio. ` +
            `O jogo continua aberto para vendas.`,
          lida: false,
        });
      }

      await tx.notificacao.createMany({ data: notificacaoData });
    }
  },
};
