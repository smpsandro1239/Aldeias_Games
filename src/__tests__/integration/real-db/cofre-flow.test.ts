// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect } from "vitest";
import { executeWithRetry } from "@/lib/transaction-retry";
import { criarPedidoDepositoCofre, processarPedidoDepositoCofre } from "@/lib/cofre-deposit";
import { criarPedidoLevantamentoCofre, processarLevantamentoCofre } from "@/lib/cofre-withdrawal";

import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";

describe("Real DB: Cofre e Cashbox (fluxo completo)", () => {
  let prisma: any;
  let aldeiaId: string;
  let vendedorId: string;
  let adminId: string;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();

    const aldeia = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Cofre",
        slug: "aldeia-cofre",
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: "cofre@aldeia.pt",
        morada: "Rua Cofre, 1",
      },
    });
    aldeiaId = aldeia.id;

    const vendedor = await prisma.user.create({
      data: {
        nome: "Vendedor Cofre",
        email: "vendedor.cofre@teste.pt",
        password: "$2b$10$fakehash",
        role: "vendedor",
        aldeiaId,
        saldo: 0,
      },
    });
    vendedorId = vendedor.id;

    const admin = await prisma.user.create({
      data: {
        nome: "Admin Cofre",
        email: "admin.cofre@teste.pt",
        password: "$2b$10$fakehash",
        role: "aldeia_admin",
        aldeiaId,
        saldo: 0,
      },
    });
    adminId = admin.id;

    await prisma.vendedorCashbox.create({
      data: { userId: vendedorId, saldo: 100 },
    });
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });


  it("deve confirmar depósito: cashbox decrementa, vault incrementa, transações criadas", async () => {
    const pedido = await prisma.pedidoDepositoCofre.create({
      data: {
        vendedorId,
        aldeiaId,
        valor: 40,
        descricao: "Depósito de teste",
        estado: "pendente",
        criadoPorId: vendedorId,
      },
    });

    await prisma.$transaction(async (tx: any) => {
      await tx.pedidoDepositoCofre.update({
        where: { id: pedido.id },
        data: {
          estado: "confirmado",
          confirmadoPorId: adminId,
          confirmadoAt: new Date(),
        },
      });

      const cashbox = await tx.vendedorCashbox.findUnique({
        where: { userId: vendedorId },
      });
      if (!cashbox || cashbox.saldo < pedido.valorCentsCentsCents) {
        throw new Error("Saldo insuficiente na caixa do vendedor");
      }

      await tx.vendedorCashbox.update({
        where: { userId: vendedorId },
        data: { saldoCents: { decrement: pedido.valorCentsCentsCents } },
      });

      await tx.vendedorCashboxTransaction.create({
        data: {
          cashboxId: cashbox.id,
          tipo: "DEPOSITADO_NO_COFRE",
          valor: pedido.valorCentsCentsCents,
          descricao: `Depósito no cofre: ${pedido.valorCentsCentsCents}€`,
          referencia: pedido.id,
          criadoPorId: adminId,
        },
      });

      const vault = await tx.vault.upsert({
        where: { aldeiaId },
        create: { aldeiaId, saldo: pedido.valorCentsCentsCents },
        update: { saldoCents: { increment: pedido.valorCentsCentsCents } },
      });

      await tx.vaultTransaction.create({
        data: {
          vaultId: vault.id,
          tipo: "deposito",
          valor: pedido.valorCentsCentsCents,
          descricao: `Depósito de Vendedor Cofre: ${pedido.valorCentsCentsCents}€`,
          referencia: pedido.id,
          estado: "confirmado",
          criadoPorId: vendedorId,
          aprovadoPorId: adminId,
          dataAprovacao: new Date(),
        },
      });
    });

    const pedidoFinal = await prisma.pedidoDepositoCofre.findUnique({
      where: { id: pedido.id },
    });
    expect(pedidoFinal.estado).toBe("confirmado");
    expect(pedidoFinal.confirmadoPorId).toBe(adminId);

    const cashboxFinal = await prisma.vendedorCashbox.findUnique({
      where: { userId: vendedorId },
    });
    expect(cashboxFinal.saldo).toBe(60);

    const vault = await prisma.vault.findUnique({ where: { aldeiaId } });
    expect(vault.saldoCentsCentsCents).toBe(40);

    const txns = await prisma.vaultTransaction.findMany({
      where: { vaultId: vault.id },
    });
    expect(txns).toHaveLength(1);
    expect(txns[0].tipo).toBe("deposito");
    expect(txns[0].estado).toBe("confirmado");
    expect(txns[0].valor).toBe(40);

    const cashboxTxns = await prisma.vendedorCashboxTransaction.findMany({
      where: { cashboxId: cashboxFinal.id },
    });
    expect(cashboxTxns).toHaveLength(1);
    expect(cashboxTxns[0].tipo).toBe("DEPOSITADO_NO_COFRE");

    await prisma.notificacao.create({
      data: {
        userId: vendedorId,
        tipo: "deposito_confirmado",
        titulo: "Depósito confirmado",
        mensagem: `O teu depósito de ${pedido.valorCentsCentsCents}€ foi confirmado`,
        lida: false,
      },
    });

    const notificacao = await prisma.notificacao.findFirst({
      where: { userId: vendedorId, tipo: "deposito_confirmado" },
    });
    expect(notificacao).toBeTruthy();
  });

  it("deve rejeitar depósito sem alterar saldos", async () => {
    const pedido = await prisma.pedidoDepositoCofre.create({
      data: {
        vendedorId,
        aldeiaId,
        valor: 20,
        estado: "pendente",
        criadoPorId: vendedorId,
      },
    });

    await prisma.pedidoDepositoCofre.update({
      where: { id: pedido.id },
      data: {
        estado: "rejeitado",
        rejeitadoPorId: adminId,
        motivoRejeicao: "Valor incorreto",
      },
    });

    const pedidoFinal = await prisma.pedidoDepositoCofre.findUnique({
      where: { id: pedido.id },
    });
    expect(pedidoFinal.estado).toBe("rejeitado");
    expect(pedidoFinal.motivoRejeicao).toBe("Valor incorreto");

    const cashbox = await prisma.vendedorCashbox.findUnique({
      where: { userId: vendedorId },
    });
    expect(cashbox.saldo).toBe(60);

    const vault = await prisma.vault.findUnique({ where: { aldeiaId } });
    expect(vault.saldoCentsCentsCents).toBe(40);

    await prisma.notificacao.create({
      data: {
        userId: vendedorId,
        tipo: "deposito_rejeitado",
        titulo: "Depósito rejeitado",
        mensagem: `O teu depósito de ${pedido.valorCentsCentsCents}€ foi rejeitado: Valor incorreto`,
        lida: false,
      },
    });

    const notificacao = await prisma.notificacao.findFirst({
      where: { userId: vendedorId, tipo: "deposito_rejeitado" },
    });
    expect(notificacao).toBeTruthy();
  });

  it("deve confirmar levantamento: vault decrementa e notifica vendedores", async () => {
    const vault = await prisma.vault.findUnique({ where: { aldeiaId } });
    const levantamento = await prisma.vaultTransaction.create({
      data: {
        vaultId: vault.id,
        tipo: "levantamento",
        valor: 15,
        descricao: "Material de festa",
        estado: "pendente",
        criadoPorId: adminId,
      },
    });

    await prisma.$transaction(async (tx: any) => {
      await tx.vaultTransaction.update({
        where: { id: levantamento.id },
        data: {
          estado: "confirmado",
          aprovadoPorId: adminId,
          dataAprovacao: new Date(),
          observacoes: `Aprovado por: Admin Cofre`,
        },
      });
      await tx.vault.update({
        where: { id: vault.id },
        data: { saldoCents: { decrement: levantamento.valorCentsCentsCents } },
      });
    });

    const levantamentoFinal = await prisma.vaultTransaction.findUnique({
      where: { id: levantamento.id },
    });
    expect(levantamentoFinal.estado).toBe("confirmado");
    expect(levantamentoFinal.aprovadoPorId).toBe(adminId);

    const vaultFinal = await prisma.vault.findUnique({ where: { aldeiaId } });
    expect(vaultFinal.saldo).toBe(25);

    await prisma.notificacao.create({
      data: {
        userId: adminId,
        tipo: "levantamento_confirmado",
        titulo: "Levantamento aprovado",
        mensagem: `O teu levantamento de ${levantamento.valorCentsCentsCents.toFixed(2)}€ foi aprovado.`,
        lida: false,
      },
    });

    const vendedores = await prisma.user.findMany({
      where: { aldeiaId, role: "vendedor", deletedAt: null },
      select: { id: true },
    });
    if (vendedores.length > 0) {
      await prisma.notificacao.createMany({
        data: vendedores.map((v: { id: string }) => ({
          userId: v.id,
          tipo: "levantamento_confirmado" as const,
          titulo: "Levantamento do cofre",
          mensagem: `Foi realizado um levantamento de ${levantamento.valorCentsCentsCents.toFixed(2)}€ do cofre da aldeia.`,
          lida: false,
        })),
      });
    }

    const notificacaoCriador = await prisma.notificacao.findFirst({
      where: { userId: adminId, tipo: "levantamento_confirmado" },
    });
    expect(notificacaoCriador).toBeTruthy();

    const notificacaoVendedor = await prisma.notificacao.findFirst({
      where: { userId: vendedorId, tipo: "levantamento_confirmado" },
    });
    expect(notificacaoVendedor).toBeTruthy();
  });

  it("deve bloquear levantamento sem saldo suficiente", async () => {
    const vault = await prisma.vault.findUnique({ where: { aldeiaId } });
    const levantamento = await prisma.vaultTransaction.create({
      data: {
        vaultId: vault.id,
        tipo: "levantamento",
        valor: 99999,
        descricao: "Valor impossível",
        estado: "pendente",
        criadoPorId: adminId,
      },
    });

    let erro: string | null = null;
    try {
      if (vault.saldoCentsCentsCents < levantamento.valorCentsCentsCents) {
        throw new Error(
          `Saldo insuficiente no cofre. Disponível: ${vault.saldoCentsCentsCents.toFixed(2)}€`
        );
      }
    } catch (e: any) {
      erro = e.message;
    }

    expect(erro).toContain("Saldo insuficiente");

    const final = await prisma.vaultTransaction.findUnique({
      where: { id: levantamento.id },
    });
    expect(final.estado).toBe("pendente");

    const vaultFinal = await prisma.vault.findUnique({ where: { aldeiaId } });
    expect(vaultFinal.saldo).toBe(25);
  });

  it("não deve creditar duas vezes com confirmações concorrentes (race)", async () => {
    const vault = await prisma.vault.findUnique({ where: { aldeiaId } });
    const saldoAntes = vault.saldoCentsCentsCents;

    const levantamento = await prisma.vaultTransaction.create({
      data: {
        vaultId: vault.id,
        tipo: "levantamento",
        valor: 10,
        descricao: "Race test",
        estado: "pendente",
        criadoPorId: adminId,
      },
    });

    const confirmar = async () => {
      await prisma.$transaction(async (tx: any) => {
        const claimed = await tx.vaultTransaction.updateMany({
          where: { id: levantamento.id, estado: "pendente" },
          data: {
            estado: "confirmado",
            aprovadoPorId: adminId,
            dataAprovacao: new Date(),
            observacoes: "Aprovado por: Admin Cofre",
          },
        });
        if (claimed.count === 0) {
          throw new Error("LEVANTAMENTO_JA_PROCESSADO");
        }
        const debited = await tx.vault.updateMany({
          where: { id: vault.id, saldoCents: { gte: levantamento.valorCentsCentsCents } },
          data: { saldoCents: { decrement: levantamento.valorCentsCentsCents } },
        });
        if (debited.count === 0) {
          throw new Error("SALDO_INSUFICIENTE_COFRE");
        }
      });
    };

    const sucesso = await Promise.allSettled([confirmar(), confirmar()]);

    expect(sucesso.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(sucesso.filter((r) => r.status === "rejected")).toHaveLength(1);

    const final = await prisma.vaultTransaction.findUnique({
      where: { id: levantamento.id },
    });
    expect(final.estado).toBe("confirmado");

    const vaultFinal = await prisma.vault.findUnique({ where: { aldeiaId } });
    expect(vaultFinal.saldo).toBe(saldoAntes - 10);
  });
  it("reserva pedidos pendentes e impede reservas concorrentes acima do saldo da caixa", async () => {
    const vendedor = await prisma.user.create({
      data: {
        nome: "Vendedor Reserva Cofre",
        email: "vendedor.reserva.cofre@teste.pt",
        password: "$2b$10$fakehash",
        role: "vendedor",
        aldeiaId,
        saldo: 0,
      },
    });
    await prisma.vendedorCashbox.create({ data: { userId: vendedor.id, saldo: 100 } });

    const criar = () =>
      executeWithRetry(() =>
        prisma.$transaction((tx: any) =>
          criarPedidoDepositoCofre(tx, {
            vendedorId: vendedor.id,
            actorUserId: vendedor.id,
            aldeiaId,
            valor: 70,
            isAdmin: false,
          })
        )
      );

    const resultados = await Promise.allSettled([criar(), criar()]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultados.filter((r) => r.status === "rejected")).toHaveLength(1);

    const [pedidos, caixa, auditoria] = await Promise.all([
      prisma.pedidoDepositoCofre.findMany({ where: { vendedorId: vendedor.id } }),
      prisma.vendedorCashbox.findUnique({ where: { userId: vendedor.id } }),
      prisma.auditLog.count({ where: { userId: vendedor.id, action: "deposito.criado" } }),
    ]);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].estado).toBe("pendente");
    expect(caixa.saldo).toBe(100);
    expect(auditoria).toBe(1);
  });

  it("reserva pedidos de depósito legados negativos pelo valor absoluto", async () => {
    const vendedor = await prisma.user.create({
      data: {
        nome: "Vendedor Depósito Legado",
        email: `vendedor.deposito.legado.${Date.now()}@teste.pt`,
        password: "$2b$10$fakehash",
        role: "vendedor",
        aldeiaId,
        saldo: 0,
      },
    });
    await prisma.vendedorCashbox.create({ data: { userId: vendedor.id, saldo: 100 } });
    await prisma.pedidoDepositoCofre.create({
      data: {
        vendedorId: vendedor.id,
        aldeiaId,
        valor: -30,
        descricao: "Pedido legado com sinal invertido",
        estado: "pendente",
        criadoPorId: vendedor.id,
      },
    });

    await expect(prisma.$transaction((tx: any) =>
      criarPedidoDepositoCofre(tx, {
        vendedorId: vendedor.id,
        actorUserId: vendedor.id,
        aldeiaId,
        valor: 80,
        isAdmin: false,
      })
    )).rejects.toThrow("SALDO_INSUFICIENTE_CAIXA");

    const [pedidos, caixa, auditorias] = await Promise.all([
      prisma.pedidoDepositoCofre.findMany({ where: { vendedorId: vendedor.id } }),
      prisma.vendedorCashbox.findUnique({ where: { userId: vendedor.id } }),
      prisma.auditLog.count({ where: { userId: vendedor.id, action: "deposito.criado" } }),
    ]);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].valor).toBe(-30);
    expect(caixa.saldo).toBe(100);
    expect(auditorias).toBe(0);
  });

  it("não permite confirmar em simultâneo dois depósitos que excedem a caixa", async () => {
    const vendedor = await prisma.user.create({
      data: {
        nome: "Vendedor Confirmação Concorrente",
        email: "vendedor.confirmacao.concorrente@teste.pt",
        password: "$2b$10$fakehash",
        role: "vendedor",
        aldeiaId,
        saldo: 0,
      },
    });
    const caixa = await prisma.vendedorCashbox.create({
      data: { userId: vendedor.id, saldo: 100 },
    });
    const pedidos = await Promise.all([1, 2].map((n) =>
      prisma.pedidoDepositoCofre.create({
        data: {
          vendedorId: vendedor.id,
          aldeiaId,
          valor: 80,
          descricao: `Pedido concorrente ${n}`,
          estado: "pendente",
          criadoPorId: vendedor.id,
        },
      })
    ));

    const confirmar = (pedidoId: string) =>
      executeWithRetry(() =>
        prisma.$transaction((tx: any) =>
          processarPedidoDepositoCofre(tx, {
            pedidoId,
            acao: "confirmar",
            actorUserId: adminId,
            aldeiaId,
          })
        )
      );

    const resultados = await Promise.allSettled(pedidos.map((p) => confirmar(p.id)));
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultados.filter((r) => r.status === "rejected")).toHaveLength(1);

    const [caixaFinal, pedidosFinais, movimentosCaixa, movimentosVault, auditorias] = await Promise.all([
      prisma.vendedorCashbox.findUnique({ where: { id: caixa.id } }),
      prisma.pedidoDepositoCofre.findMany({ where: { vendedorId: vendedor.id }, orderBy: { createdAt: "asc" } }),
      prisma.vendedorCashboxTransaction.findMany({ where: { cashboxId: caixa.id } }),
      prisma.vaultTransaction.findMany({ where: { referencia: { in: pedidos.map((p: any) => p.id) } } }),
      prisma.auditLog.count({ where: { resource: "pedido-deposito", action: "deposito.confirmado", resourceId: { in: pedidos.map((p: any) => p.id) } } }),
    ]);

    expect(caixaFinal.saldo).toBe(20);
    expect(pedidosFinais.filter((p: any) => p.estado === "confirmado")).toHaveLength(1);
    expect(pedidosFinais.filter((p: any) => p.estado === "pendente")).toHaveLength(1);
    expect(movimentosCaixa).toHaveLength(1);
    expect(movimentosVault).toHaveLength(1);
    expect(auditorias).toBe(1);
  });

  it("não permite processar depósito pertencente a outra aldeia", async () => {
    const outraAldeia = await prisma.aldeia.create({
      data: {
        nome: "Outra Aldeia Cofre",
        slug: `outra-aldeia-cofre-${Date.now()}`,
        tipoOrganizacao: "aldeia",
        telefone: "912345679",
        email: `outra-cofre-${Date.now()}@teste.pt`,
        morada: "Rua Outra, 2",
      },
    });
    const outroVendedor = await prisma.user.create({
      data: {
        nome: "Vendedor Outra Aldeia",
        email: `vendedor-outra-${Date.now()}@teste.pt`,
        password: "$2b$10$fakehash",
        role: "vendedor",
        aldeiaId: outraAldeia.id,
        saldo: 0,
      },
    });
    await prisma.vendedorCashbox.create({ data: { userId: outroVendedor.id, saldo: 100 } });
    const pedido = await prisma.pedidoDepositoCofre.create({
      data: {
        vendedorId: outroVendedor.id,
        aldeiaId: outraAldeia.id,
        valor: 40,
        estado: "pendente",
        criadoPorId: outroVendedor.id,
      },
    });

    await expect(
      prisma.$transaction((tx: any) =>
        processarPedidoDepositoCofre(tx, {
          pedidoId: pedido.id,
          acao: "confirmar",
          actorUserId: adminId,
          aldeiaId,
        })
      )
    ).rejects.toThrow("DEPOSITO_FORA_DO_ESCOPO");

    const [pedidoFinal, caixaFinal, vaultDaOutraAldeia, movimentos] = await Promise.all([
      prisma.pedidoDepositoCofre.findUnique({ where: { id: pedido.id } }),
      prisma.vendedorCashbox.findUnique({ where: { userId: outroVendedor.id } }),
      prisma.vault.findUnique({ where: { aldeiaId: outraAldeia.id } }),
      prisma.vaultTransaction.count({ where: { referencia: pedido.id } }),
    ]);
    expect(pedidoFinal.estado).toBe("pendente");
    expect(caixaFinal.saldo).toBe(100);
    expect(vaultDaOutraAldeia).toBeNull();
    expect(movimentos).toBe(0);
  });

  it("reserva levantamentos pendentes e liberta a reserva após rejeição", async () => {
    const aldeiaTeste = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Reserva Levantamento",
        slug: `aldeia-reserva-levantamento-${Date.now()}`,
        tipoOrganizacao: "aldeia",
        telefone: "912345680",
        email: `reserva-levantamento-${Date.now()}@teste.pt`,
        morada: "Rua Reserva, 3",
      },
    });
    const aldeiaLevantamentoId = aldeiaTeste.id;
    const vault = await prisma.vault.create({
      data: { aldeiaId: aldeiaLevantamentoId, saldo: 100 },
    });

    const primeiro = await prisma.$transaction((tx: any) =>
      criarPedidoLevantamentoCofre(tx, {
        valor: 60,
        descricao: "Levantamento a rejeitar",
        destino: "Fornecedor A",
        actorUserId: adminId,
        aldeiaId: aldeiaLevantamentoId,
      })
    );
    const segundo = await prisma.$transaction((tx: any) =>
      criarPedidoLevantamentoCofre(tx, {
        valor: 40,
        descricao: "Levantamento pendente",
        destino: "Fornecedor B",
        actorUserId: vendedorId,
        aldeiaId: aldeiaLevantamentoId,
      })
    );

    await expect(
      prisma.$transaction((tx: any) =>
        criarPedidoLevantamentoCofre(tx, {
          valor: 1,
          descricao: "Excede reservas",
          destino: "Fornecedor C",
          actorUserId: adminId,
          aldeiaId: aldeiaLevantamentoId,
        })
      )
    ).rejects.toThrow("SALDO_INSUFICIENTE_COFRE");

    await prisma.$transaction((tx: any) =>
      processarLevantamentoCofre(tx, {
        levantamentoId: primeiro.id,
        acao: "rejeitar",
        observacoes: "Pedido cancelado",
        actorUserId: vendedorId,
        aldeiaId: aldeiaLevantamentoId,
      })
    );

    const terceiro = await prisma.$transaction((tx: any) =>
      criarPedidoLevantamentoCofre(tx, {
        valor: 60,
        descricao: "Nova reserva após rejeição",
        destino: "Fornecedor D",
        actorUserId: adminId,
        aldeiaId: aldeiaLevantamentoId,
      })
    );

    const [estadoPrimeiro, estadoSegundo, estadoTerceiro, vaultFinal] = await Promise.all([
      prisma.vaultTransaction.findUnique({ where: { id: primeiro.id } }),
      prisma.vaultTransaction.findUnique({ where: { id: segundo.id } }),
      prisma.vaultTransaction.findUnique({ where: { id: terceiro.id } }),
      prisma.vault.findUnique({ where: { aldeiaId: aldeiaLevantamentoId } }),
    ]);
    expect(estadoPrimeiro.estado).toBe("rejeitado");
    expect(estadoSegundo.estado).toBe("pendente");
    expect(estadoTerceiro.estado).toBe("pendente");
    expect(vaultFinal.saldo).toBe(100);
  });

  it("impede auto-aprovação quando existem vários administradores activos", async () => {
    const aldeiaTeste = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Auto Aprovação",
        slug: `aldeia-auto-aprovacao-${Date.now()}`,
        tipoOrganizacao: "aldeia",
        telefone: "912345681",
        email: `auto-aprovacao-${Date.now()}@teste.pt`,
        morada: "Rua Reserva, 4",
      },
    });
    const aldeiaLevantamentoId = aldeiaTeste.id;
    const vault = await prisma.vault.create({
      data: { aldeiaId: aldeiaLevantamentoId, saldo: 100 },
    });
    const primeiroAdmin = await prisma.user.create({
      data: {
        nome: "Primeiro Admin Auto Aprovação",
        email: `primeiro-admin-auto-aprovacao-${Date.now()}@teste.pt`,
        password: "$2b$10$fakehash",
        role: "aldeia_admin",
        aldeiaId: aldeiaLevantamentoId,
        saldo: 0,
      },
    });
    await prisma.user.create({
      data: {
        nome: "Segundo Admin Auto Aprovação",
        email: `segundo-admin-auto-aprovacao-${Date.now()}@teste.pt`,
        password: "$2b$10$fakehash",
        role: "aldeia_admin",
        aldeiaId: aldeiaLevantamentoId,
        saldo: 0,
      },
    });
    const pedido = await prisma.$transaction((tx: any) =>
      criarPedidoLevantamentoCofre(tx, {
        valor: 25,
        descricao: "Auto aprovação",
        destino: "Fornecedor",
        actorUserId: primeiroAdmin.id,
        aldeiaId: aldeiaLevantamentoId,
      })
    );

    await expect(
      prisma.$transaction((tx: any) =>
        processarLevantamentoCofre(tx, {
          levantamentoId: pedido.id,
          acao: "confirmar",
          actorUserId: primeiroAdmin.id,
          aldeiaId: aldeiaLevantamentoId,
        })
      )
    ).rejects.toThrow("LEVANTAMENTO_AUTO_APROVACAO");

    const [pedidoFinal, vaultFinal] = await Promise.all([
      prisma.vaultTransaction.findUnique({ where: { id: pedido.id } }),
      prisma.vault.findUnique({ where: { aldeiaId: aldeiaLevantamentoId } }),
    ]);
    expect(pedidoFinal.estado).toBe("pendente");
    expect(vaultFinal.saldo).toBe(vault.saldoCentsCentsCents);
  });

});
