import { NextResponse } from 'next/server';

/**
 * Este endpoint antigo aceitava email + backup code sem prova de password
 * nem desafio MFA associado. O fluxo seguro passou para
 * POST /api/auth/mfa/challenge/verify, protegido por cookie de desafio
 * HttpOnly emitido apenas depois da validação do primeiro factor.
 */
export async function POST() {
  return NextResponse.json(
    { error: 'Endpoint descontinuado. Inicie sessão e conclua o desafio MFA.' },
    { status: 410 }
  );
}
