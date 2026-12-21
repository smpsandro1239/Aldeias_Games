// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { buildPreSaleCommit, persistPreSaleCommit } from '@/lib/sorteio-commit';
import { matchesPoioWinningCoordinate } from '@/lib/poio-utils';

const auth = vi.hoisted(() => ({ user: null as any }));
vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: async () => auth.user,
}));
vi.mock('@/lib/rbac/checkPermission', () => ({ requirePermission: async () => null }));

import { POST as postSorteio } from '@/app/api/sorteios/route';

describe('Poio reveal coordinate matching', () => {
  const winning = { letra: 'A', numero: 1 };

  it('reconhece o formato canónico persistido pela compra dentro de coordenadas', () => {
    expect(matchesPoioWinningCoordinate({ coordenadas: [{ letra: 'A', numero: 1 }] }, winning)).toBe(true);
  });

  it('mantém compatibilidade ASCII com coordenadas legacy {x, y}', () => {
    expect(matchesPoioWinningCoordinate({ coordenadas: [{ x: 1, y: 1 }] }, winning)).toBe(true);
  });

  it('mantém compatibilidade com coordenada canónica no root', () => {
    expect(matchesPoioWinningCoordinate({ letra: 'A', numero: 1 }, winning)).toBe(true);
  });

  it('interpreta coordenadas legacy segundo a tabela de letras customizada', () => {
    expect(matchesPoioWinningCoordinate(
      { coordenadas: [{ x: 1, y: 1 }] },
      { letra: 'X', numero: 1 },
      ['X', 'Y', 'Z'],
    )).toBe(true);
    expect(matchesPoioWinningCoordinate(
      { coordenadas: [{ x: 1, y: 1 }] },
      { letra: 'A', numero: 1 },
      ['X', 'Y', 'Z'],
    )).toBe(false);
    expect(matchesPoioWinningCoordinate(
      { coordenadas: [{ x: 4, y: 1 }] },
      { letra: 'D', numero: 1 },
      ['X', 'Y', 'Z'],
    )).toBe(false);
  });

  it('preserva letras customizadas não ASCII em coordenadas canónicas', () => {
    const greekWinning = { letra: 'α', numero: 1 };
    expect(matchesPoioWinningCoordinate(
      { letra: 'α', numero: 1 },
      greekWinning,
      ['α', 'β', 'γ'],
    )).toBe(true);
    expect(matchesPoioWinningCoordinate(
      { coordenadas: [{ letra: 'Α', numero: 1 }] },
      greekWinning,
      ['α', 'β', 'γ'],
    )).toBe(true);
  });
});

const postgres = process.env.DATABASE_URL?.startsWith('postgresql://');
describe.skipIf(!postgres)('POST /api/sorteios — integração real PostgreSQL', () => {
  const suffix = `poio-reveal-${process.pid}-${Date.now()}`;
  let aldeia: any;
  let evento: any;

  const makeRequest = (jogoId: string): NextRequest => ({
    json: async () => ({ jogoId }),
    headers: new Headers({
      'x-forwarded-for': '127.0.0.1',
      'user-agent': 'vitest-poio-reveal-matching',
    }),
    url: 'http://localhost:3000/api/sorteios',
  } as unknown as NextRequest);

  beforeAll(async () => {
    await prisma.$connect();
    aldeia = await prisma.aldeia.create({ data: {
      nome: `Aldeia ${suffix}`, slug: suffix, tipoOrganizacao: 'aldeia',
      telefone: '912345678', email: `${suffix}@teste.invalid`, morada: 'Rua de Teste, 1',
    }});
    evento = await prisma.evento.create({ data: {
      nome: `Evento ${suffix}`, slug: `evento-${suffix}`,
      dataInicio: new Date('2026-01-01T00:00:00.000Z'),
      dataFim: new Date('2028-01-01T00:00:00.000Z'),
      aldeiaId: aldeia.id,
    }});
  });

  afterAll(async () => {
    auth.user = null;
    await prisma.$disconnect();
  });

  async function revealFixture(
    label: string,
    letter: string,
    dadosParticipacao: Record<string, unknown>,
  ) {
    const jogo = await prisma.jogo.create({ data: {
      nome: `Poio ${label} ${suffix}`,
      tipo: 'poio_da_vaca',
      configuracao: JSON.stringify({ letras: [letter], numerosPorLetra: 1 }),
      dimensoesCampo: JSON.stringify({ x: 1, y: 1 }),
      precoCents: 100,
      stockInicial: 1,
      stockAtual: 0,
      estado: 'fechado',
      dataSorteio: new Date(Date.now() - 60_000),
      eventoId: evento.id,
      aldeiaId: aldeia.id,
      modoSorteio: 'app',
    }});
    // Cada reveal usa um super_admin distinto para não partilhar a quota
    // de rate-limit da rota entre cenários de integração independentes.
    const revealAdmin = await prisma.user.create({ data: {
      nome: `Super Admin ${suffix} ${label}`,
      email: `admin-${suffix}-${label}@teste.invalid`,
      password: 'not-used', role: 'super_admin', aldeiaId: aldeia.id, saldoCents: 0,
    }});
    const commit = buildPreSaleCommit(jogo.id);
    await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
      jogoId: jogo.id,
      userId: revealAdmin.id,
      aldeiaId: aldeia.id,
      jogoNome: jogo.nome,
      commit,
    }));
    const participacao = await prisma.participacao.create({ data: {
      jogoId: jogo.id,
      userId: revealAdmin.id,
      dadosParticipacao: JSON.stringify(dadosParticipacao),
      valorPagoCents: 100,
      metodoPagamento: 'dinheiro',
      estadoPagamento: 'concluido',
      dataPagamento: new Date(),
    }});

    auth.user = { ...revealAdmin, role: 'super_admin' };
    const response = await postSorteio(makeRequest(jogo.id));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.vencedorId).toBe(participacao.id);
    expect(body.resultado).toBe(`${letter}1`);

    const [winner, audit, persistedParticipation] = await Promise.all([
      prisma.vencedorSorteio.findFirst({ where: { sorteio: { jogoId: jogo.id } } }),
      prisma.auditLog.findFirst({ where: { action: 'sorteio.reveal', resourceId: jogo.id } }),
      prisma.participacao.findUniqueOrThrow({ where: { id: participacao.id } }),
    ]);
    expect(winner).not.toBeNull();
    expect(JSON.parse(winner!.dadosVencedor).participacaoId).toBe(participacao.id);
    expect(audit).not.toBeNull();
    expect(persistedParticipation.ganhador).toBe(true);
  }

  it('revela e persiste vencedor para o formato legacy {x,y} ASCII A1', async () => {
    await revealFixture('legacy-ascii', 'A', { coordenadas: [{ x: 1, y: 1 }] });
  });

  it('revela e persiste vencedor para o formato legacy {x,y} usando cfg.letras customizada', async () => {
    await revealFixture('legacy-custom', 'X', { coordenadas: [{ x: 1, y: 1 }] });
  });

  it('revela coordenada legacy com letras gregas configuradas', async () => {
    await revealFixture('legacy-greek', 'α', { coordenadas: [{ x: 1, y: 1 }] });
  });

  it('revela coordenada canónica root-level com letras gregas configuradas', async () => {
    await revealFixture('root-greek', 'α', { letra: 'α', numero: 1 });
  });

  it('revela e persiste vencedor para coordenada canónica root-level', async () => {
    await revealFixture('root', 'A', { letra: 'A', numero: 1 });
  });

  it('revela e persiste vencedor para coordenada canónica no array', async () => {
    await revealFixture('canonical', 'A', { coordenadas: [{ letra: 'A', numero: 1 }] });
  });
});
