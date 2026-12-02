import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { GameHandler, JogoWithEvento } from './types';
import { getOfficialTime, getNextFriday, getBloqueioData } from '@/lib/time';
import { prisma } from '@/lib/db';

function generateSeed(): string {
  return crypto.randomBytes(32).toString('hex');
}

function generateHash(seed: string, resultado: string, salt: string, timestamp?: string): string {
  const data = timestamp
    ? `${seed}:${resultado}:${salt}:${timestamp}`
    : `${seed}:${resultado}:${salt}`;
  return crypto.createHash('sha256').update(data).digest('hex');
}

function parseConfig(jogo: JogoWithEvento): Record<string, unknown> {
  if (typeof jogo.configuracao === 'string') {
    try {
      return JSON.parse(jogo.configuracao) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (jogo?.configuracao && typeof jogo.configuracao === 'object') {
    return jogo.configuracao as Record<string, unknown>;
  }
  return {};
}

function readNumeros(data: any): number[] {
  const raw = data.dadosParticipacao?.numeros ?? data.numerosSelecionados;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(raw) ? raw : [];
}

export const euromilhoesHandler: GameHandler = {
  async validate(data: any, _jogo: JogoWithEvento) {
    const numeros = readNumeros(data);
    const config = parseConfig(_jogo);
    const maxNumeros =
      typeof config.maxNumeros === 'number' && config.maxNumeros > 0
        ? Math.min(config.maxNumeros, 50)
        : 50;

    if (!Array.isArray(numeros) || numeros.length < 1 || numeros.length > maxNumeros) {
      throw new Error(`Selecione entre 1 a ${maxNumeros} números para o Euromilhões`);
    }
    for (const num of numeros) {
      if (!Number.isInteger(num) || num < 1 || num > 50) {
        throw new Error('Números devem estar entre 1 e 50');
      }
    }
    if (new Set(numeros).size !== numeros.length) {
      throw new Error('Números duplicados na seleção');
    }

    const grelhaExplicita = Boolean(data.grelhaId);
    data._grelhaExplicita = grelhaExplicita;
    const horaOficial = await getOfficialTime();
    data._horaOficialValidacao = horaOficial.toISOString();

    let grelhaAtual = null;
    if (grelhaExplicita) {
      grelhaAtual = await prisma.grelhaEuromilhoes.findUnique({ where: { id: data.grelhaId } });
      if (!grelhaAtual) throw new Error('Grelha não encontrada');
      if (grelhaAtual.jogoId !== _jogo.id) {
        throw new Error('A grelha seleccionada não pertence a este jogo');
      }
    } else if (_jogo?.id) {
      grelhaAtual = await prisma.grelhaEuromilhoes.findFirst({
        where: { jogoId: _jogo.id, estado: 'aberta' },
        orderBy: { numero: 'asc' },
      });
      if (grelhaAtual) data.grelhaId = grelhaAtual.id;
    }

    // Quando todas as grelhas estão preenchidas, a nova grelha é criada
    // dentro da transacção da venda, nunca antes do commit financeiro.
    if (!grelhaAtual) return;

    if (grelhaAtual.estado !== 'aberta') {
      throw new Error('Grelha não está disponível para participação');
    }
    if (grelhaAtual.bloqueioData && horaOficial >= grelhaAtual.bloqueioData) {
      throw new Error('Grelha bloqueada — o prazo de participação terminou');
    }

    const ocupados: number[] = JSON.parse(grelhaAtual.numerosOcupados || '[]');
    for (const num of numeros) {
      if (ocupados.includes(num)) {
        throw new Error(`O número ${num} já foi vendido nesta grelha`);
      }
    }
  },

  // A aquisição da linha do jogo ocorre antes deste handler no route. Isso
  // serializa a escolha/criação da grelha entre vendas concorrentes do mesmo jogo.
  async validateInTransaction(
    tx: Prisma.TransactionClient,
    data: any,
    jogo: JogoWithEvento
  ) {
    const numeros = readNumeros(data);
    if (numeros.length === 0) return;

    let grelhaId = data.grelhaId as string | undefined;
    if (!data._grelhaExplicita) {
      const grelhaAberta = await tx.grelhaEuromilhoes.findFirst({
        where: { jogoId: jogo.id, estado: 'aberta' },
        orderBy: { numero: 'asc' },
      });
      grelhaId = grelhaAberta?.id;

      if (!grelhaId) {
        const [ultima] = await tx.grelhaEuromilhoes.findMany({
          where: { jogoId: jogo.id },
          orderBy: { numero: 'desc' },
          take: 1,
          select: { numero: true },
        });
        const horaOficial = await getOfficialTime();
        const sorteioData = getNextFriday(horaOficial);
        const nova = await tx.grelhaEuromilhoes.create({
          data: {
            jogoId: jogo.id,
            numero: (ultima?.numero ?? 0) + 1,
            estado: 'aberta',
            numerosOcupados: '[]',
            sorteioData,
            bloqueioData: getBloqueioData(sorteioData),
          },
        });
        grelhaId = nova.id;
      }
      data.grelhaId = grelhaId;
    }

    if (!grelhaId) throw new Error('Grelha ID é obrigatório para Euromilhões');

    const grelha = await tx.grelhaEuromilhoes.findFirst({
      where: { id: grelhaId, jogoId: jogo.id },
      select: { numerosOcupados: true, estado: true, bloqueioData: true },
    });
    if (!grelha) {
      throw new Error('A grelha seleccionada não pertence a este jogo ou não existe');
    }
    if (grelha.estado !== 'aberta') {
      throw new Error('Grelha não está disponível para participação');
    }
    if (grelha.bloqueioData && (await getOfficialTime()) >= grelha.bloqueioData) {
      throw new Error('Grelha bloqueada — o prazo de participação terminou');
    }

    const ocupados: number[] = JSON.parse(grelha.numerosOcupados || '[]');
    for (const num of numeros) {
      if (ocupados.includes(num)) {
        throw new Error(`O número ${num} já foi vendido nesta grelha`);
      }
    }
  },

  // 1 participação = 1 número. O route chama prepareData uma vez por
  // participação; `existing.length` dá o índice do número desta participação.
  prepareData(data: any, _jogo: JogoWithEvento, existing: any[] = []) {
    const numerosSelecionados = readNumeros(data);
    const index = existing.length;
    const numero = numerosSelecionados[index];
    if (numero === undefined) {
      throw new Error('Número inválido na seleção');
    }

    const resultado = JSON.stringify([numero]);
    const uniqueSalt = crypto.randomBytes(32).toString('hex');
    const seed = generateSeed();
    const timestamp = new Date().toISOString();
    const hash = generateHash(seed, resultado, uniqueSalt, timestamp);

    return {
      hashParticipacao: hash,
      dadosParticipacao: JSON.stringify({ numero }),
      dadosVerificacao: JSON.stringify({ seed, timestamp, numero, uniqueSalt, hash }),
      numerosSelecionados: JSON.stringify([numero]),
      grelhaId: data.grelhaId,
    };
  },

  async postCreate(tx, data, _jogo, _participacoes) {
    const nums = readNumeros(data);
    if (data.grelhaId && nums.length > 0) {
      const grelha = await tx.grelhaEuromilhoes.findUnique({
        where: { id: data.grelhaId },
      });
      if (grelha) {
        const ocupados: number[] = JSON.parse(grelha.numerosOcupados);
        for (const num of nums) {
          if (!ocupados.includes(num)) {
            ocupados.push(num);
          }
        }
        ocupados.sort((a, b) => a - b);
        const updateData: Record<string, unknown> = { numerosOcupados: JSON.stringify(ocupados) };
        if (ocupados.length >= 50) {
          updateData.estado = 'preenchida';
          updateData.dataFecho = new Date();
        }
        await tx.grelhaEuromilhoes.update({
          where: { id: data.grelhaId },
          data: updateData as Prisma.GrelhaEuromilhoesUpdateInput,
        });
      }
    }
  },
};
