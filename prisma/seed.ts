/// <reference types="node" />
import { PrismaClient, UserRole, TipoJogo, EstadoJogo, MetodoPagamento, EstadoPagamento, RoleName, PermissionKey } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createInitialLedgerEntries, ensureInitialLedgerIndex } from './seed-ledger';
import { getSeedUserPassword, SEED_BCRYPT_COST } from '../src/lib/seed-credentials';

const prisma = new PrismaClient();

async function main() {
  await ensureInitialLedgerIndex(prisma);
  await prisma.$transaction(async (tx) => {
  console.log('🌱 SEED MÍNIMO - Criando dados para teste');

  // Limpar dados relevantes (em ordem correta para evitar problemas de foreign key)
  try {
    // Delete in order: children first, then parents
    await tx.premio.deleteMany();
    await tx.jogo.deleteMany();
    await tx.evento.deleteMany();
    await tx.aldeia.deleteMany();
    await tx.plano.deleteMany();
    await tx.userGlobalRole.deleteMany();
    await tx.userPermission.deleteMany();
    await tx.rolePermission.deleteMany();
    await tx.user.deleteMany();
    await tx.role.deleteMany();
    await tx.permission.deleteMany();
  } catch (e) {
    console.warn('Erro na limpeza (pode ser normal na primeira execução):', e);
  }

  // Criar permissões básicas
  const permissions = [
    { key: PermissionKey.VIEW_ALDEIA, description: 'ver aldeia' },
    { key: PermissionKey.VIEW_EVENTO, description: 'ver evento' },
    { key: PermissionKey.VIEW_JOGO, description: 'ver jogo' },
    { key: PermissionKey.EXECUTE_VENDA, description: 'executar venda' },
    { key: PermissionKey.VIEW_VENDAS, description: 'ver vendas' },
  ];

  const createdPermissions: Record<string, any> = {};
  for (const perm of permissions) {
    const p = await tx.permission.upsert({
      where: { key: perm.key },
      update: perm,
      create: perm,
    });
    createdPermissions[perm.key] = p;
  }
  console.log(`✅ ${permissions.length} permissões`);

  // Criar roles
  const roleNames = [
    { name: RoleName.SUPER_ADMIN, description: 'Super Admin', permissions: [PermissionKey.VIEW_ALDEIA, PermissionKey.VIEW_EVENTO, PermissionKey.VIEW_JOGO, PermissionKey.EXECUTE_VENDA, PermissionKey.VIEW_VENDAS] },
    { name: RoleName.ALDEIA_ADMIN, description: 'Admin Aldeia', permissions: [PermissionKey.VIEW_ALDEIA, PermissionKey.VIEW_EVENTO, PermissionKey.VIEW_JOGO, PermissionKey.EXECUTE_VENDA, PermissionKey.VIEW_VENDAS] },
    { name: RoleName.GESTOR, description: 'Gestor', permissions: [PermissionKey.VIEW_ALDEIA, PermissionKey.VIEW_EVENTO, PermissionKey.VIEW_JOGO, PermissionKey.EXECUTE_VENDA, PermissionKey.VIEW_VENDAS] },
    { name: RoleName.COLABORADOR, description: 'Colaborador', permissions: [PermissionKey.VIEW_ALDEIA, PermissionKey.VIEW_EVENTO, PermissionKey.VIEW_JOGO] },
    { name: RoleName.VIEWER, description: 'Utilizador', permissions: [PermissionKey.VIEW_ALDEIA, PermissionKey.VIEW_EVENTO, PermissionKey.VIEW_JOGO] },
  ];

  const createdRoles: Record<string, any> = {};
  for (const roleData of roleNames) {
    const role = await tx.role.upsert({
      where: { name: roleData.name },
      update: { description: roleData.description },
      create: { name: roleData.name, description: roleData.description },
    });
    createdRoles[roleData.name] = role;

    for (const permKey of roleData.permissions) {
      await tx.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: createdPermissions[permKey].id
          }
        },
        update: {},
        create: {
          roleId: role.id,
          permissionId: createdPermissions[permKey].id
        }
      });
    }
  }
  console.log(`✅ ${roleNames.length} roles`);

  // Criar plano básico
  const plano = await tx.plano.upsert({
    where: { id: 'plano-basico' },
    update: {
      descricao: 'Plano gratuito para testes',
      precoMensalCents: 0,
      maxEventos: 10,
      maxJogos: 100,
      maxParticipacoes: 10000,
      maxVendedores: 10,
      ativo: true,
    },
    create: {
      id: 'plano-basico',
      nome: 'Básico',
      descricao: 'Plano gratuito para testes',
      precoMensalCents: 0,
      maxEventos: 10,
      maxJogos: 100,
      maxParticipacoes: 10000,
      maxVendedores: 10,
      ativo: true,
    }
  });
  console.log('✅ Plano criado');

  // Criar hash de senha
  const passwordHash = await bcrypt.hash(getSeedUserPassword(), SEED_BCRYPT_COST);

  // Criar utilizador de teste (admin)
  const admin = await tx.user.upsert({
    where: { email: 'admin@teste.pt' },
    update: {
      password: passwordHash,
      nome: 'Admin Teste',
      telefone: '+351 912 345 678',
      role: UserRole.super_admin,
      emailVerificado: true,
      saldoCents: 100000,
    },
    create: {
      email: 'admin@teste.pt',
      password: passwordHash,
      nome: 'Admin Teste',
      telefone: '+351 912 345 678',
      role: UserRole.super_admin,
      emailVerificado: true,
      saldoCents: 100000,
    }
  });
  console.log('✅ Utilizador admin criado');
  const usersWithBalance = [admin];

  // Ligar utilizador ao role
  await tx.userGlobalRole.upsert({
    where: { userId_roleId: { userId: admin.id, roleId: createdRoles[RoleName.SUPER_ADMIN].id } },
    update: {},
    create: { userId: admin.id, roleId: createdRoles[RoleName.SUPER_ADMIN].id }
  });

  // Criar utilizadores de teste para quick login
  const testUsers = [
    { id: 'demo-super-admin', email: 'admin@aldeias.pt', role: UserRole.super_admin, nome: 'Super Admin', roleName: RoleName.SUPER_ADMIN },
    { id: 'demo-aldeia-admin', email: 'aldeia@gmail.com', role: UserRole.aldeia_admin, nome: 'Admin Aldeia', roleName: RoleName.ALDEIA_ADMIN },
    { id: 'demo-vendedor', email: 'vendedor@gmail.com', role: UserRole.vendedor, nome: 'Vendedor', roleName: RoleName.GESTOR },
    { id: 'demo-user', email: 'smpsandro1239@gmail.com', role: UserRole.user, nome: 'Jogador', roleName: RoleName.VIEWER }
  ];

  for (const userData of testUsers) {
    const user = await tx.user.upsert({
      where: { email: userData.email },
      update: {
        id: userData.id,
        password: passwordHash,
        nome: userData.nome,
        telefone: '+351 912 345 678',
        role: userData.role,
        emailVerificado: true,
        saldoCents: 100000,
      },
      create: {
        id: userData.id,
        email: userData.email,
        password: passwordHash,
        nome: userData.nome,
        telefone: '+351 912 345 678',
        role: userData.role,
        emailVerificado: true,
        saldoCents: 100000,
      }
    });
    usersWithBalance.push(user);
    console.log(`✅ Utilizador ${userData.nome} criado`);

    // Ligar utilizador ao role correspondente
    await tx.userGlobalRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: createdRoles[userData.roleName].id } },
      update: {},
      create: { userId: user.id, roleId: createdRoles[userData.roleName].id }
    });
  }

  // Criar aldeia de teste
  const aldeia = await tx.aldeia.upsert({
    where: { slug: 'teste-aldeia' },
    update: {
      nome: 'Aldeia de Teste',
      slug: 'teste-aldeia',
      tipoOrganizacao: 'aldeia',
      descricao: 'Aldeia para testes',
      morada: 'Rua de Teste, 1',
      codigoPostal: '1000-000',
      localidade: 'Teste',
      telefone: '+351 912 345 678',
      email: 'geral@teste-aldeia.pt',
      responsavel: 'Admin Teste',
      planoId: plano.id,
      permitirMBWay: false,
      permitirStripe: false,
      metodosPagamentoDefault: '["saldo","dinheiro"]',
      autorizacaoCM: true,
      documentosVerificados: true,
      ativo: true,
      verificado: true,
    },
    create: {
      nome: 'Aldeia de Teste',
      slug: 'teste-aldeia',
      tipoOrganizacao: 'aldeia',
      descricao: 'Aldeia para testes',
      morada: 'Rua de Teste, 1',
      codigoPostal: '1000-000',
      localidade: 'Teste',
      telefone: '+351 912 345 678',
      email: 'geral@teste-aldeia.pt',
      responsavel: 'Admin Teste',
      planoId: plano.id,
      permitirMBWay: false,
      permitirStripe: false,
      metodosPagamentoDefault: '["saldo","dinheiro"]',
      autorizacaoCM: true,
      documentosVerificados: true,
      ativo: true,
      verificado: true,
    }
  });
  console.log('✅ Aldeia criada');

  // Criar evento de teste
  const evento = await tx.evento.upsert({
    where: { slug: 'evento-teste' },
    update: {
      nome: 'Evento de Teste',
      slug: 'evento-teste',
      descricao: 'Evento para testes de rifa',
      dataInicio: new Date('2026-06-01'),
      dataFim: new Date('2026-06-30'),
      objectivoAngariacao: 1000,
      estado: 'ativo',
      publico: true,
      aldeiaId: aldeia.id,
      totalAngariado: 0,
      totalParticipacoes: 0,
    },
    create: {
      nome: 'Evento de Teste',
      slug: 'evento-teste',
      descricao: 'Evento para testes de rifa',
      dataInicio: new Date('2026-06-01'),
      dataFim: new Date('2026-06-30'),
      objectivoAngariacao: 1000,
      estado: 'ativo',
      publico: true,
      aldeiaId: aldeia.id,
      totalAngariado: 0,
      totalParticipacoes: 0,
    }
  });
  console.log('✅ Evento criado');

  // Criar jogo de rifa de teste
  const jogo = await tx.jogo.upsert({
    where: { id: 'rifa-teste-001' },
    update: {
      nome: 'Rifa de Teste',
      tipo: 'rifa',
      descricao: 'Rifa para teste de funcionalidade',
      precoCents: 500,
      stockInicial: 100,
      stockAtual: 100, // Todos disponíveis inicialmente
      limitePorUsuario: 10,
      estado: 'aberto',
      dataAbertura: new Date(),
      lucroMinimoPercent: 70,
      percentagemTotalPremios: 30,
      eventoId: evento.id,
      aldeiaId: aldeia.id,
      totalParticipacoes: 0,
      totalAngariado: 0,
      configuracao: JSON.stringify({
        numeroInicial: 1,
        numeroFinal: 100,
        numeroBlocos: 1,
        permitirStripe: false,
        valorPremios: null
      })
    },
    create: {
      id: 'rifa-teste-001',
      nome: 'Rifa de Teste',
      tipo: 'rifa',
      descricao: 'Rifa para teste de funcionalidade',
      precoCents: 500,
      stockInicial: 100,
      stockAtual: 100,
      limitePorUsuario: 10,
      estado: 'aberto',
      dataAbertura: new Date(),
      lucroMinimoPercent: 70,
      percentagemTotalPremios: 30,
      eventoId: evento.id,
      aldeiaId: aldeia.id,
      totalParticipacoes: 0,
      totalAngariado: 0,
      configuracao: JSON.stringify({
        numeroInicial: 1,
        numeroFinal: 100,
        numeroBlocos: 1,
        permitirStripe: false,
        valorPremios: null
      })
    }
  });
  console.log('✅ Jogo de rifa criado');

  // Criar prémios para a rifa
  await tx.premio.upsert({
    where: { id: 'premio-1' },
    update: {
      nome: 'Grande Prémio',
      valorDinheiroAlternativeCents: 15000,
      percentagem: 30,
      ordem: 1,
      aldeiaId: aldeia.id,
      jogoId: jogo.id
    },
    create: {
      id: 'premio-1',
      nome: 'Grande Prémio',
      valorDinheiroAlternativeCents: 15000,
      percentagem: 30,
      ordem: 1,
      aldeiaId: aldeia.id,
      jogoId: jogo.id
    }
  });

  console.log('✅ Prémios criados');

  console.log('\n🎉 SEED MÍNIMO CONCLUÍDO!');
  console.log('🔑 Credenciais de teste:');
  console.log('   Email: admin@teste.pt');
  console.log('   Password: definida pela configuração segura do seed.');
  console.log(`\n🎮 Jogo de rifa ID: ${jogo.id}`);
  console.log('   Acesse: http://localhost:3000/jogos/rifa?id=' + jogo.id);
  await createInitialLedgerEntries(tx, usersWithBalance);

  }, { timeout: 30_000, maxWait: 5_000 });
}

main()
  .catch((e) => {
    console.error('❌ Erro no seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });