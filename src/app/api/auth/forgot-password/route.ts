import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { checkRateLimit, createRateLimitResponse, getClientIdentifier, rateLimitConfigs } from '@/lib/rate-limit';
import crypto from 'crypto';

export async function POST(request: NextRequest) {
  try {
    // Rate limiting: 3 pedidos por hora
    const clientId = getClientIdentifier(request);
    const rateResult = await checkRateLimit(clientId, rateLimitConfigs.forgotPassword);
    if (!rateResult.allowed) {
      return createRateLimitResponse(rateResult.resetTime);
    }

    const body = await request.json();
    const { email } = body;

    if (!email) {
      return NextResponse.json({ error: 'Email é obrigatório' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, nome: true, email: true },
    });

    // Mensagem genérica - não revelar se email existe
    const genericMessage = 'Se o email existir, receberá um link de recuperação';

    if (!user) {
      return NextResponse.json({
        success: true,
        message: genericMessage,
      });
    }

    // Gerar token e hash
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expires = new Date(Date.now() + 15 * 60 * 1000); // 15 minutos

    // Invalidar tokens anteriores e criar o novo token na mesma transacção.
    // O token em claro só segue no email; a BD guarda apenas SHA-256.
    await prisma.$transaction(async (tx) => {
      await tx.passwordReset.updateMany({
        where: { userId: user.id, used: false, purpose: "password_reset" },
        data: { used: true },
      });
      await tx.passwordReset.create({
        data: {
          userId: user.id,
          token: tokenHash,
          purpose: "password_reset",
          expires,
        },
      });
    });

    const resetUrl = `${process.env.NEXT_PUBLIC_APP_URL}/reset-password?token=${token}`;

    try {
      await sendEmail({
        to: user.email,
        subject: 'Recuperação de Palavra-passe - Aldeias Games',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2>Recuperação de Palavra-passe</h2>
            <p>Olá ${user.nome},</p>
            <p>Recebemos um pedido para recuperação da sua palavra-passe.</p>
            <p>Clique no botão abaixo para criar uma nova palavra-passe:</p>
            <a href="${resetUrl}" style="display: inline-block; background: #6366f1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 16px 0;">
              Recuperar Palavra-passe
            </a>
            <p>Este link expira em 15 minutos.</p>
            <p>Se não pediu esta recuperação, ignore este email.</p>
          </div>
        `,
      });
    } catch (emailError) {
      console.error('Erro ao enviar email:', emailError);
    }

    return NextResponse.json({
      success: true,
      message: genericMessage,
    });
  } catch (error) {
    console.error('Erro ao processar pedido de recuperação:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}