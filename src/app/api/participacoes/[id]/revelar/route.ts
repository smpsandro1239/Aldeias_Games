import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';

interface Context {
  params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    const user = await getFullUserFromRequest(request);

    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const participacao = await prisma.participacao.findUnique({
      where: { id },
    });

    if (!participacao) return NextResponse.json({ error: 'Não encontrada' }, { status: 404 });

    if (participacao.userId !== user.id) {
       return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    if (participacao.revelado) {
       return NextResponse.json({ error: 'Já revelada' }, { status: 400 });
    }

    // A condição composta torna a revelação atómica: duas chamadas concorrentes
    // não podem ambas concluir com sucesso nem alterar uma participação de outro dono.
    const updated = await prisma.participacao.updateMany({
      where: {
        id,
        userId: user.id,
        revelado: false,
      },
      data: {
        revelado: true,
        dataRevelacao: new Date(),
      },
    });

    if (updated.count !== 1) {
      return NextResponse.json(
        { error: 'A participação já foi revelada ou deixou de estar disponível.' },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
