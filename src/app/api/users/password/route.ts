import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  getFullUserFromRequest,
  verifyPassword,
  hashPassword,
  generateToken,
  generateRefreshToken,
  setAuthCookie,
  setRefreshTokenCookie,
  clearAuthCookie,
  clearRefreshTokenCookie,
} from '@/lib/auth';
import { getSessionMetadata } from '@/lib/sessions';
import { passwordSchema } from '@/lib/validations';
import { checkRateLimit, createRateLimitResponse, rateLimitConfigs } from '@/lib/rate-limit';
import { logCRUD as logAudit, getClientIP } from '@/lib/audit';

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const rateResult = await checkRateLimit(
      `password-change:${user.id}`,
      rateLimitConfigs.passwordChange
    );
    if (!rateResult.allowed) {
      return createRateLimitResponse(rateResult.resetTime);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });
    }

    const { passwordAtual, novaPassword } = (body ?? {}) as Record<string, unknown>;

    if (
      typeof passwordAtual !== 'string' ||
      typeof novaPassword !== 'string' ||
      !passwordAtual ||
      !novaPassword
    ) {
      return NextResponse.json(
        { error: 'Password atual e nova password são obrigatórias' },
        { status: 400 }
      );
    }

    const passwordValidation = passwordSchema.safeParse(novaPassword);
    if (!passwordValidation.success) {
      return NextResponse.json(
        { error: passwordValidation.error.issues[0]?.message || 'Password inválida' },
        { status: 400 }
      );
    }

    if (novaPassword === passwordAtual) {
      return NextResponse.json(
        { error: 'A nova password deve ser diferente da atual' },
        { status: 400 }
      );
    }

    const userAtual = await prisma.user.findUnique({
      where: { id: user.id },
      select: { password: true },
    });

    if (!userAtual) {
      return NextResponse.json({ error: 'Utilizador não encontrado' }, { status: 404 });
    }

    const passwordValida = await verifyPassword(passwordAtual, userAtual.password);

    if (!passwordValida) {
      return NextResponse.json(
        { error: 'Password atual está incorreta' },
        { status: 400 }
      );
    }

    const hashedPassword = await hashPassword(novaPassword);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { password: hashedPassword },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revoked: false },
        data: { revoked: true },
      }),
    ]);

    const response = NextResponse.json({
      success: true,
      message: 'Password alterada com sucesso',
    });

    try {
      const isAdmin = user.role === 'super_admin' || user.role === 'aldeia_admin';
      const token = await generateToken({
        userId: user.id,
        email: user.email,
        role: user.role,
        aldeiaId: user.aldeiaId || undefined,
        ...(isAdmin ? { mfaVerified: true } : {}),
      });
      const refreshToken = await generateRefreshToken(user.id, isAdmin, getSessionMetadata(request));
      setAuthCookie(response, token);
      setRefreshTokenCookie(response, refreshToken);
    } catch (sessionError) {
      console.error('Erro ao renovar sessão após alterar password:', sessionError);
      clearAuthCookie(response);
      clearRefreshTokenCookie(response);
    }

    logAudit(
      user.id,
      'password_change',
      'user',
      user.id,
      null,
      getClientIP(request),
      request.headers.get('user-agent') || undefined
    );

    return response;
  } catch (error) {
    console.error('Erro ao alterar password:', error);
    return NextResponse.json(
      { error: 'Erro interno do servidor' },
      { status: 500 }
    );
  }
}
