// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "../../helpers/test-db-postgres";

const TEST_PREFIX = `test-cofre-resumo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const state = vi.hoisted(() => ({
  prisma: null as any,
  user: null as any,
}));

vi.mock("@/lib/db", () => ({
  get prisma() {
    return state.prisma;
  },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: vi.fn(async () => state.user),
}));

vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: vi.fn(async () => null),
}));

import { GET } from "@/app/api/cofre/resumo/route";

describe("Real DB: GET /api/cofre/resumo — agregações sem truncagem", () => {
  let prisma: any;
  let aldeia: any;
  let admin: any;
  let vendedor: any;

  beforeAll(async () => {
    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();
    state.prisma = prisma;

    aldeia = await prisma.aldeia.create({
      data: {
        nome: `Aldeia Resumo Integral ${TEST_PREFIX}`,
        slug: `${TEST_PREFIX}-aldeia`,
        telefone: "910000011",
        email: `${TEST_PREFIX}@teste.pt`,
        morada: "Rua da Reconciliação, 11",
      },
    });
    admin = await prisma.user.create({
      data: {
        nome: `Admin Resumo Integral ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-admin@teste.pt`,
        password: "hash",
        role: "aldeia_admin",
        aldeiaId: aldeia.id,
      },
    });
    vendedor = await prisma.user.create({
      data: {
        nome: `Vendedor Resumo Integral ${TEST_PREFIX}`,
        email: `${TEST_PREFIX}-vendedor@teste.pt`,
        password: "hash",
        role: "vendedor",
        aldeiaId: aldeia.id,
      },
    });

    const cashbox = await prisma.vendedorCashbox.create({
      data: { userId: vendedor.id, saldoCents: 17000 },
    });
    const received = Array.from({ length: 205 }, (_, index) => ({
      cashboxId: cashbox.id,
      tipo: "RECEBIDO_DO_JOGADOR" as const,
      valorCents: 100,
      descricao: `Recebimento ${index + 1}`,
      criadoPorId: vendedor.id,
    }));
    for (let offset = 0; offset < received.length; offset += 50) {
      await prisma.vendedorCashboxTransaction.createMany({
        data: received.slice(offset, offset + 50),
      });
    }
    await prisma.vendedorCashboxTransaction.createMany({
      data: [
        {
          cashboxId: cashbox.id,
          tipo: "DEPOSITADO_NO_COFRE",
          valorCents: 2000,
          descricao: "Depósito na caixa",
          criadoPorId: admin.id,
        },
        {
          cashboxId: cashbox.id,
          tipo: "PAGO_AO_JOGADOR",
          valorCents: 300,
          descricao: "Prémio pago com sinal legado positivo",
          criadoPorId: vendedor.id,
        },
        {
          cashboxId: cashbox.id,
          tipo: "RECEBIDO_DO_JOGADOR",
          valorCents: -200,
          descricao: "Recebimento com sinal legado negativo",
          criadoPorId: vendedor.id,
        },
        {
          cashboxId: cashbox.id,
          tipo: "PAGO_AO_JOGADOR",
          valorCents: -1000,
          descricao: "Prémio pago",
          criadoPorId: vendedor.id,
        },
        {
          cashboxId: cashbox.id,
          tipo: "LEVANTAMENTO_COFRE",
          valorCents: -500,
          descricao: "Levantamento do cofre",
          criadoPorId: admin.id,
        },
      ],
    });

    const vault = await prisma.vault.create({
      data: { aldeiaId: aldeia.id, saldoCents: 48300 },
    });
    const now = new Date();
    const vaultDeposits = Array.from({ length: 501 }, (_, index) => ({
      vaultId: vault.id,
      tipo: "deposito" as const,
      valorCents: 100,
      descricao: `Depósito ${index + 1}`,
      estado: "confirmado" as const,
      criadoPorId: admin.id,
      dataCriacao: now,
    }));
    for (let offset = 0; offset < vaultDeposits.length; offset += 50) {
      await prisma.vaultTransaction.createMany({
        data: vaultDeposits.slice(offset, offset + 50),
      });
    }
    await prisma.vaultTransaction.createMany({
      data: [
        {
          vaultId: vault.id,
          tipo: "levantamento",
          valorCents: 2000,
          descricao: "Levantamento confirmado",
          estado: "confirmado",
          criadoPorId: admin.id,
          dataCriacao: now,
        },
        {
          vaultId: vault.id,
          tipo: "deposito",
          valorCents: -400,
          descricao: "Depósito com sinal legado negativo",
          estado: "confirmado",
          criadoPorId: admin.id,
          dataCriacao: now,
        },
        {
          vaultId: vault.id,
          tipo: "levantamento",
          valorCents: 3000,
          descricao: "Levantamento pendente",
          estado: "pendente",
          criadoPorId: admin.id,
          dataCriacao: now,
        },
        {
          vaultId: vault.id,
          tipo: "levantamento",
          valorCents: -200,
          descricao: "Levantamento confirmado com sinal legado negativo",
          estado: "confirmado",
          criadoPorId: admin.id,
          dataCriacao: now,
        },
        {
          vaultId: vault.id,
          tipo: "levantamento",
          valorCents: -300,
          descricao: "Levantamento pendente com sinal legado negativo",
          estado: "pendente",
          criadoPorId: admin.id,
          dataCriacao: now,
        },
      ],
    });

    const depositRequests = Array.from({ length: 501 }, (_, index) => ({
      vendedorId: vendedor.id,
      aldeiaId: aldeia.id,
      valorCents: 100,
      descricao: `Pedido confirmado ${index + 1}`,
      estado: "confirmado" as const,
      criadoPorId: admin.id,
    }));
    for (let offset = 0; offset < depositRequests.length; offset += 50) {
      await prisma.pedidoDepositoCofre.createMany({
        data: depositRequests.slice(offset, offset + 50),
      });
    }
    await prisma.pedidoDepositoCofre.createMany({
      data: [
        {
          vendedorId: vendedor.id,
          aldeiaId: aldeia.id,
          valorCents: 1500,
          descricao: "Pedido pendente",
          estado: "pendente",
          criadoPorId: vendedor.id,
        },
        {
          vendedorId: vendedor.id,
          aldeiaId: aldeia.id,
          valorCents: -500,
          descricao: "Pedido pendente com sinal legado negativo",
          estado: "pendente",
          criadoPorId: vendedor.id,
        },
        {
          vendedorId: vendedor.id,
          aldeiaId: aldeia.id,
          valorCents: -400,
          descricao: "Pedido confirmado com sinal legado negativo",
          estado: "confirmado",
          criadoPorId: admin.id,
        },
      ],
    });
  });

  afterAll(async () => {
    state.prisma = null;
    state.user = null;
    await cleanupTestData(TEST_PREFIX);
    await teardownPostgresTestDatabase();
  });

  it("agrega todo o histórico e limita apenas as listas de apresentação", async () => {
    state.user = {
      id: admin.id,
      role: "aldeia_admin",
      aldeiaId: aldeia.id,
    };

    const response = await GET(new NextRequest(`http://localhost/api/cofre/resumo?aldeiaId=${aldeia.id}`));
    expect(response.status).toBe(200);
    const body = await response.json();
    const data = body.data;

    expect(data.resumo.totalDepositosConfirmados).toBe(50500);
    expect(data.resumo.totalDepositosPendentes).toBe(2000);
    expect(data.resumo.totalLevantamentosConfirmados).toBe(2200);
    expect(data.resumo.totalLevantamentosPendentes).toBe(3300);
    expect(data.resumo.saldoCofre).toBe(48300);

    expect(data.topCashboxes).toHaveLength(1);
    expect(data.topCashboxes[0]).toMatchObject({
      totalRecebido: 20700,
      totalDepositado: 2000,
      totalPagoAoJogador: 1300,
      totalLevantado: 500,
      saldo: 17000,
    });

    const currentMonth = data.historicoMensal[data.historicoMensal.length - 1];
    expect(currentMonth.depositos).toBe(50500);
    expect(currentMonth.levantamentos).toBe(2200);
    expect(currentMonth.saldo).toBe(48300);
    expect(data.ultimasTransacoes).toHaveLength(20);
  });
});
