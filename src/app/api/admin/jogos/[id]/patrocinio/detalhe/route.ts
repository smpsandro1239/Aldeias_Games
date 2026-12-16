import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { authorizeSponsorJogo } from "@/lib/sponsorship/route-auth";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  try {
    const { id: jogoId } = await context.params;
    const auth = await authorizeSponsorJogo(request, jogoId);
    if (auth.response) return auth.response;

    const [sponsors, history] = await Promise.all([
      prisma.patrocinadorJogo.findMany({
        where: { jogoId, aldeiaId: auth.jogo.evento.aldeiaId },
        include: {
          logoCleanups: {
            select: { id: true, blobKey: true, deleteAfter: true, createdAt: true },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.auditLog.findMany({
        where: {
          aldeiaId: auth.jogo.evento.aldeiaId,
          resource: "PatrocinadorJogo",
          resourceId: {
            in: await prisma.patrocinadorJogo.findMany({
              where: { jogoId, aldeiaId: auth.jogo.evento.aldeiaId },
              select: { id: true },
            }).then((items) => items.map((item) => item.id)),
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    return NextResponse.json({ data: sponsors, history });
  } catch (error) {
    console.error("[F7] GET detalhe patrocínio:", error);
    return NextResponse.json({ error: "Erro ao obter detalhe dos patrocínios" }, { status: 500 });
  }
}
