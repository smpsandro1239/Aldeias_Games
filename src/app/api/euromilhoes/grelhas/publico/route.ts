import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkRateLimit, createRateLimitResponse, getClientIdentifier, rateLimitConfigs } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  try {
    const rateLimit = await checkRateLimit("euromilhoes-public:" + getClientIdentifier(request), rateLimitConfigs.api);
    if (!rateLimit.allowed) return createRateLimitResponse(rateLimit.resetTime);

    const jogoId = request.nextUrl.searchParams.get("jogoId");
    if (!jogoId) return NextResponse.json({ error: "jogoId é obrigatório" }, { status: 400 });

    const jogo = await prisma.jogo.findUnique({
      where: { id: jogoId },
      select: { id: true, tipo: true, estado: true },
    });
    if (!jogo || jogo.tipo !== "euromilhoes" || jogo.estado !== "aberto") {
      return NextResponse.json({ error: "Jogo não encontrado" }, { status: 404 });
    }

    const grelhas = await prisma.grelhaEuromilhoes.findMany({
      where: { jogoId, estado: { in: ["aberta", "preenchida"] } },
      select: {
        id: true, jogoId: true, numero: true, estado: true, numerosOcupados: true,
        premioDescricao: true, premioValorCents: true, sorteioData: true, bloqueioData: true,
      },
      orderBy: { numero: "desc" },
    });
    return NextResponse.json({ success: true, data: grelhas });
  } catch (error) {
    console.error("Erro ao listar grelhas públicas do Euromilhões:", error);
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}