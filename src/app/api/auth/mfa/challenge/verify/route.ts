import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  clearMfaChallengeCookie,
  generateRefreshToken,
  generateToken,
  getMfaChallengeFromCookie,
  setAuthCookie,
  setRefreshTokenCookie,
  verifyMfaChallenge,
} from '@/lib/auth';
import { completeMfaChallenge } from '@/lib/mfa-challenge';
import { updateLastLogin, logAccess } from '@/lib/auth';
import { checkRateLimit, rateLimitConfigs, createRateLimitResponse } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const rawChallenge = getMfaChallengeFromCookie(request);
    if (!rawChallenge) {
      return NextResponse.json({ error: 'Desafio MFA em falta ou expirado.' }, { status: 401 });
    }

    const challenge = await verifyMfaChallenge(rawChallenge);
    if (!challenge) {
      return NextResponse.json({ error: 'Desafio MFA inválido ou expirado.' }, { status: 401 });
    }

    const rateLimit = await checkRateLimit(`mfa-challenge:${challenge.userId}`, rateLimitConfigs.twoFactor);
    if (!rateLimit.allowed) return createRateLimitResponse(rateLimit.resetTime);

    const body = await request.json().catch(() => ({}));
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!/^([0-9]{6}|[A-HJ-NP-Z2-9]{8})$/i.test(code)) {
      return NextResponse.json({ error: 'Introduza um código TOTP de 6 dígitos ou um código de recuperação.' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { id: challenge.userId },
      select: {
        id: true, email: true, nome: true, telefone: true, role: true,
        aldeiaId: true, aldeia: true, notificacoesEmail: true, onboardingCompleted: true,
      },
    });
    if (!user || !['super_admin', 'aldeia_admin'].includes(user.role) || user.role !== challenge.role) {
      return NextResponse.json({ error: 'A conta já não tem autorização administrativa.' }, { status: 403 });
    }

    const completion = await completeMfaChallenge({
      jti: challenge.jti,
      userId: user.id,
      stage: challenge.stage,
      code,
    });

    if (completion.status === 'invalid') {
      const { handle2FAFailure } = await import('@/lib/lockout');
      await handle2FAFailure(user.id);
      if (challenge.stage === 'setup') {
        await logAccess(user.email, false, 'unknown', request.headers.get('user-agent') || 'unknown', user.id, 'Código TOTP de configuração inválido');
      }
      return NextResponse.json({ error: 'Código MFA inválido ou já utilizado.' }, { status: 401 });
    }
    if (completion.status === 'conflict') {
      return NextResponse.json({ error: 'O estado MFA foi alterado. Reinicie o processo de autenticação.' }, { status: 409 });
    }
    if (completion.status === 'challenge_used') {
      return NextResponse.json({ error: 'Este desafio MFA já foi utilizado ou expirou.' }, { status: 409 });
    }

    const backupCodes = completion.backupCodes;

      if (tfa?.enabled || !tfa?.secret) {
        return NextResponse.json({ error: 'A configuração MFA já não está pendente.' }, { status: 409 });
      }
      if (!/^[0-9]{6}$/.test(code)) {
        return NextResponse.json({ error: 'A configuração inicial exige um código TOTP de 6 dígitos.' }, { status: 400 });
      }

      valid = await verifyMFAOTPOnce(code, user.id, prisma);
      if (!valid) {
        const { handle2FAFailure } = await import('@/lib/lockout');
        await handle2FAFailure(user.id);
        await logAccess(user.email, false, 'unknown', request.headers.get('user-agent') || 'unknown', user.id, 'Código TOTP de configuração inválido');
        return NextResponse.json({ error: 'Código TOTP inválido ou já utilizado.' }, { status: 401 });
      }

      const enabled = await prisma.twoFactorAuth.updateMany({
        where: { userId: user.id, enabled: false, secret: tfa.secret },
        data: { enabled: true },
      });
      if (enabled.count !== 1) {
        return NextResponse.json({ error: 'Não foi possível activar o MFA. Reinicie a configuração.' }, { status: 409 });
      }
      try {
        backupCodes = await setupBackupCodes(user.id);
      } catch (backupError) {
        console.error('MFA activado, mas não foi possível gerar backup codes:', backupError);
      }
    } else {
      if (!tfa?.enabled || !tfa.secret) {
        return NextResponse.json({ error: 'MFA não está activo. Reinicie a configuração.' }, { status: 409 });
      }

      if (/^[0-9]{6}$/.test(code)) {
        valid = await verifyMFAOTPOnce(code, user.id, prisma);
      } else {
        valid = await verifyBackupCode(user.id, code, prisma);
      }
      if (!valid) {
        const { handle2FAFailure } = await import('@/lib/lockout');
        await handle2FAFailure(user.id);
        return NextResponse.json({ error: 'Código MFA inválido ou já utilizado.' }, { status: 401 });
      }
    }


    await updateLastLogin(user.id);
    await logAccess(user.email, true, 'unknown', request.headers.get('user-agent') || 'unknown', user.id, 'Autenticação MFA concluída');
    const accessToken = await generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      aldeiaId: user.aldeiaId || undefined,
      mfaVerified: true,
    });
    const refreshToken = await generateRefreshToken(user.id, true);

    const redirectTo = !user.onboardingCompleted
      ? '/onboarding'
      : user.role === 'super_admin'
        ? '/admin'
        : '/aldeia/dashboard';

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id, email: user.email, nome: user.nome, telefone: user.telefone,
        role: user.role, aldeiaId: user.aldeiaId, aldeia: user.aldeia,
        notificacoesEmail: user.notificacoesEmail,
      },
      redirectTo,
      backupCodes,
    });
    setAuthCookie(response, accessToken);
    setRefreshTokenCookie(response, refreshToken);
    clearMfaChallengeCookie(response);
    return response;
  } catch (error) {
    console.error('MFA challenge verification error:', error);
    return NextResponse.json({ error: 'Não foi possível concluir a autenticação MFA.' }, { status: 500 });
  }
}
