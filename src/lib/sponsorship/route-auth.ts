import { NextRequest, NextResponse } from "next/server";
import { getFullUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requireAldeiaAccess } from "@/lib/auth/requireAldeiaAccess";
import { requirePermission } from "@/lib/rbac/checkPermission";

export async function authorizeSponsorJogo(request: NextRequest, jogoId: string) {
  const user = await getFullUserFromRequest(request);
  if (!user) {
    return { response: NextResponse.json({ error: "Não autorizado" }, { status: 401 }) };
  }

  const jogo = await prisma.jogo.findUnique({
    where: { id: jogoId },
    select: {
      id: true,
      evento: {
        select: {
          aldeiaId: true,
          aldeia: { select: { patrocinioEnabled: true } },
        },
      },
    },
  });
  if (!jogo) {
    return { response: NextResponse.json({ error: "Jogo não encontrado" }, { status: 404 }) };
  }

  const tenantDenied = await requireAldeiaAccess(user.id, jogo.evento.aldeiaId);
  if (tenantDenied) return { response: tenantDenied };

  const permissionDenied = await requirePermission(user.id, "MANAGE_ALDEIA", jogo.evento.aldeiaId);
  if (permissionDenied) return { response: permissionDenied };

  return { user, jogo };
}

export function auditRequestMetadata(request: NextRequest) {
  return {
    ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: request.headers.get("user-agent")?.slice(0, 500) ?? null,
  };
}
