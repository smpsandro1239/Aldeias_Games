import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoleName } from "@prisma/client";
import { getUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/rbac/require-role";
import { setPilotVillageEnabled } from "@/lib/sponsorship/constraints";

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
    const updated = await prisma.$transaction(
      (tx) => setPilotVillageEnabled(tx, id, parsed.data.enabled, user.userId),
      { isolationLevel: "Serializable" },
    );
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
