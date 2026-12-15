/**
 * C2 · RONDA SEGURANÇA 1 — Health check refaz correção de status HTTP.
 *
 * Garante que o endpoint /api/health devolve:
 *   - 200 quando todos os serviços essenciais estão operacionais.
 *   - 503 quando faltam variáveis obrigatórias ou a base de dados está indisponível.
 *   - Não expõe nomes ou valores de segredos.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

// Mock prisma: queryRaw simula sucesso ou falha de ligação à BD.
// vi.hoisted permite usar a variável no factory do vi.mock (hoisted).
const mockQueryRaw = vi.hoisted(() => vi.fn().mockResolvedValue(1));
vi.mock('@/lib/db', () => ({
  prisma: { $queryRaw: mockQueryRaw },
}));

import { GET } from '@/app/api/health/route';

function makeRequest(): NextRequest {
  return new NextRequest('http://localhost:3000/api/health', { method: 'GET' });
}

async function health() {
  const res = await GET(makeRequest());
  const body = await res.json();
  return { status: res.status, body };
}

describe('GET /api/health — mapeamento de status HTTP', () => {
  const originalEnv = process.env.NODE_ENV;
  const originalJWT = process.env.JWT_SECRET;
  const originalDB = process.env.DATABASE_URL;
  const originalStripe = process.env.STRIPE_SECRET_KEY;
  const originalMbway = process.env.MBWAY_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    if (originalEnv !== undefined) process.env.NODE_ENV = originalEnv; else delete process.env.NODE_ENV;
    if (originalJWT !== undefined) process.env.JWT_SECRET = originalJWT; else delete process.env.JWT_SECRET;
    if (originalDB !== undefined) process.env.DATABASE_URL = originalDB; else delete process.env.DATABASE_URL;
    if (originalStripe !== undefined) process.env.STRIPE_SECRET_KEY = originalStripe; else delete process.env.STRIPE_SECRET_KEY;
    if (originalMbway !== undefined) process.env.MBWAY_API_KEY = originalMbway; else delete process.env.MBWAY_API_KEY;
    mockQueryRaw.mockResolvedValue(1);
  });

  afterEach(() => {
    if (originalEnv !== undefined) process.env.NODE_ENV = originalEnv; else delete process.env.NODE_ENV;
    if (originalJWT !== undefined) process.env.JWT_SECRET = originalJWT; else delete process.env.JWT_SECRET;
    if (originalDB !== undefined) process.env.DATABASE_URL = originalDB; else delete process.env.DATABASE_URL;
    if (originalStripe !== undefined) process.env.STRIPE_SECRET_KEY = originalStripe; else delete process.env.STRIPE_SECRET_KEY;
    if (originalMbway !== undefined) process.env.MBWAY_API_KEY = originalMbway; else delete process.env.MBWAY_API_KEY;
  });

  it('deve devolver 200 quando variáveis obrigatórias e BD estão operacionais', async () => {
    process.env.JWT_SECRET = 'UZ0iax4HB4+ZVnDdhe/tK/fwxvFd7zvagXuezUYbexcIFVLmLqjpOE7I6fJjv540';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    mockQueryRaw.mockResolvedValue(1);

    const { status } = await health();
    expect(status).toBe(200);
  });

  it('deve devolver 503 quando falta JWT_SECRET', async () => {
    delete process.env.JWT_SECRET;
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    mockQueryRaw.mockResolvedValue(1);

    const { status } = await health();
    expect(status).toBe(503);
  });

  it('deve devolver 503 quando falta DATABASE_URL', async () => {
    process.env.JWT_SECRET = 'UZ0iax4HB4+ZVnDdhe/tK/fwxvFd7zvagXuezUYbexcIFVLmLqjpOE7I6fJjv540';
    delete process.env.DATABASE_URL;
    mockQueryRaw.mockResolvedValue(1);

    const { status } = await health();
    expect(status).toBe(503);
  });

  it('deve devolver 503 quando a ligação à base de dados falha', async () => {
    process.env.JWT_SECRET = 'UZ0iax4HB4+ZVnDdhe/tK/fwxvFd7zvagXuezUYbexcIFVLmLqjpOE7I6fJjv540';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    mockQueryRaw.mockRejectedValue(new Error('Connection refused'));

    const { status } = await health();
    expect(status).toBe(503);
  });

  it('não expõe nomes de variáveis de ambiente nem valores de segredos no corpo da resposta', async () => {
    process.env.JWT_SECRET = 'UZ0iax4HB4+ZVnDdhe/tK/fwxvFd7zvagXuezUYbexcIFVLmLqjpOE7I6fJjv540';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    mockQueryRaw.mockResolvedValue(1);

    const { body } = await health();
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/JWT_SECRET/);
    expect(text).not.toMatch(/DATABASE_URL/);
    expect(text).not.toMatch(/STRIPE/);
    expect(text).not.toMatch(/MBWAY/);
    expect(text).not.toMatch(/sk_/);
    expect(text).not.toMatch(/whsec_/);
  });
});
