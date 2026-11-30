import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  getMfaChallengeFromCookie,
  verifyMfaChallenge,
} from '@/lib/auth';
import { generateMFASecret, generateMFAQRCode } from '@/lib/mfa';

export async function GET(request: NextRequest) {
  try {
    const rawChallenge = getMfaChallengeFromCookie(request);
    if (!rawChallenge) {
      return NextResponse.json({ error: 'Desafio MFA em falta ou expirado.' }, { status: 401 });
    }

    const challenge = await verifyMfaChallenge(rawChallenge);
    if (!challenge || challenge.stage !== 'setup') {
      return NextResponse.json({ error: 'Desafio de configuração MFA inválido.' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: challenge.userId },
      select: { id: true, email: true, role: true },
    });
    if (!user || !['super_admin', 'aldeia_admin'].includes(user.role)) {
      return NextResponse.json({ error: 'Conta administrativa inválida.' }, { status: 403 });
    }

    const current = await prisma.twoFactorAuth.findUnique({
      where: { userId: user.id },
      select: { enabled: true },
    });
    if (current?.enabled) {
      return NextResponse.json({ error: 'MFA já está activo. Inicie um novo processo de autenticação.' }, { status: 409 });
    }

    const secret = generateMFASecret();
    const qrCode = await generateMFAQRCode(user.email, secret);

    await prisma.twoFactorAuth.upsert({
      where: { userId: user.id },
      update: { secret, enabled: false, lastUsedToken: null },
      create: { userId: user.id, secret, enabled: false },
    });

    return NextResponse.json({ success: true, qrCode, secret });
  } catch (error) {
    console.error('MFA challenge setup error:', error);
    return NextResponse.json({ error: 'Não foi possível iniciar a configuração MFA.' }, { status: 500 });
  }
}
