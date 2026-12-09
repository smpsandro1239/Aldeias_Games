import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

/**
 * Autoriza acesso ao recurso apenas quando o utilizador tem um papel
 * atribuído à aldeia proprietária. SUPER_ADMIN é a única excepção global.
 */
export async function requireAldeiaAccess(
  userId: string,
  aldeiaId: string
): Promise<null | NextResponse> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      aldeiaId: true,
      userGlobalRoles: { select: { role: { select: { name: true } } } },
      userAldeiaRoles: {
        where: { aldeiaId },
        select: { aldeiaId: true },
      },
    },
  });

  if (!user) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  // Excepção deliberada: SUPER_ADMIN tem acesso transversal a todas as aldeias.
  if (
    user.role === "super_admin" ||
    user.userGlobalRoles.some(({ role }) => role.name === "SUPER_ADMIN")
  ) {
    return null;
  }

  // Compatibilidade com contas legadas cujo papel de aldeia está no User.
  const legacyAldeiaAdmin =
    user.role === "aldeia_admin" && user.aldeiaId === aldeiaId;
  const legacyVendedor =
    user.role === "vendedor" && user.aldeiaId === aldeiaId;

  // Compatibilidade com contas legadas: User.aldeiaId é uma atribuição
  // persistida, mas nunca pode ser substituída pelo aldeiaId da sessão.
  const scopedRole = user.userAldeiaRoles.length > 0;

  if (legacyAldeiaAdmin || legacyVendedor || scopedRole) return null;

  return NextResponse.json(
    { error: "Acesso negado: não tem um papel atribuído a esta aldeia." },
    { status: 403 }
  );
}
