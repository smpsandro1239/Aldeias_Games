import { EstadoPatrocinio, PosicaoPatrocinio, Prisma } from "@prisma/client";

/**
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
