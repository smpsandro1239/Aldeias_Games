import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { authOptions } from '@/lib/auth-options';
import { prisma } from '@/lib/db';
import { verifyMFAOTPOnce } from '@/lib/mfa';

export async function POST(request: NextRequest) {
  try {
    const userData = await getUserFromRequest(request);
    if (!userData) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (userData.role === 'super_admin' || userData.role === 'aldeia_admin') {
      return NextResponse.json({ error: 'Administradores devem utilizar o fluxo de desafio MFA.' }, { status: 403 });
    }

    const body = await request.json();
    const { token } = body;

    if (!token) {
      return NextResponse.json({ error: 'Token is required' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email: userData.email },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const twoFactorAuth = await prisma.twoFactorAuth.findUnique({
      where: { userId: userData.userId },
    });
    if (!twoFactorAuth || !twoFactorAuth.secret) {
      return NextResponse.json({ error: 'MFA secret not found. Please set up MFA first.' }, { status: 400 });
    }

    // FIX (segurança): anti-replay na ativação do MFA
    const isValid = await verifyMFAOTPOnce(token, userData.userId, prisma);
    if (!isValid) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 400 });
    }

    // Enable MFA for the user, ligado ao claim atómico do código: só quem o
    // consumiu pode transitar o estado (A01-004).
    const enabled = await prisma.twoFactorAuth.updateMany({
      where: { userId: userData.userId, lastUsedToken: token },
      data: { enabled: true },
    });
    if (enabled.count !== 1) {
      return NextResponse.json({ error: 'MFA state changed. Please request a new code.' }, { status: 409 });
    }

    return NextResponse.json({ success: true, message: 'MFA enabled successfully' });
  } catch (error) {
    console.error('MFA verify error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
