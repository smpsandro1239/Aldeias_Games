// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { generateToken, getFullUserFromRequest } from '@/lib/auth';
import { PATCH as patchVendorCommission } from '@/app/api/admin/vendedores/route';

describe.skipIf(!process.env.DATABASE_URL?.startsWith('postgresql://'))(
  'PostgreSQL 16 — V9 persistência de comissão de vendedor',
  () => {
    const suffix = `${process.pid}-${globalThis.crypto.randomUUID()}`;
    const createdUserIds: string[] = [];
    const createdSaleIds: string[] = [];
    const createdEventIds: string[] = [];
    const createdGameIds: string[] = [];
    const createdParticipationIds: string[] = [];
    let aldeiaId = '';
    let adminId = '';
    let adminToken = '';

    function makeRequest(body: unknown): NextRequest {
      return new NextRequest('http://localhost:3000/api/admin/vendedores', {
        method: 'PATCH',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'content-type': 'application/json',
          'x-forwarded-for': '127.0.0.1',
          'user-agent': 'vitest-v9-postgres',
        },
        body: JSON.stringify(body),
      });
    }

    async function assertAuthenticatedRequest(request: NextRequest) {
      const user = await getFullUserFromRequest(request);
      expect(user).not.toBeNull();
      expect(user?.id).toBe(adminId);
    }

    async function criarVendedorECenario(label: string, comissaoAtiva: boolean) {
      const vendedor = await prisma.user.create({
        data: {
          nome: `V9 Vendedor ${label} ${suffix}`,
          email: `v9-${label}-${suffix}@teste.invalid`,
          password: '$2b$10$fakehash',
          role: 'vendedor',
          aldeiaId,
          saldoCents: 3750,
          comissaoAtiva,
          comissaoPercentual: 10,
          comissaoTotalCents: 125,
        },
      });
      createdUserIds.push(vendedor.id);

      const evento = await prisma.evento.create({ data: {
        nome: `Evento V9 ${label} ${suffix}`, slug: `evento-v9-${label}-${suffix.toLowerCase()}`,
        dataInicio: new Date(), dataFim: new Date(Date.now() + 86_400_000), aldeiaId,
      } });
      createdEventIds.push(evento.id);
      const jogo = await prisma.jogo.create({ data: {
        nome: `Jogo V9 ${label} ${suffix}`, tipo: 'rifa', configuracao: '{}', precoCents: 10000,
        stockInicial: 1, stockAtual: 1, eventoId: evento.id, aldeiaId,
      } });
      createdGameIds.push(jogo.id);
      const participacao = await prisma.participacao.create({ data: {
        dadosParticipacao: '{}', valorPagoCents: 10000, metodoPagamento: 'dinheiro',
        estadoPagamento: 'concluido', vendedorId: vendedor.id, jogoId: jogo.id,
      } });
      createdParticipationIds.push(participacao.id);
      const venda = await prisma.transacao.create({ data: {
        userId: vendedor.id, tipo: 'pagamento_jogo', valorCents: -10000,
        descricao: `V9 venda elegível ${label}`, estado: 'concluido', referencia: participacao.id,
      } });
      createdSaleIds.push(venda.id);

      await prisma.comissao.create({
        data: {
          vendedorId: vendedor.id,
          percentual: 10,
          aldeiaId,
        },
      });

      return { vendedorId: vendedor.id, vendaId: venda.id, participacaoId: participacao.id };
    }

    async function snapshot(vendedorId: string, participacaoId: string) {
      const [user, comissoes] = await Promise.all([
        prisma.user.findUniqueOrThrow({
          where: { id: vendedorId },
          select: { saldoCents: true, comissaoTotalCents: true, comissaoAtiva: true },
        }),
        prisma.transacao.findMany({
          where: {
            userId: vendedorId,
            tipo: 'comissao',
            referencia: `COMISSAO:POS:${participacaoId}`,
          },
          select: { id: true, valorCents: true, tipo: true, referencia: true, estado: true },
        }),
      ]);
      return { user, comissoes };
    }

    beforeAll(async () => {
      await prisma.$connect();

      const aldeia = await prisma.aldeia.create({
        data: {
          nome: `Aldeia V9 ${suffix}`,
          slug: `aldeia-v9-${suffix.toLowerCase()}`,
          tipoOrganizacao: 'aldeia',
          telefone: '912345678',
          email: `aldeia-v9-${suffix}@teste.invalid`,
          morada: 'Rua da Prova V9, 1',
        },
      });
      aldeiaId = aldeia.id;

      const [permission, role] = await Promise.all([
        prisma.permission.upsert({
          where: { key: 'MANAGE_ALDEIA' },
          update: {},
          create: { key: 'MANAGE_ALDEIA', description: 'Gerir aldeia' },
        }),
        prisma.role.upsert({
          where: { name: 'SUPER_ADMIN' },
          update: {},
          create: { name: 'SUPER_ADMIN', description: 'Super administrador de teste V9' },
        }),
      ]);
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        update: {},
        create: { roleId: role.id, permissionId: permission.id },
      });

      const admin = await prisma.user.create({
        data: {
          nome: `Admin V9 ${suffix}`,
          email: `admin-v9-${suffix}@teste.invalid`,
          password: '$2b$10$fakehash',
          role: 'super_admin',
          saldoCents: 0,
        },
      });
      adminId = admin.id;
      createdUserIds.push(admin.id);

      await prisma.userGlobalRole.create({
        data: { userId: adminId, roleId: role.id },
      });
      await prisma.twoFactorAuth.create({
        data: { userId: adminId, secret: 'V9-POSTGRES-TEST-SECRET', enabled: true },
      });
      adminToken = await generateToken({
        userId: admin.id,
        email: admin.email,
        role: admin.role,
        aldeiaId: null,
        mfaVerified: true,
      });
    });

    afterAll(async () => {
      adminToken = '';
      if (createdSaleIds.length) {
        await prisma.transacao.deleteMany({ where: { id: { in: createdSaleIds } } });
      }
      if (createdParticipationIds.length) await prisma.participacao.deleteMany({ where: { id: { in: createdParticipationIds } } });
      if (createdGameIds.length) await prisma.jogo.deleteMany({ where: { id: { in: createdGameIds } } });
      if (createdEventIds.length) await prisma.evento.deleteMany({ where: { id: { in: createdEventIds } } });
      if (createdUserIds.length) {
        await prisma.transacao.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.auditLog.deleteMany({ where: { userId: adminId } });
        await prisma.comissao.deleteMany({ where: { vendedorId: { in: createdUserIds } } });
        await prisma.twoFactorAuth.deleteMany({ where: { userId: adminId } });
        await prisma.userGlobalRole.deleteMany({ where: { userId: adminId } });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
      if (aldeiaId) await prisma.aldeia.delete({ where: { id: aldeiaId } });
      await prisma.$disconnect();
    });

    it('A — comissão desligada: responde 409 e não altera saldo, acumulado ou ledger', async () => {
      const cenario = await criarVendedorECenario('off', false);
      const antes = await snapshot(cenario.vendedorId, cenario.participacaoId);

      const request = makeRequest({ vendaId: cenario.vendaId });
      await assertAuthenticatedRequest(request);
      const response = await patchVendorCommission(request);
      const body = await response.json();
      const depois = await snapshot(cenario.vendedorId, cenario.participacaoId);

      console.log('V9-A PostgreSQL persisted evidence', JSON.stringify({
        httpStatus: response.status,
        response: body,
        before: antes,
        after: depois,
        referencia: `COMISSAO:POS:${cenario.participacaoId}`,
      }));

      expect(response.status).toBe(409);
      expect(antes.user.saldoCents).toBe(depois.user.saldoCents);
      expect(antes.user.comissaoTotalCents).toBe(125);
      expect(depois.user.comissaoTotalCents).toBe(125);
      expect(antes.comissoes).toHaveLength(0);
      expect(depois.comissoes).toHaveLength(0);
    });

    it('B — comissão activa: calcula 10% e persiste incremento e transação', async () => {
      const cenario = await criarVendedorECenario('on', true);
      const antes = await snapshot(cenario.vendedorId, cenario.participacaoId);

      const response = await patchVendorCommission(makeRequest({ vendaId: cenario.vendaId }));
      const body = await response.json();
      const depois = await snapshot(cenario.vendedorId, cenario.participacaoId);

      console.log('V9-B PostgreSQL persisted evidence', JSON.stringify({
        httpStatus: response.status,
        response: body,
        before: antes,
        after: depois,
        referencia: `COMISSAO:POS:${cenario.participacaoId}`,
      }));

      expect(response.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.alreadyProcessed).toBe(false);
      expect(body.comissao).toBe(10);
      expect(antes.user.comissaoTotalCents).toBe(125);
      expect(depois.user.comissaoTotalCents).toBe(1125);
      expect(depois.user.saldoCents).toBe(antes.user.saldoCents);
      expect(depois.comissoes).toHaveLength(1);
      expect(depois.comissoes[0]).toMatchObject({
        tipo: 'comissao',
        valorCents: 1000,
        referencia: `COMISSAO:POS:${cenario.participacaoId}`,
      });

      await prisma.auditLog.create({
        data: {
          userId: adminId,
          aldeiaId,
          action: 'V9_TEST_SCENARIO',
          resource: 'transacao',
          resourceId: cenario.vendaId,
          metadata: { vendedorId: cenario.vendedorId },
        },
      });
    });

    it('C — repetição da mesma venda: mantém uma transação e um único incremento', async () => {
      // C é autónomo: não depende do AuditLog nem do resultado/asserts do cenário B.
      const cenario = await criarVendedorECenario('idempotencia', true);
      const antesPrimeira = await snapshot(cenario.vendedorId, cenario.participacaoId);

      const primeiraRequest = makeRequest({ vendaId: cenario.vendaId });
      await assertAuthenticatedRequest(primeiraRequest);
      const primeiraResponse = await patchVendorCommission(primeiraRequest);
      const primeiraBody = await primeiraResponse.json();
      const depoisPrimeira = await snapshot(cenario.vendedorId, cenario.participacaoId);

      const segundaRequest = makeRequest({ vendaId: cenario.vendaId });
      await assertAuthenticatedRequest(segundaRequest);
      const segundaResponse = await patchVendorCommission(segundaRequest);
      const segundaBody = await segundaResponse.json();
      const depoisSegunda = await snapshot(cenario.vendedorId, cenario.participacaoId);

      console.log('V9-C PostgreSQL persisted evidence', JSON.stringify({
        primeira: {
          httpStatus: primeiraResponse.status,
          response: primeiraBody,
          snapshot: depoisPrimeira,
        },
        segunda: {
          httpStatus: segundaResponse.status,
          response: segundaBody,
          snapshot: depoisSegunda,
        },
        beforeFirstCall: antesPrimeira,
        afterFirstCall: depoisPrimeira,
        afterSecondCall: depoisSegunda,
        referencia: `COMISSAO:POS:${cenario.participacaoId}`,
      }));

      expect(primeiraResponse.status).toBe(200);
      expect(primeiraBody.success).toBe(true);
      expect(primeiraBody.alreadyProcessed).toBe(false);
      expect(depoisPrimeira.comissoes).toHaveLength(1);
      expect(depoisPrimeira.comissoes[0].valorCents).toBe(1000);
      expect(depoisPrimeira.user.comissaoTotalCents).toBe(1125);

      expect(segundaResponse.status).toBe(200);
      expect(segundaBody.success).toBe(true);
      expect(segundaBody.alreadyProcessed).toBe(true);
      expect(depoisSegunda.comissoes).toHaveLength(1);
      expect(depoisSegunda.comissoes[0].id).toBe(depoisPrimeira.comissoes[0].id);
      expect(depoisSegunda.comissoes[0].valorCents).toBe(1000);
      expect(depoisSegunda.user.comissaoTotalCents).toBe(1125);
      expect(depoisSegunda.user.comissaoTotalCents).toBe(depoisPrimeira.user.comissaoTotalCents);
      expect(depoisSegunda.user.saldoCents).toBe(depoisPrimeira.user.saldoCents);
    });
  },
);
