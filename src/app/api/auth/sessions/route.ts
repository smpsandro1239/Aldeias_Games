import { NextRequest, NextResponse } from 'next/server';
import { getFullUserFromRequest, getCurrentRefreshTokenId } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logAudit } from '@/lib/audit';

export async function GET(request: NextRequest) {
  const user = await getFullUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  const sessions = await prisma.refreshToken.findMany({
    where: { userId: user.id, revoked: false },
    select: {
      id: true,
      device: true,
      ip: true,
      createdAt: true,
      expiresAt: true,
      lastUsedAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  const currentSessionId = await getCurrentRefreshTokenId(request);

  const formattedSessions = sessions.map(session => ({
    id: session.id,
    device: session.device || 'Desconhecido',
    ip: session.ip || '0.0.0.0',
    createdAt: session.createdAt.toISOString(),
    lastUsedAt: session.lastUsedAt?.toISOString() || 'Nunca',
    current: session.id === currentSessionId,
  }));

  return NextResponse.json(formattedSessions, { status: 200 });
}

export async function DELETE(request: NextRequest) {
  const user = await getFullUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  // Revoke all sessions except the current one
  const currentSessionId = await getCurrentRefreshTokenId(request);

  const where: { userId: string; revoked: boolean; id?: { not: string } } = {
    userId: user.id,
    revoked: false,
  };
  if (currentSessionId) {
    where.id = { not: currentSessionId };
  }

  await prisma.refreshToken.updateMany({
    where,
    data: { revoked: true },
  });

  await logAudit({
    userId: user.id,
    action: 'all_sessions_revoked',
    resource: 'refresh_token',
    resourceId: user.id,
  });

  return new NextResponse(null, { status: 204 });
}