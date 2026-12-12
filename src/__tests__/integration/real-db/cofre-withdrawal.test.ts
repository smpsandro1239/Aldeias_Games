// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { executeWithRetry } from '@/lib/transaction-retry';
import {
  criarPedidoLevantamentoCofre,
  processarLevantamentoCofre,
} from '@/lib/cofre-withdrawal';
import {
  getPrisma,
  setupTestDatabase,
  teardownTestDatabase,
} from '../../helpers/test-db';

describe('Real DB: reservas e auditoria de levantamentos do cofre', () => {
  let prisma: any;
  let sequence = 0;

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  async function criarCenario(saldoCents = 10_000) {
    sequence += 1;
    const aldeia = await prisma.aldeia.create({
      data: {
        nome: `Aldeia Levantamento ${sequence}`,
        slug: `aldeia-levantamento-${sequence}`,
        tipoOrganizacao: 'aldeia',
        telefone: '912345678',
        email: `levantamento-${sequence}@aldeia.pt`,
        morada: 'Rua dos Levantamentos, 1',
      },
    });
    const admin = await prisma.user.create({
      data: {
        nome: `Admin Levantamento ${sequence}`,
        email: `admin-levantamento-${sequence}@teste.pt`,
        password: '$2b$10$fakehash',
        role: 'aldeia_admin',
        aldeiaId: aldeia.id,
        saldoCents: 0,
      },
    });
    const vault = await prisma.vault.create({
      data: { aldeiaId: aldeia.id, saldoCents },
    });
    return { aldeiaId: aldeia.id, adminId: admin.id, vaultId: vault.id };
  }

  it('rejeita levantamentos com fracção de cêntimo antes de criar a reserva', async () => {
    const cenario = await criarCenario(10_000);

    await expect(prisma.$transaction((tx: any) =>
      criarPedidoLevantamentoCofre(tx, {
        valorCents: 12.345,
        descricao: 'Valor com fracção de cêntimo',
        destino: 'Fornecedor',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      })
    )).rejects.toThrow('VALOR_LEVANTAMENTO_INVALIDO');

    expect(await prisma.vaultTransaction.count({ where: { vaultId: cenario.vaultId } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { aldeiaId: cenario.aldeiaId } })).toBe(0);
    const vault = await prisma.vault.findUnique({ where: { id: cenario.vaultId } });
    expect(vault.saldoCents).toBe(10_000);
  });

  it('impede duas reservas concorrentes que excederiam o saldo disponível', async () => {
    const cenario = await criarCenario(10_000);
    const solicitar = (valorCents: number) =>
      executeWithRetry(() =>
        prisma.$transaction((tx: any) =>
          criarPedidoLevantamentoCofre(tx, {
            valorCents,
            descricao: 'Pagamento de despesas da festa',
            destino: 'Fornecedor local',
            actorUserId: cenario.adminId,
            aldeiaId: cenario.aldeiaId,
          })
        )
      );

    const resultados = await Promise.allSettled([solicitar(8_000), solicitar(80)]);
    expect(resultados.filter((resultado) => resultado.status === 'fulfilled')).toHaveLength(1);
    expect(resultados.filter((resultado) => resultado.status === 'rejected')).toHaveLength(1);
    expect(await prisma.vaultTransaction.count({
      where: { vaultId: cenario.vaultId, tipo: 'levantamento', estado: 'pendente' },
    })).toBe(1);
    expect(await prisma.auditLog.count({
      where: { aldeiaId: cenario.aldeiaId, action: 'levantamento.solicitado' },
    })).toBe(1);
    const vault = await prisma.vault.findUnique({ where: { id: cenario.vaultId } });
    expect(vault.saldoCents).toBe(10_000);
  });

  it('reserva levantamentos legados negativos pelo valor absoluto', async () => {
    const cenario = await criarCenario(10_000);
    await prisma.vaultTransaction.create({
      data: {
        vaultId: cenario.vaultId,
        tipo: 'levantamento',
        valorCents: -30,
        descricao: 'Movimento legado com sinal invertido',
        estado: 'pendente',
        criadoPorId: cenario.adminId,
      },
    });

    await expect(prisma.$transaction((tx: any) =>
      criarPedidoLevantamentoCofre(tx, {
        valorCents: 8_000,
        descricao: 'Pedido que excederia o disponível',
        destino: 'Fornecedor',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      })
    )).rejects.toThrow('SALDO_INSUFICIENTE_COFRE');

    const pendentes = await prisma.vaultTransaction.findMany({
      where: { vaultId: cenario.vaultId, tipo: 'levantamento', estado: 'pendente' },
    });
    expect(pendentes).toHaveLength(1);
    expect(pendentes[0].valorCents).toBe(-30);
    expect(await prisma.auditLog.count({
      where: { aldeiaId: cenario.aldeiaId, action: 'levantamento.solicitado' },
    })).toBe(0);
  });

  it('permite auto-aprovação quando existe apenas um administrador activo', async () => {
    const cenario = await criarCenario(10_000);
    const levantamento = await prisma.$transaction((tx: any) =>
      criarPedidoLevantamentoCofre(tx, {
        valorCents: 2_000,
        descricao: 'Despesa urgente',
        destino: 'Fornecedor',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      })
    );

    await prisma.$transaction((tx: any) =>
      processarLevantamentoCofre(tx, {
        levantamentoId: levantamento.id,
        acao: 'confirmar',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      })
    );

    const [final, vault, auditorias] = await Promise.all([
      prisma.vaultTransaction.findUnique({ where: { id: levantamento.id } }),
      prisma.vault.findUnique({ where: { id: cenario.vaultId } }),
      prisma.auditLog.count({
        where: {
          resource: 'cofre-levantamento',
          resourceId: levantamento.id,
          action: 'levantamento.confirmado',
        },
      }),
    ]);
    expect(final.estado).toBe('confirmado');
    expect(vault.saldoCents).toBe(8_000);
    expect(auditorias).toBe(1);
  });

  it('guarda a referência do comprovativo ao aprovar um levantamento', async () => {
    const cenario = await criarCenario(10_000);
    const levantamento = await prisma.vaultTransaction.create({
      data: {
        vaultId: cenario.vaultId,
        tipo: 'levantamento',
        valorCents: 2_500,
        descricao: 'Transferência bancária manual',
        estado: 'pendente',
        criadoPorId: cenario.adminId,
      },
    });

    await prisma.$transaction((tx: any) =>
      processarLevantamentoCofre(tx, {
        levantamentoId: levantamento.id,
        acao: 'confirmar',
        comprovativoRef: 'transferencia-banco-2026-001',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      })
    );

    const final = await prisma.vaultTransaction.findUniqueOrThrow({ where: { id: levantamento.id } });
    expect(final.estado).toBe('confirmado');
    expect(final.comprovativoRef).toBe('transferencia-banco-2026-001');
  });

  it('impede auto-aprovação quando existem vários administradores activos', async () => {
    const cenario = await criarCenario(10_000);
    await prisma.user.create({
      data: {
        nome: 'Segundo administrador',
        email: `admin-adicional-${sequence}@teste.pt`,
        password: '$2b$10$fakehash',
        role: 'aldeia_admin',
        aldeiaId: cenario.aldeiaId,
        saldoCents: 0,
      },
    });
    const levantamento = await prisma.vaultTransaction.create({
      data: {
        vaultId: cenario.vaultId,
        tipo: 'levantamento',
        valorCents: 2_000,
        descricao: 'Pedido com dupla aprovação',
        estado: 'pendente',
        criadoPorId: cenario.adminId,
      },
    });

    await expect(prisma.$transaction((tx: any) =>
      processarLevantamentoCofre(tx, {
        levantamentoId: levantamento.id,
        acao: 'confirmar',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      })
    )).rejects.toThrow('LEVANTAMENTO_AUTO_APROVACAO');

    const [final, vault] = await Promise.all([
      prisma.vaultTransaction.findUnique({ where: { id: levantamento.id } }),
      prisma.vault.findUnique({ where: { id: cenario.vaultId } }),
    ]);
    expect(final.estado).toBe('pendente');
    expect(vault.saldoCents).toBe(10_000);
  });

  it('confirma apenas uma vez quando chegam duas aprovações concorrentes', async () => {
    const cenario = await criarCenario(10_000);
    const levantamento = await prisma.vaultTransaction.create({
      data: {
        vaultId: cenario.vaultId,
        tipo: 'levantamento',
        valorCents: 6_000,
        descricao: 'Levantamento para despesas',
        estado: 'pendente',
        criadoPorId: cenario.adminId,
      },
    });
    const confirmar = () =>
      executeWithRetry(() =>
        prisma.$transaction((tx: any) =>
          processarLevantamentoCofre(tx, {
            levantamentoId: levantamento.id,
            acao: 'confirmar',
            actorUserId: cenario.adminId,
            aldeiaId: cenario.aldeiaId,
          })
        )
      );

    const resultados = await Promise.allSettled([confirmar(), confirmar()]);
    expect(resultados.filter((resultado) => resultado.status === 'fulfilled')).toHaveLength(1);
    expect(resultados.filter((resultado) => resultado.status === 'rejected')).toHaveLength(1);

    const [final, vault, auditorias] = await Promise.all([
      prisma.vaultTransaction.findUnique({ where: { id: levantamento.id } }),
      prisma.vault.findUnique({ where: { id: cenario.vaultId } }),
      prisma.auditLog.count({
        where: {
          resource: 'cofre-levantamento',
          resourceId: levantamento.id,
          action: 'levantamento.confirmado',
        },
      }),
    ]);
    expect(final.estado).toBe('confirmado');
    expect(vault.saldoCents).toBe(4_000);
    expect(auditorias).toBe(1);
  });

  it('liberta a reserva após rejeição e regista a auditoria na mesma transação', async () => {
    const cenario = await criarCenario(10_000);
    const levantamento = await prisma.vaultTransaction.create({
      data: {
        vaultId: cenario.vaultId,
        tipo: 'levantamento',
        valorCents: 9_000,
        descricao: 'Pedido a rejeitar',
        estado: 'pendente',
        criadoPorId: cenario.adminId,
      },
    });

    await prisma.$transaction((tx: any) =>
      processarLevantamentoCofre(tx, {
        levantamentoId: levantamento.id,
        acao: 'rejeitar',
        observacoes: 'Despesa não autorizada',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      })
    );

    const novo = await prisma.$transaction((tx: any) =>
      criarPedidoLevantamentoCofre(tx, {
        valorCents: 10_000,
        descricao: 'Novo pedido após rejeição',
        destino: 'Fornecedor',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      })
    );
    expect(novo.estado).toBe('pendente');
    expect(await prisma.auditLog.count({
      where: { resource: 'cofre-levantamento', resourceId: levantamento.id, action: 'levantamento.rejeitado' },
    })).toBe(1);
  });

  it('reverte estado, saldo e auditoria quando a transação financeira aborta', async () => {
    const cenario = await criarCenario(10_000);
    const levantamento = await prisma.vaultTransaction.create({
      data: {
        vaultId: cenario.vaultId,
        tipo: 'levantamento',
        valorCents: 3_000,
        descricao: 'Pedido para teste de rollback',
        estado: 'pendente',
        criadoPorId: cenario.adminId,
      },
    });

    await expect(prisma.$transaction(async (tx: any) => {
      await processarLevantamentoCofre(tx, {
        levantamentoId: levantamento.id,
        acao: 'confirmar',
        actorUserId: cenario.adminId,
        aldeiaId: cenario.aldeiaId,
      });
      throw new Error('FORCAR_ROLLBACK');
    })).rejects.toThrow('FORCAR_ROLLBACK');

    const [final, vault, auditorias] = await Promise.all([
      prisma.vaultTransaction.findUnique({ where: { id: levantamento.id } }),
      prisma.vault.findUnique({ where: { id: cenario.vaultId } }),
      prisma.auditLog.count({
        where: { resource: 'cofre-levantamento', resourceId: levantamento.id },
      }),
    ]);
    expect(final.estado).toBe('pendente');
    expect(vault.saldoCents).toBe(10_000);
    expect(auditorias).toBe(0);
  });
});
