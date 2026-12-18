import { test, expect, request as req, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { loginAs } from './helpers/auth';
import { cleanupTenantFixtures } from './helpers/cleanup-tenant';
const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `f6-euro-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
const password = 'F6-Euromilhoes-E2E-only-!2026';
let aldeiaA:any, aldeiaB:any, adminA:any, adminB:any, jogadorA1:any, jogadorB1:any, eventoA:any, eventoB:any;
let jogoA:string, jogoB:string, grelhaA:string, participacaoA:string, numeroOficial:number, dataOficial:string;
let adminAContext:APIRequestContext, adminBContext:APIRequestContext, jogadorA1Context:APIRequestContext, jogadorB1Context:APIRequestContext;
const j=(x:unknown)=>JSON.stringify(x);
async function official():Promise<{numero:number,data:string}> {
 for (const url of ['https://euromillions-api.vercel.app/api/euromillions/latest','https://api.fugete.com/euromillions/latest']) {
  try { const r=await fetch(url,{signal:AbortSignal.timeout(8000)}); if(!r.ok) continue; const b:any=await r.json();
   const ns=b.numeros??b.numbers??b.numerosSorteados??b.results?.numbers??b.draw?.numbers??[];
   const date=b.dataSorteio??b.drawDate??b.date??b.data??'';
   if(Array.isArray(ns)&&Number.isInteger(Number(ns[0]))&&Number(ns[0])>=1&&Number(ns[0])<=50&&typeof date==='string'&&date.trim()) return {numero:Number(ns[0]),data:date};
  } catch {}
 }
 throw new Error('Sem resultado oficial datado disponível para a vistoria Euromilhões.');
}
async function createGame(ctx:APIRequestContext,nome:string,eventoId:string) {
 const r=await ctx.post('/api/jogos',{data:{nome,tipo:'euromilhoes',descricao:'Vistoria F6 isolamento Euromilhões',configuracao:{maxNumeros:50,cashbackPercent:0},preco:2,stockInicial:50,limitePorUsuario:0,eventoId,estado:'aberto'}});
 const b=await r.json(); expect(r.status(),j(b)).toBe(201); return b.data.id as string;
}
async function buy(ctx:APIRequestContext,game:string,n:number,grid:string,key:string) {
 return ctx.post('/api/participacoes',{headers:{'Idempotency-Key':key},data:{jogoId:game,dadosParticipacao:{numeros:[n]},quantidade:1,metodoPagamento:'saldo',grelhaId:grid}});
}
test.describe('F6 — Vistoria vertical Euromilhões: isolamento multi-tenant V-E.1 a V-E.9',()=>{
 test.describe.configure({mode:'serial'});
 test.beforeAll(async()=>{
  try { const draw=await official(); numeroOficial=draw.numero; dataOficial=draw.data; }
  catch { numeroOficial=0; dataOficial=''; }
  aldeiaA=await prisma.aldeia.create({data:{nome:`Euro A ${suffix}`,slug:`euro-a-${suffix}`},select:{id:true}});
  aldeiaB=await prisma.aldeia.create({data:{nome:`Euro B ${suffix}`,slug:`euro-b-${suffix}`},select:{id:true}});
  const ps=await Promise.all([
   prisma.permission.upsert({where:{key:PermissionKey.CREATE_JOGO},create:{key:PermissionKey.CREATE_JOGO,description:'Criar jogos F6'},update:{}}),
   prisma.permission.upsert({where:{key:PermissionKey.MANAGE_ALDEIA},create:{key:PermissionKey.MANAGE_ALDEIA,description:'Gerir aldeia F6'},update:{}}),
   prisma.permission.upsert({where:{key:PermissionKey.MANAGE_USERS},create:{key:PermissionKey.MANAGE_USERS,description:'Gerir utilizadores F6'},update:{}})]);
  const role=await prisma.role.upsert({where:{name:RoleName.ALDEIA_ADMIN},create:{name:RoleName.ALDEIA_ADMIN,description:'Admin F6'},update:{}});
  for(const p of ps) await prisma.rolePermission.upsert({where:{roleId_permissionId:{roleId:role.id,permissionId:p.id}},create:{roleId:role.id,permissionId:p.id},update:{}});
  const hash=await bcrypt.hash(password,10);
  [adminA,adminB,jogadorA1,jogadorB1]=await Promise.all([
   prisma.user.create({data:{email:`ea-admin-${suffix}@audit.test`,password:hash,nome:'Admin A',role:'aldeia_admin',aldeiaId:aldeiaA.id,emailVerificado:true,saldoCents:0},select:{id:true,email:true}}),
   prisma.user.create({data:{email:`eb-admin-${suffix}@audit.test`,password:hash,nome:'Admin B',role:'aldeia_admin',aldeiaId:aldeiaB.id,emailVerificado:true,saldoCents:0},select:{id:true,email:true}}),
   prisma.user.create({data:{email:`ea-player-${suffix}@audit.test`,password:hash,nome:'Jogador A1',role:'user',aldeiaId:aldeiaA.id,emailVerificado:true,saldoCents:5000},select:{id:true,email:true}}),
   prisma.user.create({data:{email:`eb-player-${suffix}@audit.test`,password:hash,nome:'Jogador B1',role:'user',aldeiaId:aldeiaB.id,emailVerificado:true,saldoCents:5000},select:{id:true,email:true}})]);
  await prisma.userGlobalRole.createMany({data:[adminA,adminB].map(u=>({userId:u.id,roleId:role.id}))});
  await prisma.twoFactorAuth.createMany({data:[adminA,adminB].map(u=>({userId:u.id,secret:process.env.E2E_MFA_SECRET??'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',enabled:true,lastUsedToken:null}))});
  [eventoA,eventoB]=await Promise.all([
   prisma.evento.create({data:{nome:`Evento Euro A ${suffix}`,slug:`evento-ea-${suffix}`,descricao:'A',dataInicio:new Date(Date.now()-60000),dataFim:new Date(Date.now()+7*86400000),estado:'ativo',publico:true,aldeiaId:aldeiaA.id},select:{id:true}}),
   prisma.evento.create({data:{nome:`Evento Euro B ${suffix}`,slug:`evento-eb-${suffix}`,descricao:'B',dataInicio:new Date(Date.now()-60000),dataFim:new Date(Date.now()+7*86400000),estado:'ativo',publico:true,aldeiaId:aldeiaB.id},select:{id:true}})]);
  [adminAContext,adminBContext,jogadorA1Context,jogadorB1Context]=await Promise.all(Array.from({length:4},()=>req.newContext({baseURL,extraHTTPHeaders:{origin:baseURL}})));
  await Promise.all([loginAs(adminAContext,adminA.email,password),loginAs(adminBContext,adminB.email,password),loginAs(jogadorA1Context,jogadorA1.email,password),loginAs(jogadorB1Context,jogadorB1.email,password)]);
 });
test('V-E.1 — Admin A cria jogo; Admin B não cria em A',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  jogoA=await createGame(adminAContext,`Euromilhões A ${suffix}`,eventoA.id);
  const r=await adminBContext.post('/api/jogos',{data:{nome:'Cross tenant',tipo:'euromilhoes',configuracao:{maxNumeros:50},preco:2,stockInicial:50,eventoId:eventoA.id}});
  expect(r.status(),await r.text()).toBe(403); jogoB=await createGame(adminBContext,`Euromilhões B ${suffix}`,eventoB.id);
 });
test('V-E.2 — Jogador A lista jogos sem ver B',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  const r=await jogadorA1Context.get('/api/jogos'); const b=await r.json();
  expect(r.status(),j(b)).toBe(200); expect(j(b)).toContain(jogoA); expect(j(b)).not.toContain(jogoB);
 });
test('V-E.3 — Criar grelha, comprar número e debitar carteira',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  const r=await adminAContext.post('/api/euromilhoes/grelhas',{data:{jogoId:jogoA,premioDescricao:'Prémio Vistoria',premioValor:100}});
  const b=await r.json(); expect(r.status(),j(b)).toBe(201); grelhaA=b.data.id;
  const buyResponse=await buy(jogadorA1Context,jogoA,numeroOficial,grelhaA,`ve3-${suffix}`);
  expect(buyResponse.status(),await buyResponse.text()).toBe(201);

  const p=await prisma.participacao.findFirstOrThrow({where:{jogoId:jogoA,userId:jogadorA1.id,grelhaId:grelhaA},orderBy:{createdAt:'desc'}});
  participacaoA=p.id;
  expect((await prisma.user.findUniqueOrThrow({where:{id:jogadorA1.id}})).saldoCents).toBe(4800);
  expect(JSON.parse((await prisma.grelhaEuromilhoes.findUniqueOrThrow({where:{id:grelhaA}})).numerosOcupados)).toContain(numeroOficial);
 });

 test('V-E.3a — Jogador consulta grelhas pelo endpoint público sanitizado',async()=>{
  // Independente do sorteio externo #63: cria jogo e grelha de teste directamente na BD.
  const jogoPublico=await prisma.jogo.create({data:{
   nome:`Euromilhões público E2E ${suffix}`, tipo:'euromilhoes',
   configuracao:JSON.stringify({maxNumeros:50,cashbackPercent:0}),
   precoCents:200, stockInicial:50, stockAtual:50, limitePorUsuario:0,
   estado:'aberto', dataAbertura:new Date(), eventoId:eventoA.id,
  },select:{id:true}});
  const grelhaPublica=await prisma.grelhaEuromilhoes.create({data:{
   jogoId:jogoPublico.id, numero:1, estado:'aberta', numerosOcupados:'[]',
   premioDescricao:'Prémio público E2E', premioValorCents:10000,
  },select:{id:true}});
  const publicResponse=await jogadorA1Context.get(`/api/euromilhoes/grelhas/publico?jogoId=${jogoPublico.id}`);
  const publicBody=await publicResponse.json();
  expect(publicResponse.status(),j(publicBody)).toBe(200);
  expect(publicBody.success).toBe(true);
  expect(publicBody.data.some((g:any)=>g.id===grelhaPublica.id)).toBe(true);
  for(const g of publicBody.data) {
   expect(g).not.toHaveProperty('vencedorId');
   expect(g).not.toHaveProperty('numeroSorteado');
   expect(['aberta','preenchida']).toContain(g.estado);
  }
  const privateResponse=await jogadorA1Context.get(`/api/euromilhoes/grelhas?jogoId=${jogoPublico.id}`);
  expect(privateResponse.status()).toBe(403);
 });
test('V-E.4 — Jogador A não compra no jogo B',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  const before=(await prisma.user.findUniqueOrThrow({where:{id:jogadorA1.id}})).saldoCents;
  const r=await buy(jogadorA1Context,jogoB,numeroOficial,grelhaA,`ve4-${suffix}`);
  expect(r.status(),await r.text()).toBe(403); expect((await prisma.user.findUniqueOrThrow({where:{id:jogadorA1.id}})).saldoCents).toBe(before);
 });
test('V-E.5 — Número vendido não pode ser comprado novamente',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  const r=await buy(jogadorA1Context,jogoA,numeroOficial,grelhaA,`ve5-${suffix}`);
  expect(r.status(),await r.text()).toBe(409);
  expect(await prisma.participacao.count({where:{grelhaId:grelhaA,estadoPagamento:'concluido'}})).toBe(1);
 });
test('V-E.6 — Admin B não fecha grelha de A',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  const r=await adminBContext.put(`/api/euromilhoes/grelhas/${grelhaA}/fechar`);
  expect(r.status(),await r.text()).toBe(403);
  expect((await prisma.grelhaEuromilhoes.findUniqueOrThrow({where:{id:grelhaA}})).estado).toBe('aberta');
 });
test('V-E.7 — Admin A fecha grelha',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  const r=await adminAContext.put(`/api/euromilhoes/grelhas/${grelhaA}/fechar`); const b=await r.json();
  expect(r.status(),j(b)).toBe(200); expect((await prisma.grelhaEuromilhoes.findUniqueOrThrow({where:{id:grelhaA}})).estado).toBe('preenchida');
 });
test('V-E.8 — Sorteio oficial credita automaticamente, sem convert-prize',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  const date=/^\d{4}-\d{2}-\d{2}/.test(dataOficial)?new Date(dataOficial):(()=>{const m=/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(dataOficial);if(!m)throw new Error(`Data oficial inválida: ${dataOficial}`);return new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));})();
  const scheduled=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));
  await prisma.grelhaEuromilhoes.update({where:{id:grelhaA},data:{sorteioData:scheduled,bloqueioData:new Date(scheduled.getTime()-3600000)}});
  const r=await adminAContext.put(`/api/euromilhoes/grelhas/${grelhaA}/sortear`); const b=await r.json();
  expect(r.status(),j(b)).toBe(200); expect(b.sorteio.numeroSorteado).toBe(numeroOficial); expect(b.sorteio.fonte).toBe('api');
  const [u,tx,p]=await Promise.all([
   prisma.user.findUniqueOrThrow({where:{id:jogadorA1.id}}),
   prisma.transacao.findMany({where:{userId:jogadorA1.id,tipo:'premio_dinheiro',referencia:`SORTEIO-${grelhaA}`}}),
   prisma.participacao.findUniqueOrThrow({where:{id:participacaoA}})]);
  expect(u.saldoCents).toBe(14800); expect(tx).toHaveLength(1); expect(tx[0].valorCents).toBe(10000); expect(p.ganhador).toBe(true);
 });
test('V-E.9 — Admin B não repete sorteio nem duplica crédito',async()=>{
  test.skip(!numeroOficial || !dataOficial, 'BLOCKED-EXTERNAL #63: API oficial indisponível');
  const before=(await prisma.user.findUniqueOrThrow({where:{id:jogadorA1.id}})).saldoCents;
  const r=await adminBContext.put(`/api/euromilhoes/grelhas/${grelhaA}/sortear`);
  expect(r.status(),await r.text()).toBe(403); expect((await prisma.user.findUniqueOrThrow({where:{id:jogadorA1.id}})).saldoCents).toBe(before);
  expect(await prisma.transacao.count({where:{userId:jogadorA1.id,referencia:`SORTEIO-${grelhaA}`,tipo:'premio_dinheiro'}})).toBe(1);
 });
 test.afterAll(async()=>{
  await Promise.all([adminAContext?.dispose(),adminBContext?.dispose(),jogadorA1Context?.dispose(),jogadorB1Context?.dispose()]);
  const ids=[adminA?.id,adminB?.id,jogadorA1?.id,jogadorB1?.id].filter(Boolean) as string[];
  const villages=[aldeiaA?.id,aldeiaB?.id].filter(Boolean) as string[];
  if(ids.length||villages.length) await cleanupTenantFixtures(prisma,ids,villages);
  await prisma.$disconnect();
 });
});
