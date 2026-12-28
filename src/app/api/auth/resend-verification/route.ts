import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { checkRateLimit, createRateLimitResponse, rateLimitConfigs } from '@/lib/rate-limit';
import {
  EMAIL_VERIFICATION_PURPOSE,
  EMAIL_VERIFICATION_RESEND_TTL_MS,
  generateEmailVerificationToken,
  sendEmailVerificationEmail,
} from '@/lib/email-verification';
import { logCRUD as logAudit, getClientIP } from '@/lib/audit';

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const rateResult = await checkRateLimit(
      `resend-verification:${user.id}`,
      rateLimitConfigs.resendVerification
    );
    if (!rateResult.allowed) {
      return createRateLimitResponse(rateResult.resetTime);
    }

    if (user.emailVerificado) {
      return NextResponse.json({ error: 'Email já verificado' }, { status: 400 });
    }

    const { token, tokenHash, expires } = generateEmailVerificationToken(
      EMAIL_VERIFICATION_RESEND_TTL_MS
    );

    const tokenRecord = await prisma.$transaction(async (tx) => {
      await tx.passwordReset.updateMany({
        where: { userId: user.id, used: false, purpose: EMAIL_VERIFICATION_PURPOSE },
        data: { used: true },
      });
      return tx.passwordReset.create({
        data: {
          userId: user.id,
          token: tokenHash,
          purpose: EMAIL_VERIFICATION_PURPOSE,
          expires,
        },
      });
    });

    let sent = false;
    try {
      sent = await sendEmailVerificationEmail({
        to: user.email,
        nome: user.nome,
        token,
        expiresLabel: '30 minutos',
        intro: 'Foi pedido um novo email de verificação para a sua conta Aldeias Games.',
        footer: 'Se não pediu este email, ignore-o.',
      });
    } catch (emailError) {
      console.error('Erro ao enviar email de verificação:', emailError);
      sent = false;
    }

    if (!sent) {
      await prisma.passwordReset
        .delete({ where: { id: tokenRecord.id } })
        .catch(() => undefined);
      return NextResponse.json(
        { error: 'Não foi possível enviar o email de verificação. Tente novamente mais tarde.' },
        { status: 503 }
      );
    }

    logAudit(
      user.id,
      'verification_resent',
      'user',
      user.id,
      null,
      getClientIP(request),
      request.headers.get('user-agent') || undefined
    );

    return NextResponse.json({ sent: true });
  } catch (error) {
    console.error('Erro ao reenviar verificação de email:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
