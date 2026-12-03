// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { setupTestDatabase, teardownTestDatabase } from "../../helpers/test-db";
import { reconcileGameTotals } from "../../../../scripts/reconcile-game-totals";

describe("AG-004 — reconciliação dos contadores desnormalizados", () => {
  let prisma: typeof import("@/lib/db").prisma;
  let aldeiaId: string;
  let eventoId: string;
  const jogoIds: string[] = [];
  const tipos = ["poio_da_vaca", "rifa", "raspadinha", "euromilhoes"] as const;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = (await import("@/lib/db")).prisma;

    const aldeia = await prisma.aldeia.create({
      data: { nome: "AG-004 Teste", slug: `ag004-${process.pid}-${Date.now()}` },
    });
    aldeiaId = aldeia.id;

    const evento = await prisma.evento.create({
      data: {
        nome: "Evento AG-004",
        slug: `evento-ag004-${process.pid}-${Date.now()}`,
        dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 86_400_000),
        aldeiaId,
      },
    });
    eventoId = evento.id;

    for (const [index, tipo] of tipos.entries()) {
      const jogo = await prisma.jogo.create({
        data: {
          nome: `Jogo AG-004 ${tipo}`,
          tipo,
          configuracao: "{}",
          preco: 2.5,
          stockInicial: 100,
          stockAtual: 100,
          totalAngariado: 0,
          totalParticipacoes: 0,
          eventoId,
          aldeiaId,
        },
      });
      jogoIds.push(jogo.id);

      await prisma.participacao.createMany({
        data: [
          {
            jogoId: jogo.id,
            dadosParticipacao: JSON.stringify({ fixture: "paid-1", tipo }),
            valorPago: 1.25 + index,
            metodoPagamento: "dinheiro",
            estadoPagamento: "concluido",
          },
          {
            jogoId: jogo.id,
            dadosParticipacao: JSON.stringify({ fixture: "paid-2", tipo }),
            valorPago: 2.5,
            metodoPagamento: "saldo",
            estadoPagamento: "concluido",
          },
          {
            jogoId: jogo.id,
            dadosParticipacao: JSON.stringify({ fixture: "pending", tipo }),
            valorPago: 99,
            metodoPagamento: "mbway",
            estadoPagamento: "pendente",
          },
        ],
      });
    }
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.auditLog.deleteMany({ where: { resource: "jogo", resourceId: { in: jogoIds } } });
      await prisma.participacao.deleteMany({ where: { jogoId: { in: jogoIds } } });
      await prisma.jogo.deleteMany({ where: { id: { in: jogoIds } } });
      if (eventoId) await prisma.evento.deleteMany({ where: { id: eventoId } });
      if (aldeiaId) await prisma.aldeia.deleteMany({ where: { id: aldeiaId } });
      await prisma.$disconnect();
    }
    teardownTestDatabase();
  });

  it("faz dry-run, corrige os quatro tipos e é idempotente", async () => {
    const cliOutput = execFileSync(
      "npx",
      ["tsx", "scripts/reconcile-game-totals.ts", "--dry-run"],
      { cwd: process.cwd(), env: process.env, encoding: "utf8" }
    );
    const jsonStart = cliOutput.indexOf('{\n  "modo"');
    const jsonEnd = cliOutput.indexOf("\n}", jsonStart) + 2;
    expect(jsonStart).toBeGreaterThanOrEqual(0);
    const cliReport = JSON.parse(cliOutput.slice(jsonStart, jsonEnd));
    expect(cliReport.modo).toBe("dry-run");
    expect(cliReport.correcoes).toBe(0);
    expect(cliReport.divergencias).toBe(4);

    const dryRun = await reconcileGameTotals(prisma, true);
    expect(dryRun).toHaveLength(4);
    expect(dryRun.every((item) => item.alterado)).toBe(true);
    expect(dryRun.every((item) => item.reservasPendentesIgnoradas === 1)).toBe(true);
    expect(dryRun.map((item) => item.tipo).sort()).toEqual([...tipos].sort());

    const untouched = await prisma.jogo.findMany({
      where: { id: { in: jogoIds } },
      select: { totalAngariado: true, totalParticipacoes: true },
    });
    expect(untouched.every((jogo) => jogo.totalAngariado === 0 && jogo.totalParticipacoes === 0)).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: "backfill_correcao" } })).toBe(0);

    await expect(reconcileGameTotals(prisma, false)).rejects.toThrow("existem 4 participações pendentes/processando");
    await prisma.participacao.updateMany({
      where: { jogoId: { in: jogoIds }, estadoPagamento: "pendente" },
      data: { estadoPagamento: "falhou" },
    });

    const applied = await reconcileGameTotals(prisma, false);
    expect(applied).toHaveLength(4);
    expect(applied.every((item) => item.alterado)).toBe(true);

    for (const item of applied) {
      expect(item.participacoesConcluidas).toBe(2);
      expect(item.totalAngariadoCalculado).toBeGreaterThan(0);
      expect(item.participacaoIds).toHaveLength(2);
      const persisted = await prisma.jogo.findUniqueOrThrow({
        where: { id: item.jogoId },
        select: { totalAngariado: true, totalParticipacoes: true },
      });
      expect(persisted.totalParticipacoes).toBe(2);
      expect(persisted.totalAngariado).toBe(item.totalAngariadoCalculado);
    }

    const auditLogs = await prisma.auditLog.findMany({
      where: { action: "backfill_correcao", resourceId: { in: jogoIds } },
    });
    expect(auditLogs).toHaveLength(4);
    for (const log of auditLogs) {
      expect(log.userId).toBeNull();
      expect(log.metadata).toMatchObject({
        user: "sistema",
        origem: "AG-004",
        regra: "participacoes.estadoPagamento=concluido",
      });
      expect((log.metadata as { participacaoIds: string[] }).participacaoIds).toHaveLength(2);
      expect((log.metadata as { antes: { totalParticipacoes: number } }).antes.totalParticipacoes).toBe(0);
      expect((log.metadata as { depois: { totalParticipacoes: number } }).depois.totalParticipacoes).toBe(2);
    }

    const secondRun = await reconcileGameTotals(prisma, false);
    expect(secondRun.every((item) => !item.alterado)).toBe(true);
    expect(await prisma.auditLog.count({
      where: { action: "backfill_correcao", resourceId: { in: jogoIds } },
    })).toBe(4);
  });
});
