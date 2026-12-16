// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rateLimit: {
    create: vi.fn(),
    findUnique: vi.fn(),
    deleteMany: vi.fn(),
  },
  refreshToken: {
    updateMany: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({
  default: {
    rateLimit: mocks.rateLimit,
    refreshToken: mocks.refreshToken,
  },
  prisma: {
    rateLimit: mocks.rateLimit,
    refreshToken: mocks.refreshToken,
  },
}));

process.env.JWT_SECRET = 'unit-tests-hs256-key-0123456789abcdef';

import {
  consumeMfaChallenge,
  createMfaChallenge,
  verifyMfaChallenge,
  verifyToken,
} from '@/lib/auth';

describe('MFA challenge token lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rateLimit.deleteMany.mockResolvedValue({ count: 0 });
    mocks.refreshToken.updateMany.mockResolvedValue({ count: 0 });
    mocks.rateLimit.create.mockResolvedValue({});
  });

  it('creates a short-lived setup challenge and stores its one-time identifier', async () => {
    const token = await createMfaChallenge({
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'super_admin',
      aldeiaId: null,
    }, 'setup');

    expect(token.split('.')).toHaveLength(3);
    expect(mocks.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'admin-1', revoked: false },
      data: { revoked: true },
    });
    expect(mocks.rateLimit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        key: expect.stringMatching(/^mfa-challenge:/),
        count: 1,
        expiresAt: expect.any(Date),
      }),
    }));

    const created = mocks.rateLimit.create.mock.calls[0][0].data;
    mocks.rateLimit.findUnique.mockResolvedValue({ expiresAt: created.expiresAt });
    const verified = await verifyMfaChallenge(token);
    expect(verified?.userId).toBe('admin-1');
    expect(verified?.stage).toBe('setup');
  });

  it('never accepts a challenge JWT as a normal session token', async () => {
    const token = await createMfaChallenge({
      id: 'admin-2',
      email: 'admin2@example.com',
      role: 'aldeia_admin',
    }, 'verify');
    expect(await verifyToken(token)).toBeNull();
  });

  it('consumes a challenge only once using atomic deleteMany', async () => {
    mocks.rateLimit.deleteMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    expect(await consumeMfaChallenge('jti-1')).toBe(true);
    expect(await consumeMfaChallenge('jti-1')).toBe(false);
    expect(mocks.rateLimit.deleteMany).toHaveBeenNthCalledWith(1, {
      where: {
        key: 'mfa-challenge:jti-1',
        expiresAt: { gt: expect.any(Date) },
      },
    });
  });
});
