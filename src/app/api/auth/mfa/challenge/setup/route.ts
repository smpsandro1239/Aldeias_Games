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
    if (!user || !['super_admin', 'aldeia_admin'].includes(user.role) || user.role !== challenge.role) {
      return NextResponse.json({ error: 'Conta administrativa inválida.' }, { status: 403 });
    }

    const current = await prisma.twoFactorAuth.findUnique({
      where: { userId: user.id },
      select: { enabled: true, secret: true },
    });
    if (current?.enabled) {
      return NextResponse.json({ error: 'MFA já está activo. Inicie um novo processo de autenticação.' }, { status: 409 });
    }

    // GET pode ser repetido por refresh, retries ou React Strict Mode.
    // Reutilizar o segredo pendente evita invalidar o QR Code já apresentado.
    let secret = current?.secret || '';
    if (!secret) {
      secret = generateMFASecret();
      try {
        if (current) {
          const saved = await prisma.twoFactorAuth.updateMany({
            where: { userId: user.id, enabled: false, secret: current.secret },
            data: { secret, lastUsedToken: null },
          });
          if (saved.count !== 1) {
            const latest = await prisma.twoFactorAuth.findUnique({
              where: { userId: user.id },
              select: { enabled: true, secret: true },
            });
            if (!latest || latest.enabled || !latest.secret) {
              return NextResponse.json({ error: 'A configuração MFA foi alterada. Reinicie o processo.' }, { status: 409 });
            }
            secret = latest.secret;
          }
        } else {
          await prisma.twoFactorAuth.create({
            data: { userId: user.id, secret, enabled: false, lastUsedToken: null },
          });
        }
      } catch (error) {
        // Duas chamadas simultâneas podem disputar a criação única.
        const latest = await prisma.twoFactorAuth.findUnique({
          where: { userId: user.id },
          select: { enabled: true, secret: true },
        });
        if (!latest || latest.enabled || !latest.secret) throw error;
        secret = latest.secret;
      }
    }

    const qrCode = await generateMFAQRCode(user.email, secret);
    const response = NextResponse.json({ success: true, qrCode, secret });
    response.headers.set('Cache-Control', 'no-store, private');
    return response;
  } catch (error) {
    console.error('MFA challenge setup error:', error);
    return NextResponse.json({ error: 'Não foi possível iniciar a configuração MFA.' }, { status: 500 });
  }
}
