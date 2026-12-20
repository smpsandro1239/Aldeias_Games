import { EstadoPatrocinio, PosicaoPatrocinio, Prisma } from "@prisma/client";

/**
 * F7 policy primitives: shared by production handlers and PostgreSQL integration tests.
 * ALL é exclusivo: ocupa o inventário de posições completo do jogo.
 * Qualquer associação não removida ocupa espaço; editar exclui o próprio ID.
 * Chamadas devem decorrer numa transação Serializable para arbitrar concorrência.
 */
export async function assertSponsorshipPositionAvailable(
  tx: Prisma.TransactionClient,
  jogoId: string,
  posicao: PosicaoPatrocinio,
  excludeId?: string,
): Promise<void> {
  const existing = await tx.patrocinadorJogo.findMany({
    where: {
      jogoId,
      estado: { not: EstadoPatrocinio.REMOVIDO },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, posicao: true },
  });

  const conflict = posicao === PosicaoPatrocinio.ALL
    ? existing.length > 0
    : existing.some((item) =>
        item.posicao === PosicaoPatrocinio.ALL || item.posicao === posicao
      );

  if (conflict) {
    throw new SponsorshipPositionConflictError();
  }
}

export class SponsorshipPositionConflictError extends Error {
  readonly code = "SPONSORSHIP_POSITION_CONFLICT";
  constructor() {
    super("A posição ALL é exclusiva ou a posição já está ocupada.");
    this.name = "SponsorshipPositionConflictError";
  }
}

export type PilotVillageUpdate =
  | { kind: "not_found" }
  | { kind: "pilot_conflict" }
  | { kind: "updated"; aldeia: { id: string; patrocinioEnabled: boolean } };

/** Applies the single-pilot rule and audit entry inside the caller's Serializable transaction. */
export async function setPilotVillageEnabled(
  tx: Prisma.TransactionClient,
  aldeiaId: string,
  enabled: boolean,
  actorUserId: string,
): Promise<PilotVillageUpdate> {
  const current = await tx.aldeia.findUnique({
    where: { id: aldeiaId },
    select: { id: true, patrocinioEnabled: true },
  });
  if (!current) return { kind: "not_found" };
  if (enabled && !current.patrocinioEnabled) {
    const otherPilot = await tx.aldeia.findFirst({
      where: { patrocinioEnabled: true, id: { not: aldeiaId } },
      select: { id: true },
    });
    if (otherPilot) return { kind: "pilot_conflict" };
  }
  const aldeia = await tx.aldeia.update({
    where: { id: aldeiaId },
    data: { patrocinioEnabled: enabled },
    select: { id: true, patrocinioEnabled: true },
  });
  await tx.auditLog.create({
    data: {
      userId: actorUserId,
      aldeiaId,
      action: "TOGGLE_PATROCINIO",
      resource: "Aldeia",
      resourceId: aldeiaId,
      metadata: {
        aldeiaId,
        estadoAnterior: current.patrocinioEnabled,
        estadoNovo: aldeia.patrocinioEnabled,
      },
    },
  });
  return { kind: "updated", aldeia };
}
