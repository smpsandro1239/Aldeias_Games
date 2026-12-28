import crypto from 'crypto';
import { sendEmail } from '@/lib/email';
import { escapeHtml } from '@/lib/utils';

export const EMAIL_VERIFICATION_PURPOSE = 'email_verification';

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const EMAIL_VERIFICATION_RESEND_TTL_MS = 30 * 60 * 1000;

export interface EmailVerificationToken {
  token: string;
  tokenHash: string;
  expires: Date;
}

export function generateEmailVerificationToken(ttlMs: number): EmailVerificationToken {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expires = new Date(Date.now() + ttlMs);
  return { token, tokenHash, expires };
}

export function buildEmailVerificationUrl(token: string): string {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return `${appUrl}/auth/verify-email?token=${token}`;
}

export function buildEmailVerificationHtml(params: {
  nome: string;
  token: string;
  expiresLabel: string;
  intro: string;
  footer?: string;
}): string {
  const safeNome = escapeHtml(params.nome);
  const verifyUrl = buildEmailVerificationUrl(params.token);
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>Verificação de Email</h2>
      <p>Olá ${safeNome},</p>
      <p>${escapeHtml(params.intro)}</p>
      <p>Clique no botão abaixo para verificar o seu email:</p>
      <a href="${verifyUrl}" style="display: inline-block; background: #6366f1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 16px 0;">
        Verificar Email
      </a>
      <p>Este link expira em ${escapeHtml(params.expiresLabel)}.</p>
      ${params.footer ? `<p>${escapeHtml(params.footer)}</p>` : ''}
    </div>
  `;
}

export async function sendEmailVerificationEmail(params: {
  to: string;
  nome: string;
  token: string;
  expiresLabel: string;
  intro: string;
  footer?: string;
}): Promise<boolean> {
  return sendEmail({
    to: params.to,
    subject: 'Verificação de Email - Aldeias Games',
    html: buildEmailVerificationHtml({
      nome: params.nome,
      token: params.token,
      expiresLabel: params.expiresLabel,
      intro: params.intro,
      footer: params.footer,
    }),
  });
}
