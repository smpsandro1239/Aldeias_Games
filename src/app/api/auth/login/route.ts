import { NextRequest, NextResponse } from 'next/server';
import { loginSchema } from '@/lib/validations';
import {
  verifyPassword,
  generateToken,
  updateLastLogin,
  logAccess,
  setAuthCookie,
  generateRefreshToken,
  setRefreshTokenCookie,
  createMfaChallenge,
  setMfaChallengeCookie,
  clearAuthCookie,
  clearRefreshTokenCookie,
} from '@/lib/auth';
import { prisma } from '@/lib/db';
import { checkRateLimit, rateLimitConfigs, createRateLimitResponse } from '@/lib/rate-limit';
import { getClientIdentifier } from '@/lib/rate-limit';
import { logger } from '@/lib/logger';

// Account lockout: bloquear após 5 falhas consecutivas
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutos

// Demo users: BLOCKED unconditionally in production regardless of env vars
const DEMO_USERS_ALLOWED = process.env.ENABLE_DEMO_USERS === 'true' && process.env.NODE_ENV !== 'production';

// L1 (Sprint 3): os emails de demonstração passam a vir de .env — já não
// estão hardcoded no bundle. O hash bcrypt da password de demo vem de
// DEMO_USER_PASSWORD_HASH (gerar com:
// node -e "console.log(require('bcryptjs').hashSync(process.argv[1], 12))" 'PASSWORD').
// Se as envs não estiverem definidas, o modo demo fica simplesmente desligado.
const DEMO_EMAILS: Record<string, Pick<DemoUser, 'id' | 'nome' | 'role' | 'aldeiaId'>> = {
  'super_admin': { id: 'user-super-admin', nome: 'Super Admin', role: 'super_admin', aldeiaId: null },
  'aldeia_admin': { id: 'user-aldeia-admin', nome: 'Aldeia Admin', role: 'aldeia_admin', aldeiaId: 'aldeia-vale-azenha' },
  'vendedor': { id: 'user-vendedor', nome: 'Vendedor', role: 'vendedor', aldeiaId: 'aldeia-vale-azenha' },
  'user': { id: 'user-jogador', nome: 'Jogador', role: 'user', aldeiaId: null },
};

function buildDemoUsers(): Record<string, DemoUser> | null {
  if (!DEMO_USERS_ALLOWED) return null;
  const passwordHash = process.env.DEMO_USER_PASSWORD_HASH;
  const emails = [
    process.env.DEMO_ADMIN_EMAIL,
    process.env.DEMO_ALDEIA_ADMIN_EMAIL,
    process.env.DEMO_PHOTOGRAPHER_EMAIL || process.env.DEMO_VENDEDOR_EMAIL,
    process.env.DEMO_PLAYER_EMAIL || process.env.DEMO_USER_EMAIL,
  ];
  // Sem hash/email configurados → modo demo desligado (sem fallback hardcoded).
  if (!passwordHash || !emails.every(Boolean)) return null;

  const roles: Array<'super_admin' | 'aldeia_admin' | 'vendedor' | 'user'> =
    ['super_admin', 'aldeia_admin', 'vendedor', 'user'];
  const out: Record<string, DemoUser> = {};
  emails.forEach((email, i) => {
    const meta = DEMO_EMAILS[roles[i]];
    out[(email as string).toLowerCase()] = {
      ...meta,
      email: (email as string).toLowerCase(),
      aldeia: null,
      emailVerificado: true,
      notificacoesEmail: true,
      passwordHash,
    };
  });
  return out;
}

type DemoUser = {
  id: string;
  email: string;
  nome: string;
  role: 'super_admin' | 'aldeia_admin' | 'vendedor' | 'user';
  aldeiaId: string | null;
  aldeia: null;
  emailVerificado: boolean;
  notificacoesEmail: boolean;
  // Hash bcrypt lido de DEMO_USER_PASSWORD_HASH (nunca em claro no código)
  passwordHash: string;
};

const demoUsers = buildDemoUsers();

async function getDemoUser(email: string, password: string): Promise<DemoUser | null> {
  if (!demoUsers) return null;
  const normalizedEmail = email.toLowerCase();
  const demoUser = demoUsers[normalizedEmail];

  if (!demoUser) return null;

  const passwordValid = await verifyPassword(password, demoUser.passwordHash);
  if (!passwordValid) return null;

  return demoUser;
}

export async function POST(request: NextRequest) {
  try {
    // Rate limiting
    const clientId = getClientIdentifier(request);
    const rateLimit = await checkRateLimit(clientId, rateLimitConfigs.login);

    if (!rateLimit.allowed) {
      return createRateLimitResponse(rateLimit.resetTime);
    }

    // Parse e validação do body
    const body = await request.json();
    const validation = loginSchema.safeParse(body);

    if (!validation.success) {
      await logAccess(
        body.email || 'unknown',
        false,
        clientId,
        request.headers.get('user-agent') || 'unknown',
        undefined,
        'Dados de login inválidos'
      );

      return NextResponse.json(
        { error: 'Dados inválidos', details: validation.error.issues },
        { status: 400 }
      );
    }

    const { email, password } = validation.data;

    const demoUser = DEMO_USERS_ALLOWED
      ? await getDemoUser(email, password)
      : null;

    if (demoUser) {
      // Contas administrativas de demonstração não podem contornar a política
      // MFA. Como são identidades sintéticas, não existe segundo factor persistido.
      if (demoUser.role === 'super_admin' || demoUser.role === 'aldeia_admin') {
        return NextResponse.json(
          { error: 'Autenticação administrativa de demonstração desactivada. Utilize uma conta administrativa real com MFA.' },
          { status: 403 }
        );
      }

      const token = await generateToken({
        userId: demoUser.id,
        email: demoUser.email,
        role: demoUser.role,
        aldeiaId: demoUser.aldeiaId || undefined,
      });

      const response = NextResponse.json({
        success: true,
        message: 'Login bem-sucedido',
        user: {
          id: demoUser.id,
          email: demoUser.email,
          nome: demoUser.nome,
          telefone: null,
          role: demoUser.role,
          aldeiaId: demoUser.aldeiaId,
          aldeia: demoUser.aldeia,
          notificacoesEmail: demoUser.notificacoesEmail,
        },
        precisaAldeia: !demoUser.aldeiaId,
        token,
      });

      setAuthCookie(response, token);
      const refreshToken = await generateRefreshToken(demoUser.id);
      setRefreshTokenCookie(response, refreshToken);
      return response;
    }

    // Buscar utilizador
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: {
        aldeia: true,
      },
    });

    if (!user || user.deletedAt) {
      await logAccess(
        email,
        false,
        clientId,
        request.headers.get('user-agent') || 'unknown',
        undefined,
        'Utilizador não encontrado ou conta desactivada'
      );

      return NextResponse.json(
        { error: 'Email ou password incorretos' },
        { status: 401 }
      );
    }

    /* removed legacy missing-user branch */
    if (false) {
      await logAccess(
        email,
        false,
        clientId,
        request.headers.get('user-agent') || 'unknown',
        undefined,
        'Utilizador não encontrado'
      );

      // Mensagem genérica para não revelar se o email existe
      return NextResponse.json(
        { error: 'Email ou password incorretos' },
        { status: 401 }
      );
    }

    // ACCOUNT LOCKOUT: Verificar se a conta está bloqueada
    const failedAttempts = user.falhasLogin || 0;
    const lastFailedLogin = user.ultimaFalhaLogin;

    if (failedAttempts >= MAX_FAILED_ATTEMPTS && lastFailedLogin) {
      const timeSinceLastFail = Date.now() - lastFailedLogin.getTime();
      if (timeSinceLastFail < LOCKOUT_DURATION_MS) {
        const remainingMs = LOCKOUT_DURATION_MS - timeSinceLastFail;
        const remainingMin = Math.ceil(remainingMs / 60000);

        logger.warn('Account locked due to too many failed attempts', {
          module: 'auth',
          userId: user.id,
          email: user.email,
          failedAttempts,
          lockoutRemaining: remainingMin,
        });

        return NextResponse.json(
          { 
            error: `Conta bloqueada. Tente novamente em ${remainingMin} minuto${remainingMin > 1 ? 's' : ''}.`,
            lockedUntil: new Date(lastFailedLogin.getTime() + LOCKOUT_DURATION_MS).toISOString(),
          },
          { status: 429 }
        );
      } else {
        // Lockout expired — reset counter
        await prisma.user.update({
          where: { id: user.id },
          data: { falhasLogin: 0, ultimaFalhaLogin: null },
        });
      }
    }

    // Verificar password
    const passwordValid = await verifyPassword(password, user.password);

    if (!passwordValid) {
      // Incrementar falhas de login
      const newFailCount = failedAttempts + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: { 
          falhasLogin: newFailCount, 
          ultimaFalhaLogin: new Date(),
        },
      });

      await logAccess(
        email,
        false,
        clientId,
        request.headers.get('user-agent') || 'unknown',
        user.id,
        `Password incorreta (tentativa ${newFailCount}/${MAX_FAILED_ATTEMPTS})`
      );

      logger.warn('Failed login attempt', {
        module: 'auth',
        userId: user.id,
        email: user.email,
        attempt: newFailCount,
        maxAttempts: MAX_FAILED_ATTEMPTS,
      });

      const remaining = MAX_FAILED_ATTEMPTS - newFailCount;
      const errorMsg = remaining > 0
        ? `Email ou password incorretos. ${remaining} tentativa${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}.`
        : 'Conta bloqueada. Contacte o suporte.';

      return NextResponse.json(
        { error: errorMsg },
        { status: 401 }
      );
    }

    // Login bem-sucedido — reset falhas
    if (failedAttempts > 0) {
      await prisma.user.update({
        where: { id: user.id },
        data: { falhasLogin: 0, ultimaFalhaLogin: null },
      });
    }

    // Verificar se email está verificado
    if (!user.emailVerificado) {
      return NextResponse.json(
        { error: 'Email não verificado. Por favor verifique o seu email antes de fazer login.' },
        { status: 403 }
      );
    }

    // Todos os administradores passam por um desafio separado da sessão.
    // Se ainda não configuraram MFA, o desafio só permite a configuração inicial.
    const requiresMfa = user.role === 'super_admin' || user.role === 'aldeia_admin';
    if (requiresMfa) {
      const tfa = await prisma.twoFactorAuth.findUnique({
        where: { userId: user.id },
        select: { enabled: true },
      });
      const stage = tfa?.enabled ? 'verify' : 'setup';
      const challenge = await createMfaChallenge(
        { id: user.id, email: user.email, role: user.role, aldeiaId: user.aldeiaId },
        stage
      );
      const response = NextResponse.json({
        requiresMfa: true,
        stage,
        message: stage === 'setup'
          ? 'É necessário configurar a autenticação de dois factores.'
          : 'É necessário validar o segundo factor.',
      });
      setMfaChallengeCookie(response, challenge);
      clearAuthCookie(response);
      clearRefreshTokenCookie(response);
      return response;
    }

    // Gerar token JWT
    const token = await generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      aldeiaId: user.aldeiaId || undefined,
    });

    // Atualizar último login
    await updateLastLogin(user.id);

    // Registar log de acesso bem-sucedido
    await logAccess(
      email,
      true,
      clientId,
      request.headers.get('user-agent') || 'unknown',
      user.id
    );

    logger.info('Login successful', {
      module: 'auth',
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    // Criar resposta com cookie httpOnly
    const response = NextResponse.json({
      success: true,
      message: 'Login bem-sucedido',
      user: {
        id: user.id,
        email: user.email,
        nome: user.nome,
        telefone: user.telefone,
        role: user.role,
        aldeiaId: user.aldeiaId as string | null,
        aldeia: user.aldeia,
        notificacoesEmail: user.notificacoesEmail,
      },
      precisaAldeia: user.role !== 'super_admin' && !user.aldeiaId,
      token,
    });

    // Definir cookie httpOnly seguro
    setAuthCookie(response, token);
    const refreshToken = await generateRefreshToken(user.id);
    setRefreshTokenCookie(response, refreshToken);

    return response;
  } catch (error) {
    logger.error('Erro no login', { module: 'auth', error });
    return NextResponse.json(
      { error: 'Erro interno do servidor' },
      { status: 500 }
    );
  }
}
