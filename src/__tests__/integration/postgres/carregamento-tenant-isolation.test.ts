// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { GET as getAdminPedidos } from '@/app/api/admin/pedidos-carregamento/route';
import { POST as postAdminConfirmar } from '@/app/api/admin/pedidos-carregamento/[id]/confirmar/route';
import { GET as getPedidos, PATCH as patchPedidos } from '@/app/api/pedidos-carregamento/route';
import { PUT as putCarregamento } from '@/app/api/carregamento/[id]/route';

const mocks = vi.hoisted(() => ({ user: null as any }));
vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: async () => mocks.user }));
describe.skipIf(!process.env.DATABASE_URL?.startsWith('postgresql://'))(
  'PostgreSQL 16 — isolamento tenant em pedidos de carregamento (P0 #9)',
  () => {
    let sequence = 0;
    beforeAll(async () => {
      await prisma.$connect();
      const permissionKeys = ['MANAGE_ALDEIA', 'EXECUTE_VENDA'] as const;
      for (const key of permissionKeys) {
        await prisma.permission.upsert({ where: { key }, update: {}, create: { key } });
      }
      const aldeiaAdminRole = await prisma.role.upsert({
        where: { name: 'ALDEIA_ADMIN' },
        update: {},
        create: { name: 'ALDEIA_ADMIN' },
      });
      const superAdminRole = await prisma.role.upsert({
        where: { name: 'SUPER_ADMIN' },
        update: {},
        create: { name: 'SUPER_ADMIN' },
      });
      const permissions = await prisma.permission.findMany({
        where: { key: { in: [...permissionKeys] } },
        select: { id: true },
      });
      await prisma.rolePermission.createMany({
        data: [aldeiaAdminRole, superAdminRole].flatMap(role =>
          permissions.map(permission => ({ roleId: role.id, permissionId: permission.id })),
        ),
        skipDuplicates: true,
      });
    });
    afterAll(async () => { await prisma.$disconnect(); });

    async function criarAldeia(prefix: string) {
      sequence += 1;
      return prisma.aldeia.create({
        data: {
          nome: `P0-9 ${prefix} ${sequence}`,
          slug: `p0-9-${prefix}-${sequence}`,
          tipoOrganizacao: 'aldeia',
          telefone: '912345678',
          email: `p0-9-${prefix}-${sequence}@teste.pt`,
          morada: 'Rua de Teste, 1',
        },
      });
    }

    async function criarAdmin(aldeiaId: string, prefix: string) {
      sequence += 1;
      const user = await prisma.user.create({
        data: {
          nome: `Admin ${prefix} ${sequence}`,
          email: `admin-p0-9-${prefix}-${sequence}@teste.pt`,
          password: '$2b$10$fakehash',
          role: 'aldeia_admin',
          aldeia: { connect: { id: aldeiaId } },
        },
      });
      const role = await prisma.role.findUniqueOrThrow({ where: { name: 'ALDEIA_ADMIN' } });
      await prisma.userAldeiaRole.create({
        data: { userId: user.id, aldeiaId, roleId: role.id },
      });
      return user;
    }

    async function criarVendedor(aldeiaId: string, prefix: string) {
      sequence += 1;
      const user = await prisma.user.create({
        data: {
          nome: `Vendedor ${prefix} ${sequence}`,
          email: `vendedor-p0-9-${prefix}-${sequence}@teste.pt`,
          password: '$2b$10$fakehash',
          role: 'vendedor',
          aldeia: { connect: { id: aldeiaId } },
        },
      });
      const role = await prisma.role.upsert({
        where: { name: 'COLABORADOR' },
        update: {},
        create: { name: 'COLABORADOR' },
      });
      const permission = await prisma.permission.findUniqueOrThrow({
        where: { key: 'EXECUTE_VENDA' },
      });
      await prisma.rolePermission.createMany({
        data: [{ roleId: role.id, permissionId: permission.id }],
        skipDuplicates: true,
      });
      await prisma.userGlobalRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      return user;
    }

    async function criarSuperAdmin(prefix: string) {
      sequence += 1;
      const user = await prisma.user.create({
        data: {
          nome: `Super Admin ${prefix} ${sequence}`,
          email: `super-admin-p0-9-${prefix}-${sequence}@teste.pt`,
          password: '$2b$10$fakehash',
          role: 'super_admin',
        },
      });
      const role = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
      await prisma.userGlobalRole.create({ data: { userId: user.id, roleId: role.id } });
      return user;
    }

    async function criarGlobalRoleSuperAdmin(prefix: string) {
      sequence += 1;
      const user = await prisma.user.create({
        data: {
          nome: `Global Role Super Admin ${prefix} ${sequence}`,
          email: `global-super-admin-p0-9-${prefix}-${sequence}@teste.pt`,
          password: '$2b$10$fakehash',
          role: 'user',
        },
      });
      const role = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
      await prisma.userGlobalRole.create({ data: { userId: user.id, roleId: role.id } });
      return user;
    }

    async function criarPedido(aldeiaId: string, prefix: string, vendedorId?: string) {
      sequence += 1;
      const jogador = await prisma.user.create({
        data: {
          nome: `Jogador ${prefix} ${sequence}`,
          email: `jogador-p0-9-${prefix}-${sequence}@teste.pt`,
          password: '$2b$10$fakehash',
          role: 'user',
          aldeia: { connect: { id: aldeiaId } },
          saldoCents: 500,
        },
      });
      const pedido = await prisma.pedidoCarregamento.create({
        data: {
          userId: jogador.id,
          aldeiaId,
          ...(vendedorId ? { vendedorId } : {}),
          valorCents: 2500,
          passwordOneTime: 'SECRET123',
          estado: 'pendente',
          tentativasErro: 0,
          requerAutorizacao: false,
          autorizado: false,
          metodoPagamento: 'dinheiro',
          metodoValidacao: 'password',
          ipOrigem: '127.0.0.1',
          dispositivo: 'vitest-p0-9',
        },
      });
      return { jogador, pedido };
    }

    function request(url: string, body?: unknown) {
      return new NextRequest(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    }

    async function snapshot(pedidoId: string, jogadorId: string, vendedorId?: string) {
      const [pedido, jogador, ledger, notificacoes, auditLogs, vendedor] = await Promise.all([
        prisma.pedidoCarregamento.findUnique({ where: { id: pedidoId } }),
        prisma.user.findUnique({ where: { id: jogadorId } }),
        prisma.transacao.count({ where: { userId: jogadorId } }),
        prisma.notificacao.count({ where: { userId: jogadorId } }),
        prisma.auditLog.count({ where: { resourceId: pedidoId } }),
        vendedorId ? prisma.user.findUnique({ where: { id: vendedorId } }) : Promise.resolve(null),
      ]);
      const cashbox = vendedorId
        ? await prisma.vendedorCashbox.findUnique({ where: { userId: vendedorId } })
        : null;
      const cashboxTransactions = cashbox
        ? await prisma.vendedorCashboxTransaction.count({ where: { cashboxId: cashbox.id } })
        : 0;
      return {
        saldoCents: jogador?.saldoCents,
        userUpdatedAt: jogador?.updatedAt?.toISOString(),
        estado: pedido?.estado,
        pedidoUpdatedAt: pedido?.updatedAt?.toISOString(),
        ledger,
        notificacoes,
        auditLogs,
        vendedorUpdatedAt: vendedor?.updatedAt?.toISOString() ?? null,
        cashboxSaldoCents: cashbox?.saldoCents ?? null,
        cashboxTransactions,
      };
    }

    it('Admin A e Admin B não conseguem mutar recursos da outra aldeia; não há efeitos laterais', async () => {
      const aldeiaA = await criarAldeia('a');
      const aldeiaB = await criarAldeia('b');
      const adminA = await criarAdmin(aldeiaA.id, 'a');
      const adminB = await criarAdmin(aldeiaB.id, 'b');
      const alvoA = await criarPedido(aldeiaA.id, 'a');
      const alvoB = await criarPedido(aldeiaB.id, 'b');

      for (const [actor, target] of [[adminA, alvoB], [adminB, alvoA]] as const) {
        const before = await snapshot(target.pedido.id, target.jogador.id);
        mocks.user = { id: actor.id, role: actor.role, aldeiaId: actor.aldeiaId };

        const patchConfirm = await patchPedidos(
          request('http://localhost/api/pedidos-carregamento', { pedidoId: target.pedido.id, acao: 'confirmar' }) as any,
        );
        expect(patchConfirm.status).toBe(403);

        const patchReject = await patchPedidos(
          request('http://localhost/api/pedidos-carregamento', { pedidoId: target.pedido.id, acao: 'rejeitar' }) as any,
        );
        expect(patchReject.status).toBe(403);

        for (const acao of ['autorizar', 'rejeitar']) {
          const put = await putCarregamento(
            request(`http://localhost/api/carregamento/${target.pedido.id}`, { pedidoId: target.pedido.id, acao }) as any,
          );
          expect(put.status).toBe(403);
        }

        const post = await postAdminConfirmar(
          request(`http://localhost/api/admin/pedidos-carregamento/${target.pedido.id}/confirmar`) as any,
          { params: Promise.resolve({ id: target.pedido.id }) },
        );
        expect(post.status).toBe(403);
        expect(await snapshot(target.pedido.id, target.jogador.id)).toEqual(before);
      }
    });

    it('GETs não expõem pedidos cross-tenant nem aceitam aldeiaId do cliente como âmbito', async () => {
      const aldeiaA = await criarAldeia('get-a');
      const aldeiaB = await criarAldeia('get-b');
      const adminA = await criarAdmin(aldeiaA.id, 'get-a');
      const pedidoA = await criarPedido(aldeiaA.id, 'get-a');
      const pedidoB = await criarPedido(aldeiaB.id, 'get-b');
      mocks.user = { id: adminA.id, role: adminA.role, aldeiaId: aldeiaA.id };

      const adminList = await getAdminPedidos(request('http://localhost/api/admin/pedidos-carregamento') as any);
      expect(adminList.status).toBe(200);
      const adminData = await adminList.json();
      expect(JSON.stringify(adminData)).toContain(pedidoA.pedido.id);
      expect(JSON.stringify(adminData)).not.toContain(pedidoB.pedido.id);

      const crossTenantList = await getPedidos(
        request(`http://localhost/api/pedidos-carregamento?aldeiaId=${aldeiaB.id}`) as any,
      );
      expect(crossTenantList.status).toBe(403);

      const ownPedidosA = await getPedidos(request('http://localhost/api/pedidos-carregamento') as any);
      expect(ownPedidosA.status).toBe(200);
      const ownPedidosABody = await ownPedidosA.json();
      expect(JSON.stringify(ownPedidosABody)).toContain(pedidoA.pedido.id);
      expect(JSON.stringify(ownPedidosABody)).not.toContain(pedidoB.pedido.id);

      const adminB = await criarAdmin(aldeiaB.id, 'get-b');
      mocks.user = { id: adminB.id, role: adminB.role, aldeiaId: aldeiaB.id };
      const adminListB = await getAdminPedidos(request('http://localhost/api/admin/pedidos-carregamento') as any);
      const ownPedidosB = await getPedidos(request('http://localhost/api/pedidos-carregamento') as any);
      expect(adminListB.status).toBe(200);
      expect(ownPedidosB.status).toBe(200);
      const [adminListBBody, ownPedidosBBody] = await Promise.all([
        adminListB.json(),
        ownPedidosB.json(),
      ]);
      expect(JSON.stringify(adminListBBody)).toContain(pedidoB.pedido.id);
      expect(JSON.stringify(adminListBBody)).not.toContain(pedidoA.pedido.id);
      expect(JSON.stringify(ownPedidosBBody)).toContain(pedidoB.pedido.id);
      expect(JSON.stringify(ownPedidosBBody)).not.toContain(pedidoA.pedido.id);
    });

    it('Vendedor não usa aldeiaId da sessão para ler ou mutar pedido de outro tenant', async () => {
      const aldeiaA = await criarAldeia('seller-a');
      const aldeiaB = await criarAldeia('seller-b');
      const vendedorA = await criarVendedor(aldeiaA.id, 'seller-a');
      // Fixture deliberada: o pedido B aponta para o vendedor, mas a atribuição
      // persistida do vendedor continua a ser a aldeia A. A claim da sessão B
      // não pode substituir essa atribuição.
      const alvoB = await criarPedido(aldeiaB.id, 'seller-b', vendedorA.id);
      mocks.user = { id: vendedorA.id, role: 'vendedor', aldeiaId: aldeiaB.id };
      const before = await snapshot(alvoB.pedido.id, alvoB.jogador.id, vendedorA.id);

      const get = await getPedidos(request('http://localhost/api/pedidos-carregamento') as any);
      expect(get.status).toBe(403);

      const patch = await patchPedidos(
        request('http://localhost/api/pedidos-carregamento', {
          pedidoId: alvoB.pedido.id,
          acao: 'confirmar',
        }) as any,
      );
      expect(patch.status).toBe(403);

      const put = await putCarregamento(
        request(`http://localhost/api/carregamento/${alvoB.pedido.id}`, {
          pedidoId: alvoB.pedido.id,
          password: 'SECRET123',
        }) as any,
      );
      expect(put.status).toBe(403);
      expect(await snapshot(alvoB.pedido.id, alvoB.jogador.id, vendedorA.id)).toEqual(before);
    });

    it('Super Admin mantém acesso global e consegue confirmar pedido', async () => {
      const aldeia = await criarAldeia('super');
      const target = await criarPedido(aldeia.id, 'super');
      const superAdmin = await criarSuperAdmin('mutation');
      mocks.user = { id: superAdmin.id, role: 'super_admin', aldeiaId: null };

      // O guard global reconhece o papel legacy e mantém a excepção transversal.
      const response = await postAdminConfirmar(
        request(`http://localhost/api/admin/pedidos-carregamento/${target.pedido.id}/confirmar`) as any,
        { params: Promise.resolve({ id: target.pedido.id }) },
      );
      expect(response.status).toBe(200);
      const [pedido, jogador, ledger] = await Promise.all([
        prisma.pedidoCarregamento.findUnique({ where: { id: target.pedido.id } }),
        prisma.user.findUnique({ where: { id: target.jogador.id } }),
        prisma.transacao.count({ where: { userId: target.jogador.id } }),
      ]);
      expect(pedido?.estado).toBe('confirmado');
      expect(jogador?.saldoCents).toBe(3000);
      expect(ledger).toBe(1);

      // Provas positivas adicionais: Super Admin conserva acesso nos restantes
      // handlers mutáveis, sem depender de um tenant atribuído.
      const patchConfirmTarget = await criarPedido(aldeia.id, 'super-patch-confirm');
      const patchRejectTarget = await criarPedido(aldeia.id, 'super-patch-reject');
      const putAuthorizeTarget = await criarPedido(aldeia.id, 'super-put-authorize');
      const putRejectTarget = await criarPedido(aldeia.id, 'super-put-reject');

      const patchConfirm = await patchPedidos(
        request('http://localhost/api/pedidos-carregamento', {
          pedidoId: patchConfirmTarget.pedido.id,
          acao: 'confirmar',
        }) as any,
      );
      expect(patchConfirm.status).toBe(200);

      const patchReject = await patchPedidos(
        request('http://localhost/api/pedidos-carregamento', {
          pedidoId: patchRejectTarget.pedido.id,
          acao: 'rejeitar',
        }) as any,
      );
      expect(patchReject.status).toBe(200);

      const putAuthorize = await putCarregamento(
        request(`http://localhost/api/carregamento/${putAuthorizeTarget.pedido.id}`, {
          pedidoId: putAuthorizeTarget.pedido.id,
          acao: 'autorizar',
        }) as any,
      );
      expect(putAuthorize.status).toBe(200);

      const putReject = await putCarregamento(
        request(`http://localhost/api/carregamento/${putRejectTarget.pedido.id}`, {
          pedidoId: putRejectTarget.pedido.id,
          acao: 'rejeitar',
        }) as any,
      );
      expect(putReject.status).toBe(200);
    });

    it('GETs falham fechado sem âmbito e preservam acesso global Super Admin', async () => {
      const aldeiaA = await criarAldeia('scope-a');
      const aldeiaB = await criarAldeia('scope-b');
      const pedidoA = await criarPedido(aldeiaA.id, 'scope-a');
      const pedidoB = await criarPedido(aldeiaB.id, 'scope-b');

      sequence += 1;
      const adminSemAldeia = await prisma.user.create({
        data: {
          nome: 'Admin sem aldeia P0-9',
          email: `admin-sem-aldeia-p0-9-${sequence}@teste.pt`,
          password: '$2b$10$fakehash',
          role: 'aldeia_admin',
        },
      });
      mocks.user = { id: adminSemAldeia.id, role: 'aldeia_admin', aldeiaId: null };
      const adminGet = await getAdminPedidos(request('http://localhost/api/admin/pedidos-carregamento') as any);
      const pedidosGet = await getPedidos(request('http://localhost/api/pedidos-carregamento') as any);
      expect(adminGet.status).toBe(403);
      expect(pedidosGet.status).toBe(403);

      const superAdmin = await criarSuperAdmin('get');
      mocks.user = { id: superAdmin.id, role: 'super_admin', aldeiaId: null };
      const globalAdminGet = await getAdminPedidos(request('http://localhost/api/admin/pedidos-carregamento') as any);
      const globalPedidosGet = await getPedidos(request('http://localhost/api/pedidos-carregamento') as any);
      expect(globalAdminGet.status).toBe(200);
      expect(globalPedidosGet.status).toBe(200);
      const [globalAdminBody, globalPedidosBody] = await Promise.all([
        globalAdminGet.json(),
        globalPedidosGet.json(),
      ]);
      expect(JSON.stringify(globalAdminBody)).toContain(pedidoA.pedido.id);
      expect(JSON.stringify(globalAdminBody)).toContain(pedidoB.pedido.id);
      expect(JSON.stringify(globalPedidosBody)).toContain(pedidoA.pedido.id);
      expect(JSON.stringify(globalPedidosBody)).toContain(pedidoB.pedido.id);

      // Papel SUPER_ADMIN atribuído via UserGlobalRole, sem role legacy e sem aldeia.
      const globalRoleAdmin = await criarGlobalRoleSuperAdmin('role-only');
      const pedidoGlobal = await criarPedido(aldeiaA.id, 'role-only');
      mocks.user = { id: globalRoleAdmin.id, role: globalRoleAdmin.role, aldeiaId: null };
      const globalRoleAdminGet = await getAdminPedidos(request('http://localhost/api/admin/pedidos-carregamento') as any);
      const globalRolePedidosGet = await getPedidos(request('http://localhost/api/pedidos-carregamento') as any);
      expect(globalRoleAdminGet.status).toBe(200);
      expect(globalRolePedidosGet.status).toBe(200);
      const postGlobalRole = await postAdminConfirmar(
        request(`http://localhost/api/admin/pedidos-carregamento/${pedidoGlobal.pedido.id}/confirmar`) as any,
        { params: Promise.resolve({ id: pedidoGlobal.pedido.id }) },
      );
      expect(postGlobalRole.status).toBe(200);

      const patchConfirmGlobal = await criarPedido(aldeiaA.id, 'global-role-patch-confirm');
      const patchRejectGlobal = await criarPedido(aldeiaA.id, 'global-role-patch-reject');
      const putAuthorizeGlobal = await criarPedido(aldeiaA.id, 'global-role-put-authorize');
      const putRejectGlobal = await criarPedido(aldeiaA.id, 'global-role-put-reject');

      const patchConfirmGlobalResponse = await patchPedidos(
        request('http://localhost/api/pedidos-carregamento', {
          pedidoId: patchConfirmGlobal.pedido.id,
          acao: 'confirmar',
        }) as any,
      );
      const patchRejectGlobalResponse = await patchPedidos(
        request('http://localhost/api/pedidos-carregamento', {
          pedidoId: patchRejectGlobal.pedido.id,
          acao: 'rejeitar',
        }) as any,
      );
      const putAuthorizeGlobalResponse = await putCarregamento(
        request(`http://localhost/api/carregamento/${putAuthorizeGlobal.pedido.id}`, {
          pedidoId: putAuthorizeGlobal.pedido.id,
          acao: 'autorizar',
        }) as any,
      );
      const putRejectGlobalResponse = await putCarregamento(
        request(`http://localhost/api/carregamento/${putRejectGlobal.pedido.id}`, {
          pedidoId: putRejectGlobal.pedido.id,
          acao: 'rejeitar',
        }) as any,
      );

      expect(patchConfirmGlobalResponse.status).toBe(200);
      expect(patchRejectGlobalResponse.status).toBe(200);
      expect(putAuthorizeGlobalResponse.status).toBe(200);
      expect(putRejectGlobalResponse.status).toBe(200);
    });
  },
);
