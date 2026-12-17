import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoleName } from "@prisma/client";
import { getUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/rbac/require-role";

const schema = z.object({
  referencia: z.string().trim().min(3).max(120),
  dataPagamento: z.iso.datetime({ offset: true }).refine((value) => {
    const paymentDate = new Date(value);
    const now = new Date();
    const minimumDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    return paymentDate <= now && paymentDate >= minimumDate;
  }, "Data de pagamento inválida: deve estar entre hoje e os últimos 30 dias."),
});

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const denied = await requireRole(user.userId, RoleName.SUPER_ADMIN);
    if (denied) return denied;
    const { id } = await context.params;
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
    const existing = await prisma.patrocinadorJogo.findUnique({ where: { id }, select: { id: true, feePaga: true, valorPagoCents: true, aldeiaId: true } });
    if (!existing) return NextResponse.json({ error: "Patrocínio não encontrado" }, { status: 404 });
    if (existing.feePaga) return NextResponse.json({ error: "Fee já marcada como paga" }, { status: 409 });
    const result = await prisma.patrocinadorJogo.updateMany({
      where: { id, feePaga: false },
      data: {
        feePaga: true,
        feePagaAt: new Date(parsed.data.dataPagamento),
        feeReferencia: parsed.data.referencia,
      },
    });
    if (result.count !== 1) return NextResponse.json({ error: "Fee já marcada como paga" }, { status: 409 });
    await prisma.auditLog.create({ data: {
      userId: user.userId, aldeiaId: existing.aldeiaId, action: "FEE_PAGA",
      resource: "PatrocinadorJogo", resourceId: id,
      metadata: { patrocinadorId: id, valorPagoCents: existing.valorPagoCents, referencia: parsed.data.referencia, dataPagamento: parsed.data.dataPagamento },
    } });
    const updated = await prisma.patrocinadorJogo.findUnique({ where: { id } });
    return NextResponse.json(updated);
  } catch (error) {
    console.error("[F7] marcar fee paga:", error);
    return NextResponse.json({ error: "Erro ao marcar fee como paga" }, { status: 500 });
  }
}
