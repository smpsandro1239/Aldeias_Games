import { prisma } from '@/lib/db';
import { consumeMfaChallenge } from '@/lib/auth';
import { generateBackupCodeSet, verifyBackupCode, verifyMFAOTPOnce } from '@/lib/mfa';

export type MfaChallengeCompletion =
  | { status: 'success'; backupCodes?: string[] }
  | { status: 'invalid' }
  | { status: 'conflict' }
  | { status: 'challenge_used' };

class ChallengeAlreadyConsumed extends Error {}
class MfaStateChanged extends Error {}

/**
 * Consome factor e desafio na mesma transacção. A ordem de escrita é
 * TwoFactorAuth -> RateLimit. Se o desafio já tiver sido consumido, o
 * rollback repõe qualquer factor alterado nesta transacção.
 */
export async function completeMfaChallenge(input: {
  jti: string;
  userId: string;
  stage: 'verify' | 'setup';
  code: string;
}): Promise<MfaChallengeCompletion> {
  const backupSet = input.stage === 'setup' ? generateBackupCodeSet(10) : undefined;

  try {
    return await prisma.$transaction(async (tx) => {
      const tfa = await tx.twoFactorAuth.findUnique({ where: { userId: input.userId } });

      if (input.stage === 'setup') {
        if (!tfa || tfa.enabled || !tfa.secret || !/^[0-9]{6}$/.test(input.code)) {
          return { status: 'conflict' as const };
        }

        const valid = await verifyMFAOTPOnce(input.code, input.userId, tx);
        if (!valid) return { status: 'invalid' as const };

        const enabled = await tx.twoFactorAuth.updateMany({
          where: {
            userId: input.userId,
            enabled: false,
            secret: tfa.secret,
            lastUsedToken: input.code,
          },
          data: { enabled: true, backupCodes: backupSet!.serializedHashes },
        });
        if (enabled.count !== 1) throw new MfaStateChanged();
      } else {
        if (!tfa?.enabled || !tfa.secret) return { status: 'conflict' as const };

        const valid = /^[0-9]{6}$/.test(input.code)
          ? await verifyMFAOTPOnce(input.code, input.userId, tx)
          : await verifyBackupCode(input.userId, input.code, tx);
        if (!valid) return { status: 'invalid' as const };
      }

      const consumed = await consumeMfaChallenge(input.jti, tx);
      if (!consumed) throw new ChallengeAlreadyConsumed();

      return {
        status: 'success' as const,
        ...(backupSet ? { backupCodes: backupSet.codes } : {}),
      };
    });
  } catch (error) {
    if (error instanceof ChallengeAlreadyConsumed) return { status: 'challenge_used' };
    if (error instanceof MfaStateChanged) return { status: 'conflict' };
    throw error;
  }
}
