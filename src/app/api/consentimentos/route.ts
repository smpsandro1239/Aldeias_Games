import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { consentimentoSchema } from '@/lib/validations';
import { mapConsentimentoParaResposta } from '@/lib/consentimentos';
import { logCRUD as logAudit, getClientIP } from '@/lib/audit';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const consentimentos = await prisma.consentimento.findMany({
      where: { userId: user.id },
      orderBy: { tipo: 'asc' },
    });

    return NextResponse.json(consentimentos.map(mapConsentimentoParaResposta));
  } catch (error) {
    console.error('Erro ao listar consentimentos:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });
    }

    const validation = consentimentoSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: validation.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const { tipo, concedido, versaoTexto } = validation.data;
    const ip = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || undefined;

    const consentimento = await prisma.consentimento.upsert({
      where: { userId_tipo: { userId: user.id, tipo } },
      create: {
        userId: user.id,
        tipo,
        concedeu: concedido,
        versaoTexto,
        ip,
        userAgent,
      },
      update: {
        concedeu: concedido,
        versaoTexto,
        ip,
        userAgent,
      },
    });

    logAudit(
      user.id,
      'consent_changed',
      'consentimento',
      consentimento.id,
      { tipo, concedido, versaoTexto },
      ip,
      userAgent
    );

    return NextResponse.json(mapConsentimentoParaResposta(consentimento));
  } catch (error) {
    console.error('Erro ao registar consentimento:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
