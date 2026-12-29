import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto'; // T2/A3: timingSafeEqual na validação do state OAuth
import { generateToken, setAuthCookie, generateRefreshToken, setRefreshTokenCookie, createMfaChallenge, setMfaChallengeCookie, clearAuthCookie, clearRefreshTokenCookie } from '@/lib/auth';
import { getSessionMetadata } from '@/lib/sessions';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { verifyToken } from '@/lib/auth';
import type { User } from '@prisma/client';
import { verifyAppleIdToken } from '@/lib/apple-auth';

/**
 * Generic OAuth callback handler for providers like Google and Apple
 * Handles the common logic: code exchange, token verification, user lookup/creation, account linking
 */
export async function handleOAuthCallback(
  request: NextRequest,
  provider: 'google' | 'apple',
  options: {
    clientId: string;
    clientSecret: string | (() => Promise<string>);
    tokenUrl: string;
    redirectUri?: string;
    scope?: string;
    // Provider-specific function to get user data from token response
    getUserData: (tokenData: Record<string, unknown>) => Promise<{ email?: string | null; name?: string | null; providerId: string; email_verified?: boolean | string | null }>;
    // Field in User model to store the provider ID
    providerIdField: keyof User;
    // Provider name for logging
    providerName: string;
  }
) {
  try {
    // Google sends GET with query params, Apple sends POST with form data
    let code: string | null;
    let state: string | null;
    let error: string | null;

    if (request.method === 'GET') {
      code = request.nextUrl.searchParams.get('code');
      state = request.nextUrl.searchParams.get('state');
      error = request.nextUrl.searchParams.get('error');
    } else {
      const formData = await request.formData();
      code = formData.get('code') as string | null;
      state = formData.get('state') as string | null;
      error = formData.get('error') as string | null;
    }

    // Handle provider-specific errors
    if (error) {
      logger.error(`${options.providerName} OAuth error`, {
        module: 'auth',
        provider: options.providerName,
        error
      });
      return NextResponse.redirect(
        new URL(`/?error=${options.providerName}_sign_in_failed`, request.url)
      );
    }

    // CSRF protection using state parameter
    const storedState = request.cookies.get(`${options.providerName.toLowerCase()}_oauth_state`)?.value;

    // FIX (segurança, T2/A3): comparação com timingSafeEqual em vez de `!==`.
    // Compara primeiro os comprimentos (timingSafeEqual lança RangeError se
    // os buffers tiverem tamanhos diferentes) e depois o conteúdo byte-a-byte
    // em tempo constante — mitiga timing attacks sobre o state OAuth.
    let stateValid = false;
    if (state && storedState) {
      try {
        const stateBuf = Buffer.from(state);
        const storedBuf = Buffer.from(storedState);
        stateValid =
          stateBuf.length === storedBuf.length && crypto.timingSafeEqual(stateBuf, storedBuf);
      } catch {
        stateValid = false;
      }
    }
    if (!stateValid) {
      logger.warn(`Invalid ${options.providerName} OAuth state`, {
        module: 'auth',
        provider: options.providerName,
        state,
        storedState
      });
      return NextResponse.redirect(
        new URL('/?error=invalid_state', request.url)
      );
    }

    if (!code) {
      return NextResponse.redirect(
        new URL(`/?error=missing_${options.providerName}_code`, request.url)
      );
    }

    // Exchange authorization code for tokens
    const clientSecret = typeof options.clientSecret === 'function'
      ? await options.clientSecret()
      : options.clientSecret;

    const tokenResponse = await fetch(options.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: options.clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: options.redirectUri ||
          `${request.nextUrl.origin}/api/auth/${provider}/callback`,
        ...(options.scope ? { scope: options.scope } : {}),
      }),
    });

    if (!tokenResponse.ok) {
      logger.error(`Failed to exchange ${options.providerName} auth code`, {
        module: 'auth',
        provider: options.providerName,
        status: tokenResponse.status,
        body: await tokenResponse.text(),
      });
      return NextResponse.redirect(
        new URL(`/?error=${options.providerName}_token_exchange_failed`, request.url)
      );
    }

    const tokenData = await tokenResponse.json();

    // Get user data from the provider (ID token verification happens here)
    const userData = await options.getUserData(tokenData);

    const { email, name, providerId, email_verified: emailVerifiedClaim } = userData;
    // Google OIDC define email_verified como boolean; Apple pode serializar o claim
    // como string. Nunca assumir verificação quando o claim está ausente.
    const emailVerified = emailVerifiedClaim === true ||
      (provider === 'apple' && emailVerifiedClaim === 'true');

    if (!email) {
      return NextResponse.redirect(
        new URL(`/?error=${options.providerName}_no_email`, request.url)
      );
    }

    // Não associar/criar contas com base num endereço cuja posse não foi
    // explicitamente confirmada pelo fornecedor de identidade.
    if (!emailVerified) {
      return NextResponse.redirect(
        new URL('/?error=unverified_email', request.url)
      );
    }

    // Find existing user by email (case-insensitive)
    let user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    // Prepare update data
    const updateData: Record<string, unknown> = {
      nome: name || email.split('@')[0],
      [options.providerIdField]: providerId,
      // Set authProvider if not already set
      ...(user && !user.authProvider ? { authProvider: options.providerName } : {}),
      // Always update last login
      ultimoLogin: new Date(),
    };

    // If user doesn't exist, create new one
    if (!user) {
      // FIX (segurança, T2/A3): password aleatória gerada com CSPRNG
      // (crypto.randomBytes do import top-level) em vez de Math.random
      // (PRNG previsível). A password não é usada no login OAuth, mas um
      // valor previsível permitiria takeover por password-login.
      const randomPassword = crypto.randomBytes(24).toString('base64url');
      const bcrypt = await import('bcryptjs');
      const passwordHash = await bcrypt.hash(randomPassword, 12);

      user = await prisma.user.create({
        data: {
          email: email.toLowerCase(),
          password: passwordHash,
          nome: name || email.split('@')[0],
          telefone: '+351 900 000 000', // Placeholder - will be updated in onboarding
          role: 'user', // Default role for OAuth users
          emailVerificado: emailVerified, // Só aceitar um claim de verificação explícito
          saldoCents: 0,
          authProvider: options.providerName,
          ultimoLogin: new Date(),
          onboardingCompleted: false, // New users need onboarding
          [options.providerIdField]: providerId,
        },
      });

      logger.info(`New user created via ${options.providerName} OAuth`, {
        module: 'auth',
        provider: options.providerName,
        userId: user.id,
        email: user.email,
      });
    } else {
      // Existing user - link account (account linking)
      await prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });

      logger.info(`Existing user linked with ${options.providerName} OAuth (account linking)`, {
        module: 'auth',
        provider: options.providerName,
        userId: user.id,
        email: user.email,
        providerId: providerId,
      });
    }

    const isAdmin = user.role === 'super_admin' || user.role === 'aldeia_admin';
    let token: string | null = null;
    let mfaStage: 'verify' | 'setup' | null = null;

    if (isAdmin) {
      const tfa = await prisma.twoFactorAuth.findUnique({
        where: { userId: user.id },
        select: { enabled: true },
      });
      mfaStage = tfa?.enabled ? 'verify' : 'setup';
    } else {
      token = await generateToken({
        userId: user.id,
        email: user.email,
        role: user.role,
        aldeiaId: user.aldeiaId || undefined,
      });
    }

    // Check if onboarding is needed
    const needsOnboarding = !user.onboardingCompleted;

    // Create redirect response
    let redirectUrl = new URL('/', request.url);

    if (isAdmin) {
      redirectUrl = new URL(`/mfa?stage=${mfaStage}`, request.url);
    } else if (needsOnboarding) {
      redirectUrl = new URL('/onboarding', request.url);
    } else {
      const role = user.role;
      if (role === 'vendedor') redirectUrl = new URL('/vendedor/dashboard', request.url);
      else redirectUrl = new URL('/jogador/dashboard', request.url);
    }

    const response = NextResponse.redirect(redirectUrl);

    if (isAdmin && mfaStage) {
      const challenge = await createMfaChallenge(
        { id: user.id, email: user.email, role: user.role, aldeiaId: user.aldeiaId },
        mfaStage
      );
      setMfaChallengeCookie(response, challenge);
      clearAuthCookie(response);
      clearRefreshTokenCookie(response);
    } else if (token) {
      setAuthCookie(response, token);
      const refreshToken = await generateRefreshToken(user.id, undefined, {
        ...getSessionMetadata(request),
      });
      setRefreshTokenCookie(response, refreshToken);
    }

    // Clear the state cookie
    response.cookies.set({
      name: `${options.providerName.toLowerCase()}_oauth_state`,
      value: '',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 0,
      path: '/',
    });

    logger.info(`${options.providerName} OAuth login successful`, {
      module: 'auth',
      provider: options.providerName,
      userId: user.id,
      email: user.email,
      role: user.role,
      needsOnboarding,
    });

    return response;
  } catch (error) {
    logger.error(`${options.providerName} OAuth error`, {
      module: 'auth',
      provider: options.providerName,
      error
    });
    // Generic error fallback
    return NextResponse.redirect(
      new URL('/?error=unexpected_error', request.url)
    );
  }
}