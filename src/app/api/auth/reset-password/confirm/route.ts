import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { hash } from 'bcryptjs';
import { checkRateLimit, createRateLimitResponse, getClientIdentifier, rateLimitConfigs } from '@/lib/rate-limit';
import crypto from 'crypto';

export async function POST(request: NextRequest) {
  try {
    // Rate limiting: 5 tentativas por hora
    const clientId = getClientIdentifier(request);
    const rateResult = await checkRateLimit(clientId, rateLimitConfigs.resetPassword);
    if (!rateResult.allowed) {
      return createRateLimitResponse(rateResult.resetTime);
    }

    const body = await request.json();
    const { token, novaPassword } = body;

    if (!token || !novaPassword) {
      return NextResponse.json(
        { error: 'Token e nova password são obrigatórios' },
        { status: 400 }
      );
    }

    // Validar complexidade da password (min 12 chars, maiúscula, minúscula, número, especial)
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{12,}$/;
    if (!passwordRegex.test(novaPassword)) {
      return NextResponse.json(
        { error: 'Password deve ter pelo menos 12 caracteres e conter: 1 maiúscula, 1 minúscula, 1 número e 1 carácter especial' },
        { status: 400 }
      );
    }

    // Hash do token recebido para comparar com o armazenado
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const reset = await prisma.passwordReset.findUnique({
      where: { token: tokenHash },
    });

    if (!reset) {
      return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
    }

    // FIX (segurança, A01-013): finalidade diferenciada — um token de
    // verificação de email NUNCA pode redefinir a password.
    if (reset.purpose !== 'password_reset') {
      return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
    }

    if (reset.used) {
      return NextResponse.json({ error: 'Token já foi utilizado' }, { status: 400 });
    }

    if (new Date() > reset.expires) {
      return NextResponse.json({ error: 'Token expirou' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { id: reset.userId },
    });

    if (!user) {
      return NextResponse.json({ error: 'Utilizador não encontrado' }, { status: 400 });
    }

    const hashedPassword = await hash(novaPassword, 12);

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      // Claim condicional: só um pedido concorrente pode consumir o token.
      const claimed = await tx.passwordReset.updateMany({
        where: {
          id: reset.id,
          purpose: 'password_reset',
          used: false,
          expires: { gt: now },
        },
        data: { used: true },
      });
      if (claimed.count !== 1) {
        throw new Error('PASSWORD_RESET_TOKEN_ALREADY_USED_OR_EXPIRED');
      }

      await tx.user.update({
        where: { id: reset.userId },
        data: { password: hashedPassword },
      });

      // Uma alteração de password invalida todas as sessões existentes.
      await tx.refreshToken.updateMany({
        where: { userId: reset.userId, revoked: false },
        data: { revoked: true },
      });
    });

    return NextResponse.json({
      success: true,
      message: 'Password alterada com sucesso',
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'PASSWORD_RESET_TOKEN_ALREADY_USED_OR_EXPIRED') {
      return NextResponse.json({ error: 'Token já utilizado ou expirado' }, { status: 409 });
    }
    console.error('Erro ao redefinir password:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
