import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/rbac/require-role";
import { RoleName } from "@prisma/client";

const patchSchema = z.object({
  feePercentagem: z.number().gt(0).lte(50).optional(),
  feeMinimoCents: z.number().int().nonnegative().optional(),
}).refine((value) => Object.keys(value).length > 0, "Indica pelo menos um campo.");

async function authorize(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return { response: NextResponse.json({ error: "Não autorizado" }, { status: 401 }) };
  const denied = await requireRole(user.userId, RoleName.SUPER_ADMIN);
  return denied ? { response: denied } : { user };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authorize(request);
    if (auth.response) return auth.response;
    const config = await prisma.configuracaoPlataforma.upsert({
      where: { id: "global" }, create: { id: "global" }, update: {},
    });
    return NextResponse.json(config);
  } catch (error) {
    console.error("[F7] GET configuracao:", error);
    return NextResponse.json({ error: "Erro ao obter configuração" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await authorize(request);
    if (auth.response) return auth.response;
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });

    const before = await prisma.configuracaoPlataforma.upsert({
      where: { id: "global" }, create: { id: "global" }, update: {},
    });
    const after = await prisma.configuracaoPlataforma.update({
      where: { id: "global" }, data: parsed.data,
    });
    await prisma.auditLog.create({ data: {
      userId: auth.user!.userId, action: "CONFIG_ALTERADA",
      resource: "ConfiguracaoPlataforma", resourceId: "global",
      metadata: { antes: { feePercentagem: before.feePercentagem, feeMinimoCents: before.feeMinimoCents }, depois: { feePercentagem: after.feePercentagem, feeMinimoCents: after.feeMinimoCents } },
    } });
    return NextResponse.json(after);
  } catch (error) {
    console.error("[F7] PATCH configuracao:", error);
    return NextResponse.json({ error: "Erro ao atualizar configuração" }, { status: 500 });
  }
}
