import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock('@/lib/db', () => ({ prisma: prismaMock }));
vi.mock('@/lib/auth', () => ({
  generateToken: vi.fn(),
  setAuthCookie: vi.fn(),
  verifyToken: vi.fn(),
}));
vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { handleOAuthCallback } from '@/lib/oauth-handler';

describe('OAuth — verificação explícita do email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'provider-access-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ));
  });

  it.each([
    ['claim ausente', undefined],
    ['claim false', false],
    ['claim string true', 'true'],
  ])('rejeita Google quando email_verified é %s', async (_label, emailVerified) => {
    const request = new NextRequest(
      'https://aldeiasgame.test/api/auth/google/callback?code=oauth-code&state=valid-state',
      { headers: { cookie: 'google_oauth_state=valid-state' } },
    );

    const response = await handleOAuthCallback(request, 'google', {
      clientId: 'google-client',
      clientSecret: 'google-secret',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      providerName: 'google',
      providerIdField: 'googleId',
      getUserData: async () => ({
        email: 'person@example.com',
        name: 'Person',
        providerId: 'google-subject',
        email_verified: emailVerified as boolean | undefined,
      }),
    });

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('error=unverified_email');
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('não presume que um claim ausente significa email verificado', async () => {
    const request = new NextRequest(
      'https://aldeiasgame.test/api/auth/google/callback?code=oauth-code&state=valid-state',
      { headers: { cookie: 'google_oauth_state=valid-state' } },
    );

    const response = await handleOAuthCallback(request, 'google', {
      clientId: 'google-client',
      clientSecret: 'google-secret',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      providerName: 'google',
      providerIdField: 'googleId',
      getUserData: async () => ({
        email: 'person@example.com',
        providerId: 'google-subject',
      }),
    });

    expect(response.headers.get('location')).toContain('error=unverified_email');
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });
});
