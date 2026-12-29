import { NextRequest, NextResponse } from 'next/server';
import { getFullUserFromRequest, getCurrentRefreshTokenId } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logAudit } from '@/lib/audit';

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getFullUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  const sessionId = (await params).id;

  // Check if session exists and belongs to user
  const session = await prisma.refreshToken.findUnique({
    where: { id: sessionId },
    select: { userId: true },
  });

  if (!session) {
    return NextResponse.json({ error: 'Sessão não encontrada' }, { status: 404 });
  }

  if (session.userId !== user.id) {
    return NextResponse.json({ error: 'Sessão não pertence a este utilizador' }, { status: 403 });
  }

  // Check if this is the current session — cannot revoke own session here
  const currentSessionId = await getCurrentRefreshTokenId(request);
  if (currentSessionId && sessionId === currentSessionId) {
    return NextResponse.json(
      { error: 'Não é possível terminar a sessão atual. Use logout.' },
      { status: 400 }
    );
  }

  await prisma.refreshToken.update({
    where: { id: sessionId },
    data: { revoked: true },
  });

  await logAudit({
    userId: user.id,
    action: 'session_revoked',
    resource: 'refresh_token',
    resourceId: sessionId,
  });

  return new NextResponse(null, { status: 204 });
}