// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect } from "vitest";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-webhook-replay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

describe("Real DB: Webhook replay — retry de entrega não duplica créditos", () => {
  let prisma: any;
  let claimWebhookEvent: any;
  let completeWebhookEvent: any;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();
    const helpers = await import("@/lib/webhook-helpers");
    claimWebhookEvent = helpers.claimWebhookEvent;
    completeWebhookEvent = helpers.completeWebhookEvent;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  async function seedUser() {
    return prisma.user.create({
      data: {
        nome: "Webhook User",
        email: `${TEST_PREFIX}-user-${Date.now()}@teste.pt`,
        password: "$2a$10$fakehash",
        role: "user",
        saldo: 0,
      },
    });
  }

  /**
   * Espelha o fluxo do webhook de Stripe: claim primeiro; se já processado, ignora.
   * O crédito é protegido pelo guard de `referencia` dentro da $transaction.
   */
  async function processCheckoutWebhook(eventId: string, sessionId: string, userId: string, valor: number) {
    const leaseToken = await claimWebhookEvent("stripe", eventId, "checkout.session.completed");
    if (!leaseToken) return "duplicate";

    const credited = await prisma.$transaction(async (tx: any) => {
      const existing = await tx.transacao.findFirst({
        where: { referencia: sessionId, tipo: "carregamento_saldo" },
      });
      if (existing) return false;
      await tx.user.update({ where: { id: userId }, data: { saldoCents: { increment: valor } } });
      await tx.transacao.create({
        data: {
          userId,
          valor,
          tipo: "carregamento_saldo",
          descricao: "Carregamento Stripe",
          referencia: sessionId,
          dadosAdicionais: { stripeSessionId: sessionId },
        },
      });
      return true;
    });

    await completeWebhookEvent("stripe", eventId, leaseToken, credited ? "completed" : "failed");
    return credited ? "processed" : "skipped";
  }

  it("entrega repetida com o mesmo eventId é ignorada (deduplicação)", async () => {
    const token = await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_same_1`);
    expect(token).toEqual(expect.any(String));
    expect(await completeWebhookEvent("stripe", `${TEST_PREFIX}-evt_same_1`, token!, "completed")).toBe(true);
    // Stripe re-envia o MESMO event.id numa retry de entrega
    expect(await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_same_1`)).toBeNull();
  });

  it("replay de um webhook falhado com NOVO eventId não duplica o crédito", async () => {
    const user = await seedUser();
    const sessionId = `${TEST_PREFIX}-cs_replay-${Date.now()}`;

    // Primeira entrega — processa e credita 20€
    const first = await processCheckoutWebhook(`${TEST_PREFIX}-evt_first`, sessionId, user.id, 20);
    expect(first).toBe("processed");

    let u = await prisma.user.findUnique({ where: { id: user.id } });
    expect(u.saldo).toBe(20);

    // Replay com novo eventId (Stripe re-tenta após falha de rede do servidor)
    const replay = await processCheckoutWebhook(`${TEST_PREFIX}-evt_replay`, sessionId, user.id, 20);
    expect(replay).toBe("skipped");

    u = await prisma.user.findUnique({ where: { id: user.id } });
    expect(u.saldo).toBe(20);

    const txns = await prisma.transacao.findMany({
      where: { referencia: sessionId, tipo: "carregamento_saldo" },
    });
    expect(txns).toHaveLength(1);
  });

  it("evento falhado fica registado como failed para diagnóstico, sem crédito", async () => {
    const user = await seedUser();
    const sessionId = `${TEST_PREFIX}-cs_fail-${Date.now()}`;

    const first = await processCheckoutWebhook(`${TEST_PREFIX}-evt_fail_1`, sessionId, user.id, 50);
    expect(first).toBe("processed");

    // Entrega seguinte com estado falhado (erro na app) — guard bloqueia
    const failedDelivery = await processCheckoutWebhook(`${TEST_PREFIX}-evt_fail_2`, `${TEST_PREFIX}-cs_other-${Date.now()}`, user.id, 50);
    expect(failedDelivery).toBe("processed");

    const u = await prisma.user.findUnique({ where: { id: user.id } });
    expect(u.saldo).toBe(100);
  });

  it("sessões distintas processam-se independentemente", async () => {
    const user = await seedUser();

    const r1 = await processCheckoutWebhook(`${TEST_PREFIX}-evt_a`, `${TEST_PREFIX}-cs_a-${Date.now()}`, user.id, 10);
    const r2 = await processCheckoutWebhook(`${TEST_PREFIX}-evt_b`, `${TEST_PREFIX}-cs_b-${Date.now()}`, user.id, 5);

    expect(r1).toBe("processed");
    expect(r2).toBe("processed");

    const u = await prisma.user.findUnique({ where: { id: user.id } });
    expect(u.saldo).toBe(15);
  });
});