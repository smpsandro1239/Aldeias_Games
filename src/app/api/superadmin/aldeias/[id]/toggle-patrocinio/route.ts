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
    const updated = await prisma.$transaction(async (tx) => {
      const aldeia = await tx.aldeia.findUnique({
        where: { id },
        select: { id: true, patrocinioEnabled: true },
      });
      if (!aldeia) return { kind: "not_found" as const };
      if (parsed.data.enabled && !aldeia.patrocinioEnabled) {
        const otherPilot = await tx.aldeia.findFirst({
          where: { patrocinioEnabled: true, id: { not: id } },
          select: { id: true },
        });
        if (otherPilot) return { kind: "pilot_conflict" as const };
      }
      const changed = await tx.aldeia.update({
        where: { id },
        data: { patrocinioEnabled: parsed.data.enabled },
        select: { id: true, patrocinioEnabled: true },
      });
      await tx.auditLog.create({ data: {
        userId: user.userId, aldeiaId: id, action: "TOGGLE_PATROCINIO",
        resource: "Aldeia", resourceId: id,
        metadata: { aldeiaId: id, estadoAnterior: aldeia.patrocinioEnabled, estadoNovo: changed.patrocinioEnabled },
      } });
      return { kind: "updated" as const, aldeia: changed };
    }, { isolationLevel: "Serializable" });
    if (updated.kind === "not_found") return NextResponse.json({ error: "Aldeia não encontrada" }, { status: 404 });
    if (updated.kind === "pilot_conflict") return NextResponse.json({ error: "Já existe uma aldeia piloto com patrocínios activos" }, { status: 409 });
    return NextResponse.json(updated.aldeia);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: "Conflito concorrente ao activar a aldeia piloto; repete o pedido" }, { status: 409 });
    }
    console.error("[F7] toggle patrocinio:", error);
    return NextResponse.json({ error: "Erro ao alterar patrocínio" }, { status: 500 });
  }
}
