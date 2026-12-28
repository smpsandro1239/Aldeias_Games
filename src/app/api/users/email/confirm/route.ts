import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { emailChangeConfirmSchema } from '@/lib/validations';
import { checkRateLimit, createRateLimitResponse, rateLimitConfigs } from '@/lib/rate-limit';
import { logCRUD as logAudit, getClientIP } from '@/lib/audit';

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const rateResult = await checkRateLimit(
      `email-change-confirm:${user.id}`,
      rateLimitConfigs.emailChangeConfirm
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

    const validation = emailChangeConfirmSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: validation.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const { token } = validation.data;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const now = new Date();

    const record = await prisma.emailChangeToken.findUnique({
      where: { tokenHash },
    });

    if (!record) {
      return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
    }

    if (record.userId !== user.id) {
      return NextResponse.json(
        { error: 'Token não pertence a este utilizador' },
        { status: 403 }
      );
    }

    if (record.usedAt) {
      return NextResponse.json({ error: 'Token já foi utilizado' }, { status: 400 });
    }

    if (record.expiresAt <= now) {
      return NextResponse.json({ error: 'Token expirou' }, { status: 400 });
    }

    const novoEmail = record.novoEmail.toLowerCase();

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.emailChangeToken.updateMany({
        where: {
          id: record.id,
          userId: user.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        throw new Error('EMAIL_CHANGE_TOKEN_ALREADY_USED_OR_EXPIRED');
      }

      const conflitos = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "users"
        WHERE LOWER("email") = ${novoEmail} AND "id" <> ${user.id}
        LIMIT 1
      `;
      if (conflitos.length > 0) {
        throw new Error('EMAIL_CHANGE_EMAIL_IN_USE');
      }

      await tx.user.update({
        where: { id: user.id },
        data: { email: novoEmail, emailVerificado: false },
      });

      await tx.refreshToken.updateMany({
        where: { userId: user.id, revoked: false },
        data: { revoked: true },
      });

      await tx.emailChangeToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
    });

    logAudit(
      user.id,
      'email_changed',
      'user',
      user.id,
      { emailAnterior: user.email, emailNovo: novoEmail },
      getClientIP(request),
      request.headers.get('user-agent') || undefined
    );

    return NextResponse.json({
      success: true,
      message: 'Email alterado com sucesso',
      email: novoEmail,
      emailVerificado: false,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'EMAIL_CHANGE_TOKEN_ALREADY_USED_OR_EXPIRED') {
        return NextResponse.json({ error: 'Token já utilizado ou expirado' }, { status: 409 });
      }
      if (error.message === 'EMAIL_CHANGE_EMAIL_IN_USE') {
        return NextResponse.json({ error: 'Este email já está em uso' }, { status: 409 });
      }
    }
    if ((error as { code?: string })?.code === 'P2002') {
      return NextResponse.json({ error: 'Este email já está em uso' }, { status: 409 });
    }
    console.error('Erro ao confirmar alteração de email:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
