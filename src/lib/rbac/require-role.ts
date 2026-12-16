import { NextResponse } from "next/server";
import { RoleName } from "@prisma/client";
import { prisma } from "@/lib/db";

/** Verifica a atribuição explícita de um papel global ao utilizador. */
export async function requireRole(
  userId: string,
  roleName: RoleName
): Promise<null | NextResponse> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      userGlobalRoles: {
        include: { role: true },
      },
    },
  });

  if (!user) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const hasRole = user.userGlobalRoles.some(
    (userGlobalRole) => userGlobalRole.role.name === roleName
  );

  if (!hasRole) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 403 });
  }

  return null;
}
