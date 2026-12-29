import { NextRequest, NextResponse } from 'next/server';
import {
  getRefreshTokenFromCookie,
  validateRefreshToken,
  rotateRefreshToken,
  generateToken,
  setAuthCookie,
  setRefreshTokenCookie,
  clearAuthCookie,
  clearRefreshTokenCookie,
  revokeAllRefreshTokens,
} from '@/lib/auth';
import { prisma } from '@/lib/db';
import { getSessionMetadata } from '@/lib/sessions';

// POST - Renovar access token usando refresh token com rotação
export async function POST(request: NextRequest) {
  try {
    const refreshToken = getRefreshTokenFromCookie(request);

    if (!refreshToken) {
      return NextResponse.json(
        { error: 'Refresh token não fornecido' },
        { status: 401 }
      );
    }

    // Rotacionar: revoga o antigo e cria um novo (com metadata de sessão)
    const metadata = getSessionMetadata(request);
    const newRefreshToken = await rotateRefreshToken(refreshToken, {
      device: metadata.device,
      ip: metadata.ip,
      lastUsedAt: new Date(),
    });

    if (!newRefreshToken) {
      const denied = NextResponse.json(
        { error: 'Refresh token inválido ou expirado' },
        { status: 401 }
      );
      clearAuthCookie(denied);
      clearRefreshTokenCookie(denied);
      return denied;
    }

    // Buscar dados do utilizador com o novo token
    const validation = await validateRefreshToken(newRefreshToken);
    if (!validation) {
      return NextResponse.json(
        { error: 'Erro ao validar novo token' },
        { status: 500 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: validation.userId },
      select: {
        id: true,
        email: true,
        nome: true,
        telefone: true,
        role: true,
        aldeiaId: true,
        aldeia: true,
        notificacoesEmail: true,
        onboardingCompleted: true,
        deletedAt: true,
      },
    });

    if (!user || user.deletedAt) {
      await revokeAllRefreshTokens(validation.userId);
      const denied = NextResponse.json(
        { error: 'Sessão inválida ou conta desactivada' },
        { status: 401 }
      );
      clearAuthCookie(denied);
      clearRefreshTokenCookie(denied);
      return denied;
    }

    const isAdmin = user.role === 'super_admin' || user.role === 'aldeia_admin';
    if (isAdmin) {
      const tfa = await prisma.twoFactorAuth.findUnique({
        where: { userId: user.id },
        select: { enabled: true },
      });
      if (!validation.mfaVerified || !tfa?.enabled) {
        await revokeAllRefreshTokens(user.id);
        const denied = NextResponse.json(
          { error: 'É necessária uma autenticação MFA completa para renovar uma sessão administrativa.' },
          { status: 401 }
        );
        clearAuthCookie(denied);
        clearRefreshTokenCookie(denied);
        return denied;
      }
    }

    // Gerar novo access token
    const accessToken = await generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      aldeiaId: user.aldeiaId || undefined,
      ...(isAdmin ? { mfaVerified: true } : {}),
    });

    const response = NextResponse.json({
      success: true,
      message: 'Token renovado com sucesso',
      user: {
        id: user.id,
        email: user.email,
        nome: user.nome,
        telefone: user.telefone,
        role: user.role,
        aldeiaId: user.aldeiaId,
        aldeia: user.aldeia,
        notificacoesEmail: user.notificacoesEmail,
        onboardingCompleted: user.onboardingCompleted,
      },
    });

    setAuthCookie(response, accessToken);
    setRefreshTokenCookie(response, newRefreshToken);

    return response;
  } catch (error) {
    console.error('Erro ao renovar token:', error);
    return NextResponse.json(
      { error: 'Erro interno do servidor' },
      { status: 500 }
    );
  }
}
