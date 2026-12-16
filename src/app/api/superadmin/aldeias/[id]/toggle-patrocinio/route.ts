import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoleName } from "@prisma/client";
import { getUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/rbac/require-role";

const schema = z.object({ enabled: z.boolean() });

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const denied = await requireRole(user.userId, RoleName.SUPER_ADMIN);
    if (denied) return denied;
    const { id } = await context.params;
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
    const aldeia = await prisma.aldeia.findUnique({ where: { id }, select: { id: true, patrocinioEnabled: true } });
    if (!aldeia) return NextResponse.json({ error: "Aldeia não encontrada" }, { status: 404 });
    const updated = await prisma.aldeia.update({ where: { id }, data: { patrocinioEnabled: parsed.data.enabled }, select: { id: true, patrocinioEnabled: true } });
    await prisma.auditLog.create({ data: {
      userId: user.userId, aldeiaId: id, action: "TOGGLE_PATROCINIO",
      resource: "Aldeia", resourceId: id,
      metadata: { aldeiaId: id, estadoAnterior: aldeia.patrocinioEnabled, estadoNovo: updated.patrocinioEnabled },
    } });
    return NextResponse.json(updated);
  } catch (error) {
    console.error("[F7] toggle patrocinio:", error);
    return NextResponse.json({ error: "Erro ao alterar patrocínio" }, { status: 500 });
  }
}
