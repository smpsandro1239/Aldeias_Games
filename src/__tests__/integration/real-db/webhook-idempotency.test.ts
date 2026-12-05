// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect } from "vitest";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-webhook-idempotency-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

describe("Real DB: Idempotência e fencing de Webhooks (Stripe + MBWay)", () => {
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

  it("claim cria lease token e só reconhece duplicado depois da conclusão", async () => {
    const token = await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_001`);
    expect(token).toEqual(expect.any(String));

    expect(await completeWebhookEvent("stripe", `${TEST_PREFIX}-evt_001`, token, "completed")).toBe(true);
    expect(await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_001`)).toBeNull();

    const count = await prisma.webhookEvent.count({
      where: { provider: "stripe", eventId: `${TEST_PREFIX}-evt_001` },
    });
    expect(count).toBe(1);
  });

  it("complete guarda metadata e exige o token proprietário", async () => {
    const token = await claimWebhookEvent("mbway", `${TEST_PREFIX}-evt_abc`, "carregamento_saldo", {
      valor: 10,
    });
    expect(token).toEqual(expect.any(String));

    expect(await completeWebhookEvent("mbway", `${TEST_PREFIX}-evt_abc`, token!, "completed", {
      processado: true,
    })).toBe(true);

    const evento = await prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider: "mbway", eventId: `${TEST_PREFIX}-evt_abc` } },
    });
    expect(evento.status).toBe("completed");
    expect(evento.tipo).toBe("carregamento_saldo");
    expect(evento.metadata.processado).toBe(true);
    expect(evento.leaseToken).toBeNull();
  });

  it("complete marca o evento como failed apenas para o proprietário", async () => {
    const token = await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_fail`);
    expect(await completeWebhookEvent("stripe", `${TEST_PREFIX}-evt_fail`, token!, "failed", {
      erro: "timeout",
    })).toBe(true);

    const evento = await prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider: "stripe", eventId: `${TEST_PREFIX}-evt_fail` } },
    });
    expect(evento.status).toBe("failed");
    expect(evento.metadata.erro).toBe("timeout");
  });

  it("permite reclamar evento failed, mas bloqueia uma segunda lease activa", async () => {
    const firstToken = await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_retry_real`);
    expect(firstToken).toEqual(expect.any(String));
    expect(await completeWebhookEvent("stripe", `${TEST_PREFIX}-evt_retry_real`, firstToken!, "failed", {
      erro: "falha transitória",
    })).toBe(true);

    const retryToken = await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_retry_real`);
    expect(retryToken).toEqual(expect.any(String));
    expect(retryToken).not.toBe(firstToken);

    await expect(claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_retry_real`))
      .rejects.toThrow("WEBHOOK_EVENT_IN_PROGRESS");

    expect(await completeWebhookEvent("stripe", `${TEST_PREFIX}-evt_retry_real`, retryToken!, "completed")).toBe(true);
  });

  it("worker antigo não consegue concluir depois de uma lease expirada ser reclamada", async () => {
    const oldToken = await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_fenced`);
    expect(oldToken).toEqual(expect.any(String));

    await prisma.webhookEvent.update({
      where: { provider_eventId: { provider: "stripe", eventId: `${TEST_PREFIX}-evt_fenced` } },
      data: { updatedAt: new Date(Date.now() - 6 * 60 * 1000) },
    });

    const newToken = await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_fenced`);
    expect(newToken).toEqual(expect.any(String));
    expect(newToken).not.toBe(oldToken);

    expect(await completeWebhookEvent("stripe", `${TEST_PREFIX}-evt_fenced`, oldToken!, "completed")).toBe(false);

    const current = await prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider: "stripe", eventId: `${TEST_PREFIX}-evt_fenced` } },
    });
    expect(current.status).toBe("processing");
    expect(current.leaseToken).toBe(newToken);

    expect(await completeWebhookEvent("stripe", `${TEST_PREFIX}-evt_fenced`, newToken!, "completed")).toBe(true);
  });

  it("o mesmo eventId de providers diferentes não colide", async () => {
    const stripeToken = await claimWebhookEvent("stripe", `${TEST_PREFIX}-evt_same`);
    const mbwayToken = await claimWebhookEvent("mbway", `${TEST_PREFIX}-evt_same`);
    expect(stripeToken).toEqual(expect.any(String));
    expect(mbwayToken).toEqual(expect.any(String));
    expect(stripeToken).not.toBe(mbwayToken);

    const total = await prisma.webhookEvent.count({ where: { eventId: `${TEST_PREFIX}-evt_same` } });
    expect(total).toBe(2);
  });

  it("eventos com eventId diferentes são processados independentemente", async () => {
    expect(await claimWebhookEvent("mbway", `${TEST_PREFIX}-evt_a`)).toEqual(expect.any(String));
    expect(await claimWebhookEvent("mbway", `${TEST_PREFIX}-evt_b`)).toEqual(expect.any(String));
  });
});
