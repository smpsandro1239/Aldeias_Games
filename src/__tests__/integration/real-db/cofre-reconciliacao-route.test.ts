// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";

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

import { GET } from "@/app/api/cofre/reconciliacao/route";

describe("Real DB: GET /api/cofre/reconciliacao — isolamento multi-tenant", () => {
  let prisma: any;
  let aldeiaA: any;
  let aldeiaB: any;
  let adminA: any;
  let adminB: any;
  let vendedorA: any;
  let vendedorB: any;
  let operadorGlobal: any;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    state.prisma = prisma;

    aldeiaA = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Reconciliação A",
        slug: `reconciliacao-a-${Date.now()}`,
        telefone: "910000001",
        email: "reconciliacao-a@teste.pt",
        morada: "Rua A",
      },
    });
    aldeiaB = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Reconciliação B",
        ativo: false,
        slug: `reconciliacao-b-${Date.now()}`,
        telefone: "910000002",
        email: "reconciliacao-b@teste.pt",
        morada: "Rua B",
      },
    });

    adminA = await prisma.user.create({
      data: {
        nome: "Admin A",
        email: "admin-a-reconciliacao@teste.pt",
        password: "hash",
        role: "aldeia_admin",
        aldeiaId: aldeiaA.id,
      },
    });
    adminB = await prisma.user.create({
      data: {
        nome: "Admin B",
        email: "admin-b-reconciliacao@teste.pt",
        password: "hash",
        role: "aldeia_admin",
        aldeiaId: aldeiaB.id,
      },
    });
    vendedorA = await prisma.user.create({
      data: {
        nome: "Vendedor A",
        email: "vendedor-a-reconciliacao@teste.pt",
        password: "hash",
        role: "vendedor",
        aldeiaId: aldeiaA.id,
      },
    });
    vendedorB = await prisma.user.create({
      data: {
        nome: "Vendedor B",
        email: "vendedor-b-reconciliacao@teste.pt",
        password: "hash",
        role: "vendedor",
        aldeiaId: aldeiaB.id,
      },
    });
    operadorGlobal = await prisma.user.create({
      data: {
        nome: "Operador Global",
        email: "operador-global-reconciliacao@teste.pt",
        password: "hash",
        role: "super_admin",
        aldeiaId: null,
      },
    });

    const [cashboxA, cashboxB, cashboxAdminA, cashboxGlobal] = await Promise.all([
      prisma.vendedorCashbox.create({ data: { userId: vendedorA.id, saldo: 70 } }),
      prisma.vendedorCashbox.create({ data: { userId: vendedorB.id, saldo: 244 } }),
      prisma.vendedorCashbox.create({ data: { userId: adminA.id, saldo: 25 } }),
      prisma.vendedorCashbox.create({ data: { userId: operadorGlobal.id, saldo: 50 } }),
    ]);
    await prisma.vendedorCashboxTransaction.createMany({
      data: [
        {
          cashboxId: cashboxA.id,
          tipo: "RECEBIDO_DO_JOGADOR",
          valor: 100,
          descricao: "Recebimento A",
          criadoPorId: vendedorA.id,
        },
        {
          cashboxId: cashboxA.id,
          tipo: "DEPOSITADO_NO_COFRE",
          valor: 20,
          descricao: "Depósito caixa A",
          criadoPorId: adminA.id,
        },
        {
          cashboxId: cashboxA.id,
          tipo: "PAGO_AO_JOGADOR",
          valor: -10,
          descricao: "Prémio pago A",
          criadoPorId: vendedorA.id,
        },
        {
          cashboxId: cashboxB.id,
          tipo: "RECEBIDO_DO_JOGADOR",
          valor: 250,
          descricao: "Recebimento B",
          criadoPorId: vendedorB.id,
        },
        {
          cashboxId: cashboxAdminA.id,
          tipo: "RECEBIDO_DO_JOGADOR",
          valor: 25,
          descricao: "Recebimento do administrador A",
          criadoPorId: adminA.id,
        },
        {
          cashboxId: cashboxGlobal.id,
          tipo: "RECEBIDO_DO_JOGADOR",
          valor: 50,
          descricao: "Recebimento do operador global",
          criadoPorId: operadorGlobal.id,
        },
        {
          cashboxId: cashboxB.id,
          tipo: "LEVANTAMENTO_COFRE",
          valor: -5,
          descricao: "Levantamento B",
          criadoPorId: adminB.id,
        },
        {
          cashboxId: cashboxB.id,
          tipo: "RECEBIDO_DO_JOGADOR",
          valor: -2,
          descricao: "Recebimento legado com sinal negativo B",
          criadoPorId: vendedorB.id,
        },
        {
          cashboxId: cashboxB.id,
          tipo: "DEPOSITADO_NO_COFRE",
          valor: -3,
          descricao: "Depósito legado com sinal negativo B",
          criadoPorId: adminB.id,
        },
      ],
    });

    const [vaultA, vaultB] = await Promise.all([
      prisma.vault.create({ data: { aldeiaId: aldeiaA.id, saldo: 500 } }),
      prisma.vault.create({ data: { aldeiaId: aldeiaB.id, saldo: 900 } }),
    ]);
    await prisma.vaultTransaction.createMany({
      data: [
        {
          vaultId: vaultA.id,
          tipo: "deposito",
          valor: 120,
          descricao: "Depósito confirmado A",
          estado: "confirmado",
          criadoPorId: adminA.id,
        },
        {
          vaultId: vaultB.id,
          tipo: "deposito",
          valor: 230,
          descricao: "Depósito confirmado B",
          estado: "confirmado",
          criadoPorId: adminB.id,
        },
        {
          vaultId: vaultA.id,
          tipo: "levantamento",
          valor: 40,
          descricao: "Levantamento pendente A",
          estado: "pendente",
          criadoPorId: adminA.id,
        },
        {
          vaultId: vaultB.id,
          tipo: "levantamento",
          valor: 70,
          descricao: "Levantamento pendente B",
          estado: "pendente",
          criadoPorId: adminB.id,
        },
      ],
    });

    await prisma.pedidoDepositoCofre.createMany({
      data: [
        {
          vendedorId: vendedorA.id,
          aldeiaId: aldeiaA.id,
          valor: 20,
          descricao: "Pendente A",
          criadoPorId: adminA.id,
        },
        {
          vendedorId: vendedorB.id,
          aldeiaId: aldeiaB.id,
          valor: 45,
          descricao: "Pendente B",
          criadoPorId: adminB.id,
        },
      ],
    });
  });

  afterAll(async () => {
    state.prisma = null;
    state.user = null;
    await teardownTestDatabase();
  });

  async function request(aldeiaId?: string) {
    const suffix = aldeiaId ? `?aldeiaId=${aldeiaId}` : "";
    return GET(new NextRequest(`http://localhost/api/cofre/reconciliacao${suffix}`));
  }

  it("limita vendedores, movimentos, depósitos e totais à aldeia do administrador", async () => {
    state.user = {
      id: adminA.id,
      role: "aldeia_admin",
      aldeiaId: aldeiaA.id,
      aldeia: { nome: aldeiaA.nome },
    };

    const response = await request();
    expect(response.status).toBe(200);
    const body = await response.json();
    const data = body.data;

    expect(data.vendedores).toHaveLength(2);
    const vendedorRecon = data.vendedores.find((v: any) => v.id === vendedorA.id);
    const adminRecon = data.vendedores.find((v: any) => v.id === adminA.id);
    expect(vendedorRecon.transacoes).toHaveLength(3);
    expect(vendedorRecon.totalDepositado).toBe(20);
    expect(vendedorRecon.totalPagoAoJogador).toBe(10);
    expect(vendedorRecon.totalLevantado).toBe(0);
    expect(vendedorRecon.saldoEsperado).toBe(70);
    expect(adminRecon.role).toBe("aldeia_admin");
    expect(adminRecon.saldoCashbox).toBe(25);
    expect(adminRecon.saldoEsperado).toBe(25);
    expect(data.resumo.totalRecebido).toBe(125);
    expect(data.resumo.totalDepositadoCashbox).toBe(20); // apenas movimentos da aldeia A; o depósito legado de B não entra no tenant
    expect(data.resumo.totalPagoAoJogador).toBe(10);
    expect(data.resumo.totalLevantadoCashbox).toBe(0);
    expect(data.resumo.saldoEsperadoGeral).toBe(95);
    expect(data.resumo.saldoCashboxGeral).toBe(95);
    expect(data.discrepanciaGeral).toBe(0);
    expect(data.resumo.totalDepositadoVault).toBe(120);
    expect(data.resumo.saldoVault).toBe(500);
    expect(data.resumo.saldoVaultReservadoLevantamentos).toBe(40);
    expect(data.resumo.saldoVaultDisponivel).toBe(460);
    expect(data.resumo.levantamentosPendentesValor).toBe(40);
    expect(data.resumo.levantamentosPendentesCount).toBe(1);
    expect(data.vault.saldoReservadoLevantamentos).toBe(40);
    expect(data.vault.saldoDisponivel).toBe(460);
    expect(data.resumo.pendentesValor).toBe(20);
    expect(data.resumo.pendentesCount).toBe(1);
    expect(data.pendentes).toHaveLength(1);
    expect(data.pendentes[0].aldeiaId).toBe(aldeiaA.id);
  });

  it("rejeita explicitamente o aldeiaId de outro tenant", async () => {
    state.user = {
      id: adminA.id,
      role: "aldeia_admin",
      aldeiaId: aldeiaA.id,
      aldeia: { nome: aldeiaA.nome },
    };

    const response = await request(aldeiaB.id);
    expect(response.status).toBe(403);
  });

  it("agrega todo o histórico da caixa e devolve apenas os últimos 20 movimentos", async () => {
    state.user = {
      id: adminA.id,
      role: "aldeia_admin",
      aldeiaId: aldeiaA.id,
      aldeia: { nome: aldeiaA.nome },
    };

    const suffix = Date.now();
    const operador = await prisma.user.create({
      data: {
        nome: "Operador com histórico extenso",
        email: `operador-historico-${suffix}@teste.pt`,
        password: "hash",
        role: "vendedor",
        aldeiaId: aldeiaA.id,
      },
    });
    const cashbox = await prisma.vendedorCashbox.create({
      data: { userId: operador.id, saldo: 25 },
    });
    await prisma.vendedorCashboxTransaction.createMany({
      data: Array.from({ length: 25 }, (_, index) => ({
        cashboxId: cashbox.id,
        tipo: "RECEBIDO_DO_JOGADOR" as const,
        valor: 1,
        descricao: `Recebimento histórico ${index + 1}`,
        criadoPorId: operador.id,
      })),
    });

    const response = await request();
    expect(response.status).toBe(200);
    const body = await response.json();
    const operadorData = body.data.vendedores.find((v: any) => v.id === operador.id);

    expect(operadorData.totalRecebido).toBe(25);
    expect(operadorData.saldoEsperado).toBe(25);
    expect(operadorData.saldoCashbox).toBe(25);
    expect(operadorData.discrepancia).toBe(0);
    expect(operadorData.transacoes).toHaveLength(20);

    // Evita contaminar o teste global seguinte com este operador temporário.
    await prisma.vendedorCashboxTransaction.deleteMany({ where: { cashboxId: cashbox.id } });
    await prisma.vendedorCashbox.delete({ where: { id: cashbox.id } });
    await prisma.user.delete({ where: { id: operador.id } });
  });

  it("mantém a visão global do Super Admin e agrega os cofres de todas as aldeias", async () => {
    state.user = {
      id: "super-admin-reconciliacao",
      role: "super_admin",
      aldeiaId: null,
      aldeia: null,
    };

    const response = await request();
    expect(response.status).toBe(200);
    const body = await response.json();
    const data = body.data;

    expect(data.vendedores).toHaveLength(4);
    expect(data.pendentes).toHaveLength(2);
    expect(data.resumo.totalRecebido).toBe(427);
    expect(data.resumo.totalDepositadoCashbox).toBe(23);
    expect(data.resumo.totalPagoAoJogador).toBe(10);
    expect(data.resumo.totalLevantadoCashbox).toBe(5);
    expect(data.resumo.saldoEsperadoGeral).toBe(389);
    expect(data.resumo.saldoCashboxGeral).toBe(389);
    expect(data.discrepanciaGeral).toBe(0);
    expect(data.resumo.pendentesValor).toBe(65);
    expect(data.resumo.pendentesCount).toBe(2);
    expect(data.resumo.totalDepositadoVault).toBe(350);
    expect(data.resumo.saldoVault).toBe(1400);
    expect(data.resumo.saldoVaultReservadoLevantamentos).toBe(110);
    expect(data.resumo.saldoVaultDisponivel).toBe(1290);
    expect(data.resumo.levantamentosPendentesValor).toBe(110);
    expect(data.resumo.levantamentosPendentesCount).toBe(2);
    expect(data.aldeias).toHaveLength(2);
    expect(data.aldeias.find((a: any) => a.id === aldeiaA.id).saldoDisponivel).toBe(460);
    expect(data.aldeias.find((a: any) => a.id === aldeiaB.id).saldoDisponivel).toBe(830);
  });
});
