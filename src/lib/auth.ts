import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import prisma from './db';
import type { Prisma } from '@prisma/client';

// Constants
// FIX (segurança): em produção os cookies de sessão passam a usar o prefixo
// __Host- / __Secure-, que obriga o browser a rejeitar cookies definidos por
// subdomínios (mitiga session-fixation / cookie-tossing via subdomínio comprometido).
export const AUTH_COOKIE_NAME =
  process.env.NODE_ENV === 'production' ? '__Host-auth-token' : 'auth-token';
export const REFRESH_COOKIE_NAME =
  process.env.NODE_ENV === 'production' ? '__Host-refresh-token' : 'refresh-token';
const COOKIE_MAX_AGE = Number(process.env.JWT_COOKIE_MAX_AGE ?? 15 * 60); // T3/A4: 15 min (era 24h)
const REFRESH_TOKEN_MAX_AGE = 7 * 24 * 60 * 60;
const MFA_CHALLENGE_TTL_SECONDS = 5 * 60;
export const MFA_CHALLENGE_COOKIE_NAME = process.env.NODE_ENV === 'production' ? '__Secure-mfa-challenge' : 'mfa-challenge'; // 7 dias em segundos
// FIX (segurança, T3/A4): access token JWT passa a expirar em 15 minutos
// (antes 24h). Sessões antigas deixam de ser aceites — utilizadores têm de
// fazer re-login após o deploy. A renovação transparente é feita pelo
// endpoint /api/auth/refresh (cookie httpOnly de refresh + interceptor axios).
const JWT_EXPIRATION = process.env.JWT_EXPIRES_IN || '15m';
const REFRESH_TOKEN_EXPIRY_DAYS = 7;

// FIX (segurança): validar o segredo JWT no ACESSO (lazy), não na importação
// do módulo — comprimento mínimo e ausência de placeholders conhecidos,
// falhando cedo (fail-fast) mas permitindo que testes definam
// process.env.JWT_SECRET após o import.
const getJwtSecretEnv = () => process.env.JWT_SECRET;
const WEAK_SECRETS = ['secret', 'changeme', 'your-secret-here', 'jwt_secret', 'devsecret'];

function validateJwtSecret(secret: string | undefined): string {
  if (!secret || secret.length < 32) {
    throw new Error(
      'JWT_SECRET é obrigatório e deve ter pelo menos 32 caracteres. Define a variável de ambiente JWT_SECRET.'
    );
  }
  if (WEAK_SECRETS.some((w) => secret.toLowerCase().includes(w))) {
    throw new Error('JWT_SECRET contém um placeholder inseguro. Genera um segredo aleatório forte.');
  }
  // L2 (Sprint 3): verificação de entropia mínima — rejeita segredos com
  // poucas personagens distintas (ex.: "aaaa...") que são triviais de forçar.
  const distinctChars = new Set(secret).size;
  if (distinctChars < 12) {
    throw new Error('JWT_SECRET tem baixa entropia (mínimo 12 caracteres distintos). Usa openssl rand -base64 48.');
  }
  return secret;
}

function getSecret(): Uint8Array {
  return new TextEncoder().encode(validateJwtSecret(getJwtSecretEnv()));
}

export interface JWTPayload {
  userId: string;
  email: string;
  role: string;
  aldeiaId?: string | null;
  mfaVerified?: boolean;
  iat?: number;
  exp?: number;
}

/**
 * Definir cookie httpOnly com o token
 */
export function setAuthCookie(response: NextResponse, token: string): void {
  response.cookies.set({
    name: AUTH_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    // T3/A4: sameSite=strict em produção (o prefixo __Host- já obriga a
    // Secure+path=/; strict elimina CSRF cross-site por envio de cookie).
    // Em dev mantém-se 'lax' para não partir OAuth local (redirects top-level).
    sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax',
    maxAge: COOKIE_MAX_AGE,
    path: '/',
  });
}

/**
 * Remover cookie de autenticação (logout)
 */
export function clearAuthCookie(response: NextResponse): void {
  response.cookies.set({
    name: AUTH_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
  });
}

/**
 * Obter token do cookie httpOnly
 */
export function getAuthTokenFromCookie(request: NextRequest): string | null {
  return request.cookies.get(AUTH_COOKIE_NAME)?.value || null;
}

/**
 * L2 (Sprint 3): custo bcrypt 10 → 12 (~4x mais resistente a brute-force;
 * login ~250ms vs ~60ms — aceitável num fluxo de autenticação).
 */
export const BCRYPT_HASH_COST = Number(process.env.BCRYPT_COST ?? 12);

/**
 * Hash de password com bcrypt
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_HASH_COST);
}

/**
 * Verificar password
 */
export async function verifyPassword(
  password: string,
  hashedPassword: string
): Promise<boolean> {
  return bcrypt.compare(password, hashedPassword);
}

/**
 * Gerar token JWT
 */
export async function generateToken(payload: Omit<JWTPayload, 'iat' | 'exp'>): Promise<string> {
   if ((payload.role === 'super_admin' || payload.role === 'aldeia_admin') && payload.mfaVerified !== true) {
     throw new Error('Não é permitido emitir uma sessão administrativa sem MFA validado.');
   }
   const token = await new SignJWT(payload)
     .setProtectedHeader({ alg: 'HS256' })
     .setIssuedAt()
     .setExpirationTime(JWT_EXPIRATION)
      .sign(getSecret());

   return token;
}

/**
 * Verificar token JWT
 */
export async function verifyToken(token: string): Promise<JWTPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    // Tokens de desafio nunca podem ser aceites como sessões normais.
    if (payload.purpose !== undefined) return null;
    return payload as unknown as JWTPayload;
  } catch {
    return null;
  }
}

export type MfaChallengeStage = 'verify' | 'setup';
export interface MfaChallengePayload {
  userId: string;
  email: string;
  role: string;
  aldeiaId?: string | null;
  purpose: 'mfa_challenge';
  stage: MfaChallengeStage;
  jti: string;
}

/**
 * Emite um desafio MFA curto, separado da sessão. O jti é registado na
 * tabela RateLimit para permitir consumo único mesmo entre instâncias.
 */
export async function createMfaChallenge(
  user: { id: string; email: string; role: string; aldeiaId?: string | null },
  stage: MfaChallengeStage
): Promise<string> {
  const crypto = await import('crypto');
  const jti = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + MFA_CHALLENGE_TTL_SECONDS * 1000);

  await prisma.rateLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  // Revogar refresh tokens emitidos antes do desafio: não podem renovar uma
  // sessão administrativa sem passar pela nova política MFA.
  await revokeAllRefreshTokens(user.id);
  await prisma.rateLimit.create({
    data: { key: `mfa-challenge:${jti}`, count: 1, expiresAt },
  });

  return new SignJWT({
    userId: user.id,
    email: user.email,
    role: user.role,
    aldeiaId: user.aldeiaId ?? undefined,
    purpose: 'mfa_challenge',
    stage,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${MFA_CHALLENGE_TTL_SECONDS}s`)
    .sign(getSecret());
}

export async function verifyMfaChallenge(token: string): Promise<MfaChallengePayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (
      payload.purpose !== 'mfa_challenge' ||
      typeof payload.jti !== 'string' ||
      typeof payload.userId !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.role !== 'string' ||
      (payload.stage !== 'verify' && payload.stage !== 'setup')
    ) return null;

    const record = await prisma.rateLimit.findUnique({
      where: { key: `mfa-challenge:${payload.jti}` },
      select: { expiresAt: true },
    });
    if (!record || record.expiresAt <= new Date()) return null;

    return payload as unknown as MfaChallengePayload;
  } catch {
    return null;
  }
}

/** Consome o desafio por compare-and-delete; apenas uma requisição vence. */
export async function consumeMfaChallenge(
  jti: string,
  prismaClient: unknown = prisma
): Promise<boolean> {
  const db = prismaClient as {
    rateLimit: {
      deleteMany: (args: {
        where: { key: string; expiresAt: { gt: Date } };
      }) => Promise<{ count: number }>;
    };
  };
  const result = await db.rateLimit.deleteMany({
    where: {
      key: `mfa-challenge:${jti}`,
      expiresAt: { gt: new Date() },
    },
  });
  return result.count === 1;
}

export function getMfaChallengeFromCookie(request: NextRequest): string | null {
  return request.cookies.get(MFA_CHALLENGE_COOKIE_NAME)?.value || null;
}

export function setMfaChallengeCookie(response: NextResponse, token: string): void {
  response.cookies.set({
    name: MFA_CHALLENGE_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: MFA_CHALLENGE_TTL_SECONDS,
    path: '/api/auth',
  });
}

export function clearMfaChallengeCookie(response: NextResponse): void {
  response.cookies.set({
    name: MFA_CHALLENGE_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 0,
    path: '/api/auth',
  });
}

/**
 * Obter utilizador a partir do request (cookie httpOnly ou Bearer token)
 */
export async function getUserFromRequest(request: NextRequest): Promise<{
  userId: string;
  email: string;
  role: string;
  aldeiaId?: string | null;
} | null> {
  let token: string | null = null;

  // Prioridade 1: Cookie httpOnly
  token = request.cookies.get(AUTH_COOKIE_NAME)?.value || null;

  // Prioridade 2: Bearer token (fallback para API clients)
  if (!token) {
    const authHeader = request.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    }
  }

  if (!token) {
    return null;
  }

  const payload = await verifyToken(token);

  if (!payload) {
    return null;
  }

  // Revalidar a função actual na BD: uma promoção posterior a admin não
  // pode herdar um JWT emitido quando a conta ainda era utilizador comum.
  const currentUser = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { role: true, deletedAt: true },
  });
  if (!currentUser || currentUser.deletedAt || currentUser.role !== payload.role) return null;

  // Sessões administrativas só são válidas após MFA e enquanto o segundo
  // factor continuar activo na conta.
  if (currentUser.role === 'super_admin' || currentUser.role === 'aldeia_admin') {
    if (payload.mfaVerified !== true) return null;
    const mfaState = await prisma.twoFactorAuth.findUnique({
      where: { userId: payload.userId },
      select: { enabled: true },
    });
    if (!mfaState?.enabled) return null;
  }

  return {
    userId: payload.userId,
    email: payload.email,
    role: payload.role,
    aldeiaId: payload.aldeiaId,
  };
}

/**
 * Obter utilizador completo a partir do request
 */
export async function getFullUserFromRequest(request: NextRequest) {
  const tokenData = await getUserFromRequest(request);
  
  if (!tokenData) {
    return null;
  }

   const user = await prisma.user.findUnique({
     where: { id: tokenData.userId },
     select: {
       id: true,
       nome: true,
       email: true,
       telefone: true,
       role: true,
       aldeiaId: true,
       saldoCents: true,
       comissaoPercentual: true,
       comissaoTotalCents: true,
       emailVerificado: true,
       notificacoesEmail: true,
       onboardingCompleted: true,
       createdAt: true,
       updatedAt: true,
       deletedAt: true,
       aldeia: true,
       userAldeiaRoles: {
         select: { aldeiaId: true },
         take: 1,
       },
     },
   });

  // Se o utilizador não existe na BD (ex: conta apagada), negar acesso.
  // Antes, fabricava um user sintético do JWT — isso Permitia acesso a contas apagadas.
  if (!user || user.deletedAt) {
    return null;
  }

  // If user has no direct aldeiaId, fallback to first userAldeiaRole
  if (!user.aldeiaId && user.userAldeiaRoles?.length > 0) {
    (user as any).aldeiaId = user.userAldeiaRoles[0].aldeiaId;
  }
  delete (user as any).userAldeiaRoles;

  return user;
}

/**
 * Verificar se o utilizador tem permissão (roles)
 */
export function hasRole(
  userRole: string,
  allowedRoles: string[]
): boolean {
  return allowedRoles.includes(userRole);
}

/**
 * Atualizar último login do utilizador
 */
export async function updateLastLogin(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { ultimoLogin: new Date() },
  });
}

/**
 * Registar log de acesso
 */
export async function logAccess(
  email: string,
  sucesso: boolean,
  ip: string,
  userAgent: string,
  userId?: string,
  motivo?: string
): Promise<void> {
  await prisma.logAcesso.create({
    data: {
      email,
      sucesso,
      ip,
      userAgent,
      userId,
      motivo,
    },
  });
}

// ============================================
// REFRESH TOKEN FUNCTIONS
// ============================================

/**
 * Gerar refresh token na BD e retornar o token string
 */
/**
 * FIX (segurança): os refresh tokens são agora armazenados apenas como hash
 * SHA-256 na base de dados. Se a BD for comprometida, os tokens reais não
 * podem ser roubados/reutilizados (padrão OWASP para tokens de longa duração).
 */
export async function hashRefreshToken(token: string): Promise<string> {
  const crypto = await import('crypto');
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface RefreshTokenMetadata {
  device?: string | null;
  ip?: string | null;
  lastUsedAt?: Date;
}

export async function generateRefreshToken(
  userId: string,
  mfaVerified = false,
  metadata?: RefreshTokenMetadata
): Promise<string> {
  const crypto = await import('crypto');
  const token = crypto.randomBytes(40).toString('hex');
  const tokenHash = await hashRefreshToken(token);
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_EXPIRY_DAYS);

  const data: Prisma.RefreshTokenUncheckedCreateInput = {
    token: tokenHash,
    userId,
    expiresAt,
    revoked: false,
    ...(metadata?.device !== undefined && { device: metadata.device }),
    ...(metadata?.ip !== undefined && { ip: metadata.ip }),
    ...(metadata?.lastUsedAt !== undefined && { lastUsedAt: metadata.lastUsedAt }),
  };

  await prisma.refreshToken.create({
    data,
  });

  // A prova MFA é associada ao hash do refresh token, não ao token em claro.
  // Tokens antigos e tokens sem prova não podem renovar sessões administrativas.
  if (mfaVerified) {
    await prisma.rateLimit.create({
      data: { key: `mfa-refresh:${tokenHash}`, count: 1, expiresAt },
    });
  }

  // Purga assíncrona (best-effort) de tokens expirados/revogados — evita
  // crescimento ilimitado da tabela e remove credenciais mortas (RGPD/higiene).
  purgeExpiredRefreshTokens().catch(() => {});

  return token;
}

/**
 * Remover refresh tokens expirados ou revogados (executado a cada rotação).
 */
export async function purgeExpiredRefreshTokens(): Promise<number> {
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'mfa-refresh:' }, expiresAt: { lt: new Date() } } });
  const result = await prisma.refreshToken.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: new Date() } },
        { revoked: true },
      ],
    },
  });
  return result.count;
}

/**
 * Definir cookie httpOnly para refresh token
 */
export function setRefreshTokenCookie(response: NextResponse, token: string): void {
  response.cookies.set({
    name: REFRESH_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: REFRESH_TOKEN_MAX_AGE,
    path: '/api/auth',
  });
}

/**
 * Remover cookie de refresh token (logout)
 */
export function clearRefreshTokenCookie(response: NextResponse): void {
  response.cookies.set({
    name: REFRESH_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 0,
    path: '/api/auth',
  });
}

/**
 * Validar refresh token na BD
 */
export async function validateRefreshToken(token: string): Promise<{ userId: string; mfaVerified: boolean } | null> {
  const tokenHash = await hashRefreshToken(token);
  const record = await prisma.refreshToken.findUnique({
    where: { token: tokenHash },
    select: { userId: true, expiresAt: true, revoked: true, user: { select: { deletedAt: true } } },
  });

  if (!record) return null;
  if (record.revoked) return null;
  if (record.user?.deletedAt) return null;
  if (new Date() > record.expiresAt) return null;

  const mfaProof = await prisma.rateLimit.findUnique({
    where: { key: `mfa-refresh:${tokenHash}` },
    select: { expiresAt: true },
  });

  return {
    userId: record.userId,
    mfaVerified: Boolean(mfaProof && mfaProof.expiresAt > new Date()),
  };
}

/**
 * Rotacionar refresh token: revogar o antigo e criar um novo.
 * FIX (segurança, A01-006): a revogação é um claim atómico (CAS) — só o
 * pedido que transitar `revoked: false → true` pode emitir o token novo.
 * Sem isto, duas requisições concorrentes com o mesmo cookie passavam ambas
 * na validação e bifurcavam a sessão em dois refresh tokens válidos.
 */
export async function rotateRefreshToken(
  oldToken: string,
  metadata?: RefreshTokenMetadata
): Promise<string | null> {
  const validation = await validateRefreshToken(oldToken);
  if (!validation) return null;

  const oldHash = await hashRefreshToken(oldToken);
  const claimed = await prisma.refreshToken.updateMany({
    where: { token: oldHash, revoked: false, expiresAt: { gt: new Date() } },
    data: { revoked: true },
  });
  if (claimed.count !== 1) return null;

  // Issue a new one (só o vencedor do claim chega aqui)
  return generateRefreshToken(validation.userId, validation.mfaVerified, metadata);
}

/**
 * Revogar todos os refresh tokens de um utilizador (logout de todas as sessões)
 */
export async function revokeAllRefreshTokens(userId: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, revoked: false },
    data: { revoked: true },
  });
}

/**
 * Obter refresh token do cookie
 */
export function getRefreshTokenFromCookie(request: NextRequest): string | null {
  return request.cookies.get(REFRESH_COOKIE_NAME)?.value || null;
}

/**
 * Identificar a sessão (RefreshToken) atual a partir do cookie de refresh.
 * O cookie contém o token em claro; a BD guarda apenas o hash SHA-256.
 */
export async function getCurrentRefreshTokenId(request: NextRequest): Promise<string | null> {
  const raw = getRefreshTokenFromCookie(request);
  if (!raw) return null;
  const tokenHash = await hashRefreshToken(raw);
  const record = await prisma.refreshToken.findUnique({
    where: { token: tokenHash },
    select: { id: true, revoked: true, expiresAt: true },
  });
  if (!record || record.revoked || record.expiresAt <= new Date()) return null;
  return record.id;
}