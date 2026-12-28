import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest, verifyPassword } from '@/lib/auth';
import { emailChangeRequestSchema } from '@/lib/validations';
import { checkRateLimit, createRateLimitResponse, rateLimitConfigs } from '@/lib/rate-limit';
import { sendEmail } from '@/lib/email';
import { logCRUD as logAudit, getClientIP } from '@/lib/audit';
import { escapeHtml } from '@/lib/utils';

const TOKEN_EXPIRY_MS = 30 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const rateResult = await checkRateLimit(
      `email-change:${user.id}`,
      rateLimitConfigs.emailChange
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

    const validation = emailChangeRequestSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: validation.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const { novoEmail, passwordAtual } = validation.data;

    const userAtual = await prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, nome: true, email: true, password: true },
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

    if (userAtual.email.toLowerCase() === novoEmail) {
      return NextResponse.json(
        { error: 'O novo email deve ser diferente do email atual' },
        { status: 400 }
      );
    }

    const conflitos = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "users" WHERE LOWER("email") = ${novoEmail} LIMIT 1
    `;
    if (conflitos.length > 0) {
      return NextResponse.json(
        { error: 'Este email já está em uso' },
        { status: 409 }
      );
    }

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TOKEN_EXPIRY_MS);

    const tokenRecord = await prisma.$transaction(async (tx) => {
      await tx.emailChangeToken.deleteMany({
        where: { userId: user.id, usedAt: null },
      });
      return tx.emailChangeToken.create({
        data: {
          userId: user.id,
          novoEmail,
          tokenHash,
          expiresAt,
        },
      });
    });

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const confirmUrl = `${appUrl}/confirmar-email?token=${token}`;
    const safeNome = escapeHtml(userAtual.nome);
    const safeNovoEmail = escapeHtml(novoEmail);

    let sent = false;
    try {
      sent = await sendEmail({
        to: novoEmail,
        subject: 'Confirme o seu novo email - Aldeias Games',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2>Confirmação de alteração de email</h2>
            <p>Olá ${safeNome},</p>
            <p>Foi pedido que o email da sua conta Aldeias Games seja alterado para <strong>${safeNovoEmail}</strong>.</p>
            <p>Clique no botão abaixo para confirmar esta alteração:</p>
            <a href="${confirmUrl}" style="display: inline-block; background: #6366f1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 16px 0;">
              Confirmar novo email
            </a>
            <p>Este link expira em 30 minutos.</p>
            <p>Se não pediu esta alteração, ignore este email.</p>
          </div>
        `,
      });
    } catch (emailError) {
      console.error('Erro ao enviar email de confirmação de alteração:', emailError);
      sent = false;
    }

    if (!sent) {
      await prisma.emailChangeToken
        .delete({ where: { id: tokenRecord.id } })
        .catch(() => undefined);
      return NextResponse.json(
        { error: 'Não foi possível enviar o email de confirmação. Tente novamente mais tarde.' },
        { status: 503 }
      );
    }

    try {
      const notificado = await sendEmail({
        to: userAtual.email,
        subject: 'Pedido de alteração de email - Aldeias Games',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2>Pedido de alteração de email</h2>
            <p>Olá ${safeNome},</p>
            <p>Foi feito um pedido para alterar o email da sua conta Aldeias Games para <strong>${safeNovoEmail}</strong>.</p>
            <p>A alteração só será efetivada depois de o novo endereço ser confirmado. O email atual permanece ativo até lá.</p>
            <p>Se não reconhece este pedido, altere a sua palavra-passe imediatamente e contacte o suporte.</p>
          </div>
        `,
      });
      if (!notificado) {
        console.warn('Email de notificação de alteração não enviado para o endereço atual');
      }
    } catch (emailError) {
      console.error('Erro ao enviar notificação de alteração de email:', emailError);
    }

    logAudit(
      user.id,
      'email_change_requested',
      'user',
      user.id,
      { novoEmail },
      getClientIP(request),
      request.headers.get('user-agent') || undefined
    );

    return NextResponse.json({
      success: true,
      message: 'Foi enviado um email de confirmação para o novo endereço. O link expira em 30 minutos.',
    });
  } catch (error) {
    console.error('Erro ao pedir alteração de email:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
