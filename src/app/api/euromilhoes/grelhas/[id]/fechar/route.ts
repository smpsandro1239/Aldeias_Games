import { prisma } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { getFullUserFromRequest } from "@/lib/auth";
import { requirePermission } from "@/lib/rbac/checkPermission";
import { requireAldeiaAccess } from "@/lib/auth/requireAldeiaAccess";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
     const { id } = await params;

    const grelha = await prisma.grelhaEuromilhoes.findUnique({
      where: { id },
      include: { jogo: { include: { evento: { select: { aldeiaId: true } } } } },
    });

    if (!grelha) {
      return NextResponse.json({ error: "Grelha não encontrada" }, { status: 404 });
    }

    const aldeiaId = grelha.jogo.evento?.aldeiaId;
    if (!aldeiaId) {
      return NextResponse.json({ error: "Jogo sem aldeia proprietária válida" }, { status: 409 });
    }
    const tenantDenied = await requireAldeiaAccess(user.id, aldeiaId);
    if (tenantDenied) return tenantDenied;
    // SUPER_ADMIN tem bypass global explícito; os restantes exigem MANAGE_ALDEIA nesta aldeia.
    if (user.role !== "super_admin") {
      const permissionDenied = await requirePermission(user.id, "MANAGE_ALDEIA", aldeiaId);
      if (permissionDenied) return permissionDenied;
    }

    if (grelha.estado !== "aberta") {
      return NextResponse.json(
        { error: "Só é possível fechar grelhas com estado 'aberta'" },
        { status: 400 }
      );
    }

    // Se bloqueioData já passou, o fecho manual pode ser feito mesmo assim
    // (o bloqueio só impede novas participações)

    const updated = await prisma.grelhaEuromilhoes.update({
      where: { id },
      data: {
        estado: "preenchida",
        dataFecho: new Date(),
      },
    });

    // Mark the parent jogo as finalizado if all grelhas are closed
    const remainingAbertas = await prisma.grelhaEuromilhoes.count({
      where: { jogoId: grelha.jogoId, estado: "aberta" },
    });

    if (remainingAbertas === 0 && !grelha.jogo.isFinalizado) {
      await prisma.jogo.update({
        where: { id: grelha.jogoId },
        data: { isFinalizado: true },
      });
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error("Error closing grelha:", error);
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
