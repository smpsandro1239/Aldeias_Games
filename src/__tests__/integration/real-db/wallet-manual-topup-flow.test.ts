import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "@/__tests__/helpers/test-db-postgres";

const TEST_PREFIX = `test-wallet-topup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const IDEMPOTENCY_KEY = `${TEST_PREFIX}-key-0001`;

const mocks = vi.hoisted(() => ({
  user: null as {
    id: string;
    role: string;
    aldeiaId: string | null;
    nome: string;
    email: string;
    telefone: string | null;
    saldoCents: number;
  } | null,
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: vi.fn(async () => mocks.user),
}));

vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: vi.fn(async () => null),
  requireAnyOfPermissions: vi.fn(async () => null),
}));

vi.mock("@/lib/payment-commissions", () => ({
  isMethodAllowed: vi.fn(() => true),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, remaining: 9, resetTime: Date.now() + 60_000 })),
  rateLimitConfigs: { pagamentos: { maxRequests: 10, windowMs: 60_000 } },
  createRateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}));

vi.mock("@/lib/transaction-retry", () => ({
  executeWithRetry: async (operation: () => Promise<unknown>) => operation(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

describe("wallet manual top-up — real database flow", () => {
  let prisma: typeof import("@/lib/db").prisma;
  let carregarPOST: (request: NextRequest) => Promise<Response>;
  let confirmarPOST: (
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) => Promise<Response>;

  const makeRequest = (url: string, body: unknown, key?: string) =>
    new NextRequest(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    setupPostgresTestDatabase();
    const db = await import("@/lib/db");
    prisma = db.prisma;
    const carregar = await import("@/app/api/wallet/carregar/route");
    const confirmar = await import("@/app/api/admin/pedidos-carregamento/[id]/confirmar/route");
    carregarPOST = carregar.POST;
    confirmarPOST = confirmar.POST;
  });

  afterAll(async () => {
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  it("regista pedido idempotente, confirma uma única vez e credita/lega/notifica atomicamente", async () => {
    const aldeia = await prisma.aldeia.create({
      data: { nome: `Aldeia Topup Test ${TEST_PREFIX}`, slug: `${TEST_PREFIX}-aldeia`, tipoOrganizacao: "aldeia" },
    });
    const [cliente, admin] = await Promise.all([
      prisma.user.create({
        data: {
          nome: "Cliente Topup",
          email: `${TEST_PREFIX}-cliente@teste.pt`,
          password: "hash",
          role: "user",
          aldeiaId: aldeia.id,
        },
      }),
      prisma.user.create({
        data: {
          nome: "Admin Topup",
          email: `${TEST_PREFIX}-admin@teste.pt`,
          password: "hash",
          role: "aldeia_admin",
          aldeiaId: aldeia.id,
        },
      }),
    ]);

    mocks.user = cliente;
    const fractionalCentRequest = await carregarPOST(makeRequest(
      "http://localhost/api/wallet/carregar",
      {
        valor: 25.001,
        metodoCarregamento: "transferencia",
        aldeiaId: aldeia.id,
        descricao: "Valor com fracção de cêntimo",
      },
      TEST_PREFIX + "-fractional",
    ));
    expect(fractionalCentRequest.status).toBe(400);
    expect(await prisma.pedidoCarregamento.count({ where: { userId: cliente.id } })).toBe(0);

    const payload = {
      valor: 25,
      metodoCarregamento: "transferencia",
      aldeiaId: aldeia.id,
      descricao: "Teste transferência",
    };
    const first = await carregarPOST(makeRequest(
      "http://localhost/api/wallet/carregar",
      payload,
      IDEMPOTENCY_KEY,
    ));
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    const pedidoId = firstBody.data.carregamentoId;

    const [pedido, saldoAntes, transacoesAntes] = await Promise.all([
      prisma.pedidoCarregamento.findUnique({ where: { id: pedidoId } }),
      prisma.user.findUnique({ where: { id: cliente.id } }),
      prisma.transacao.count({ where: { userId: cliente.id, tipo: "carregamento_saldo" } }),
    ]);
    expect(pedido.estado).toBe("pendente");
    expect(pedido.vendedorId).toBeNull();
    expect(saldoAntes.saldoCents).toBe(0);
    expect(transacoesAntes).toBe(0);

    const replay = await carregarPOST(makeRequest(
      "http://localhost/api/wallet/carregar",
      payload,
      IDEMPOTENCY_KEY,
    ));
    expect(replay.status).toBe(200);
    expect((await replay.json()).duplicate).toBe(true);
    expect(await prisma.pedidoCarregamento.count({ where: { userId: cliente.id } })).toBe(1);

    const changedPayload = await carregarPOST(makeRequest(
      "http://localhost/api/wallet/carregar",
      { ...payload, valor: 26 },
      IDEMPOTENCY_KEY,
    ));
    expect(changedPayload.status).toBe(409);

    mocks.user = admin;
    const confirmation = await confirmarPOST(
      makeRequest(`http://localhost/api/admin/pedidos-carregamento/${pedidoId}/confirmar`, {}),
      { params: Promise.resolve({ id: pedidoId }) },
    );
    expect(confirmation.status).toBe(200);

    const [clienteDepois, ledger, notificacao, audit] = await Promise.all([
      prisma.user.findUnique({ where: { id: cliente.id } }),
      prisma.transacao.findMany({
        where: { userId: cliente.id, tipo: "carregamento_saldo", clientRequestId: IDEMPOTENCY_KEY },
      }),
      prisma.notificacao.findFirst({
        where: { userId: cliente.id, titulo: "Carregamento confirmado" },
      }),
      prisma.auditLog.findFirst({
        where: { action: "wallet.topup.confirmed", resourceId: pedidoId },
      }),
    ]);
    expect(clienteDepois.saldoCents).toBe(2500);
    expect(ledger).toHaveLength(1);
    expect(ledger[0].requestHash).toBe(pedido.requestHash);
    expect(notificacao).toBeTruthy();
    expect(audit).toBeTruthy();

    const duplicateConfirmation = await confirmarPOST(
      makeRequest(`http://localhost/api/admin/pedidos-carregamento/${pedidoId}/confirmar`, {}),
      { params: Promise.resolve({ id: pedidoId }) },
    );
    expect(duplicateConfirmation.status).toBe(400);
    expect((await prisma.user.findUnique({ where: { id: cliente.id } })).saldoCents).toBe(2500);
    expect(await prisma.transacao.count({
      where: { userId: cliente.id, tipo: "carregamento_saldo", clientRequestId: IDEMPOTENCY_KEY },
    })).toBe(1);
  });
});
