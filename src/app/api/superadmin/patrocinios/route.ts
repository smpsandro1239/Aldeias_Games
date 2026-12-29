import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/rbac/require-role";
import { CategoriaPatrocinador, RoleName } from "@prisma/client";
import { z } from "zod";

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const denied = await requireRole(user.userId, RoleName.SUPER_ADMIN);
    if (denied) return denied;
    const params = request.nextUrl.searchParams;
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(params.get("limit") || "20", 10) || 20));
    const feePagaParam = params.get("feePaga");
    const categoriaResult = z.nativeEnum(CategoriaPatrocinador).optional().safeParse(
      params.get("categoria") ?? undefined,
    );
    if (!categoriaResult.success) {
      return NextResponse.json({ error: "Categoria inválida" }, { status: 400 });
    }
    const where: Prisma.PatrocinadorJogoWhereInput = {
      ...(params.get("aldeiaId") ? { aldeiaId: params.get("aldeiaId")! } : {}),
      ...(params.get("estado") ? { estado: params.get("estado") as Prisma.EnumEstadoPatrocinioFilter["equals"] } : {}),
      ...(feePagaParam === "true" || feePagaParam === "false" ? { feePaga: feePagaParam === "true" } : {}),
      ...(categoriaResult.data ? { categoria: categoriaResult.data } : {}),
    };
    const [data, count, sums, pending] = await Promise.all([
      prisma.patrocinadorJogo.findMany({
        where, include: { jogo: { include: { evento: { include: { aldeia: true } } } }, aldeia: true },
        orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
      }),
      prisma.patrocinadorJogo.count({ where }),
      prisma.patrocinadorJogo.aggregate({ where, _sum: { valorPagoCents: true, feeCents: true } }),
      prisma.patrocinadorJogo.aggregate({ where: { ...where, feePaga: false }, _sum: { feeCents: true } }),
    ]);
    return NextResponse.json({ data, totals: {
      count, valorPagoTotalCents: sums._sum.valorCentsPagoCents ?? 0,
      feeTotalCents: sums._sum.feeCents ?? 0, feePendenteCents: pending._sum.feeCents ?? 0,
    }, pagination: { page, limit, totalPages: Math.ceil(count / limit) } });
  } catch (error) {
    console.error("[F7] GET patrocinios:", error);
    return NextResponse.json({ error: "Erro ao listar patrocínios" }, { status: 500 });
  }
}
