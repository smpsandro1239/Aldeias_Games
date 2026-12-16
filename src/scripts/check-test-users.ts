/**
 * Script de verificação e criação de usuários de teste
 * Executar com: npx tsx src/scripts/check-test-users.ts
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { fromCents } from '@/lib/money';
import { getSeedUserPassword, SEED_BCRYPT_COST } from '../lib/seed-credentials';

const prisma = new PrismaClient();

async function ensureTestUsers() {
  console.log('🔍 Verificando usuários de teste...');
  
  const passwordHash = await bcrypt.hash(getSeedUserPassword(), SEED_BCRYPT_COST);
  
  const testUsers = [
    {
      email: 'admin@aldeias.pt',
      nome: 'Administrador Global',
      telefone: '+351900000001',
      role: 'super_admin' as const,
      emailVerificado: true,
      saldoCents: 100000,
    },
    {
      email: 'admin.valeazinha@aldeias.pt',
      nome: 'Administrador Vale de Azinha',
      telefone: '+351275000001',
      role: 'aldeia_admin' as const,
      emailVerificado: true,
      saldoCents: 10000,
    },
    {
      email: 'vendedor1@valeazinha.pt',
      nome: 'Vendedor Teste',
      telefone: '+351910000011',
      role: 'vendedor' as const,
      emailVerificado: true,
      saldoCents: 5000,
    },
    {
      email: 'jogador1@valeazinha.pt',
      nome: 'Jogador Teste',
      telefone: '+351930000001',
      role: 'user' as const,
      emailVerificado: true,
      saldoCents: 2000,
    },
  ];
  
  for (const userData of testUsers) {
    const existing = await prisma.user.findUnique({
      where: { email: userData.email },
    });
    
    if (existing) {
      console.log(`✅ Usuário já existe: ${userData.email} (${userData.role})`);
      // Atualiza se necessário
      await prisma.user.update({
        where: { email: userData.email },
        data: {
          password: passwordHash,
          nome: userData.nome,
          telefone: userData.telefone,
          role: userData.role,
          emailVerificado: true,
          saldoCents: userData.saldoCents,
        },
      });
    } else {
      console.log(`🆕 Criando usuário: ${userData.email} (${userData.role})`);
      await prisma.user.create({
        data: {
          email: userData.email,
          password: passwordHash,
          nome: userData.nome,
          telefone: userData.telefone,
          role: userData.role,
          emailVerificado: userData.emailVerificado,
          saldoCents: userData.saldoCents,
        },
      });
    }
  }
  
  console.log('\n✅ Todos os usuários de teste estão configurados!');
  
  // Listar todos
  const users = await prisma.user.findMany({
    select: { email: true, role: true, nome: true, saldoCents: true },
  });
  
  console.log('\n📋 Usuários no banco:');
  users.forEach((u) => {
    console.log(`   - ${u.email} (${u.role}) - Saldo: ${fromCents(u.saldoCents)}€`);
  });
  
  await prisma.$disconnect();
}

ensureTestUsers().catch((error) => {
  console.error('❌ Erro:', error);
  process.exit(1);
});
