import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { generateToken, generateRefreshToken, setAuthCookie, setRefreshTokenCookie } from '@/lib/auth';
import { getSessionMetadata } from '@/lib/sessions';
import crypto from 'crypto';
import {
  EMAIL_VERIFICATION_PURPOSE,
  EMAIL_VERIFICATION_TTL_MS,
  generateEmailVerificationToken,
  sendEmailVerificationEmail,
} from '@/lib/email-verification';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { token } = body;

    if (!token) {
      return NextResponse.json({ error: 'Token é obrigatório' }, { status: 400 });
    }

    // Hash do token para comparar com o armazenado
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    // Procurar token na tabela de password_resets (reutilizada para email verification)
    const verification = await prisma.passwordReset.findUnique({
      where: { token: tokenHash },
    });

    if (!verification) {
      return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
    }

    // FIX (segurança, A01-013): finalidade diferenciada — um token de
    // recuperação de password NUNCA pode verificar o email (emitiria sessão).
    if (verification.purpose !== EMAIL_VERIFICATION_PURPOSE) {
      return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
    }

    if (verification.used) {
      return NextResponse.json({ error: 'Token já foi utilizado' }, { status: 400 });
    }

    if (new Date() > verification.expires) {
      return NextResponse.json({ error: 'Token expirou. Por favor registe-se novamente.' }, { status: 400 });
    }

    // Claim condicional + verificação do email na mesma transacção:
    // dois pedidos concorrentes não podem consumir o mesmo token.
    const now = new Date();
    const user = await prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordReset.updateMany({
        where: {
          id: verification.id,
          purpose: EMAIL_VERIFICATION_PURPOSE,
          used: false,
          expires: { gt: now },
        },
        data: { used: true },
      });
      if (claimed.count !== 1) {
        throw new Error('EMAIL_VERIFICATION_TOKEN_ALREADY_USED_OR_EXPIRED');
      }

      return tx.user.update({
        where: { id: verification.userId },
        data: { emailVerificado: true },
        include: { aldeia: true },
      });
    });

    // Não criar uma sessão administrativa a partir da verificação de email.
    // A conta terá de iniciar o fluxo normal, que exige o desafio MFA.
    const isAdmin = user.role === 'super_admin' || user.role === 'aldeia_admin';
    const jwtToken = isAdmin ? null : await generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      aldeiaId: user.aldeiaId as string,
    });

    // FIX (segurança, A01-012): sessão só por cookies httpOnly — o JWT nunca
    // vai no corpo JSON (leitores de token no cliente foram removidos na
    // migração para cookies; Bearer no body reintroduziria esse risco).
    const response = NextResponse.json({
      success: true,
      requiresMfaLogin: isAdmin,
      message: 'Email verificado com sucesso',
      user: {
        id: user.id,
        email: user.email,
        nome: user.nome,
        telefone: user.telefone,
        role: user.role,
        aldeiaId: user.aldeiaId,
        aldeia: user.aldeia,
        emailVerificado: true,
      },
    });
    if (jwtToken) {
      setAuthCookie(response, jwtToken);
      setRefreshTokenCookie(
        response,
        await generateRefreshToken(user.id, false, getSessionMetadata(request))
      );
    }
    return response;
  } catch (error) {
    if (error instanceof Error && error.message === 'EMAIL_VERIFICATION_TOKEN_ALREADY_USED_OR_EXPIRED') {
      return NextResponse.json({ error: 'Token já utilizado ou expirado' }, { status: 409 });
    }
    console.error('Erro ao verificar email:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

// Reenviar email de verificação
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { email } = body;

    if (!email) {
      return NextResponse.json({ error: 'Email é obrigatório' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    // Mensagem genérica
    const genericMessage = 'Se o email existir e não estiver verificado, receberá um novo email de verificação';

    if (!user || user.emailVerificado) {
      return NextResponse.json({ success: true, message: genericMessage });
    }

    // Invalidar tokens anteriores (só desta finalidade)
    await prisma.passwordReset.updateMany({
      where: { userId: user.id, used: false, purpose: EMAIL_VERIFICATION_PURPOSE },
      data: { used: true },
    });

    // Gerar novo token (32 bytes, hash SHA-256, 24h)
    const { token, tokenHash, expires } = generateEmailVerificationToken(EMAIL_VERIFICATION_TTL_MS);

    await prisma.passwordReset.create({
      data: {
        userId: user.id,
        token: tokenHash,
        purpose: EMAIL_VERIFICATION_PURPOSE,
        expires,
      },
    });

    // Enviar email
    try {
      await sendEmailVerificationEmail({
        to: user.email,
        nome: user.nome,
        token,
        expiresLabel: '24 horas',
        intro: 'Foi pedido um novo email de verificação para a sua conta Aldeias Games.',
        footer: 'Se não pediu este email, ignore-o.',
      });
    } catch (emailError) {
      console.error('Erro ao enviar email:', emailError);
    }

    return NextResponse.json({ success: true, message: genericMessage });
  } catch (error) {
    console.error('Erro ao reenviar verificação:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
