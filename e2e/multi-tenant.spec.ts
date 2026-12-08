import { test, expect, request as playwrightRequest, type APIRequestContext } from "@playwright/test";
import { PrismaClient, RoleName, PermissionKey } from "@prisma/client";
import { SignJWT } from "jose";

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const suffix = `mt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const fixtures: {
  aldeiaA?: string; aldeiaB?: string; userA?: string; userB?: string;
  jogoA?: string; jogoB?: string; grelhaA?: string; grelhaB?: string;
  roleId?: string; permissionId?: string;
} = {};
let adminA: APIRequestContext;
let adminB: APIRequestContext;

async function issueToken(userId: string, email: string): Promise<string> {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET não está configurado para os testes E2E.");
  return new SignJWT({ userId, email, role: "user" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(secret));
}

test.describe("Isolamento multi-tenant Euromilhões", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    const [aldeiaA, aldeiaB] = await Promise.all([
      prisma.aldeia.create({ data: { nome: `MT A ${suffix}`, slug: `mt-a-${suffix}` } }),
      prisma.aldeia.create({ data: { nome: `MT B ${suffix}`, slug: `mt-b-${suffix}` } }),
    ]);
    fixtures.aldeiaA = aldeiaA.id;
    fixtures.aldeiaB = aldeiaB.id;

    const permission = await prisma.permission.upsert({
      where: { key: PermissionKey.MANAGE_ALDEIA },
      create: { key: PermissionKey.MANAGE_ALDEIA, description: "Gerir aldeia" },
      update: {},
    });
    fixtures.permissionId = permission.id;

    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: "Administrador de aldeia E2E" },
      update: {},
    });
    fixtures.roleId = role.id;
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      create: { roleId: role.id, permissionId: permission.id },
      update: {},
    });

    const [userA, userB] = await Promise.all([
      prisma.user.create({ data: { email: `mt-a-${suffix}@example.test`, password: "e2e-not-used", nome: "Admin A", role: "user" } }),
      prisma.user.create({ data: { email: `mt-b-${suffix}@example.test`, password: "e2e-not-used", nome: "Admin B", role: "user" } }),
    ]);
    fixtures.userA = userA.id;
    fixtures.userB = userB.id;
    await prisma.userAldeiaRole.createMany({
      data: [
        { userId: userA.id, aldeiaId: aldeiaA.id, roleId: role.id },
        { userId: userB.id, aldeiaId: aldeiaB.id, roleId: role.id },
      ],
    });

    const createGame = async (aldeiaId: string, label: string) => {
      const evento = await prisma.evento.create({
        data: {
          nome: `Evento ${label} ${suffix}`,
          slug: `evento-${label.toLowerCase()}-${suffix}`,
          dataInicio: new Date(Date.now() - 60_000),
          dataFim: new Date(Date.now() + 86_400_000),
          estado: "ativo",
          aldeiaId,
        },
      });
      const jogo = await prisma.jogo.create({
        data: {
          nome: `Euromilhões ${label} ${suffix}`,
          tipo: "euromilhoes",
          configuracao: JSON.stringify({ premioValor: 100 }),
          precoCents: 200,
          stockInicial: 50,
          stockAtual: 50,
          estado: "aberto",
          eventoId: evento.id,
          aldeiaId,
        },
      });
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: jogo.id,
          numero: 1,
          estado: "aberta",
          numerosOcupados: "[]",
          sorteioData: new Date(Date.now() - 86_400_000),
        },
      });
      return { jogoId: jogo.id, grelhaId: grelha.id };
    };

    const [gameA, gameB] = await Promise.all([
      createGame(aldeiaA.id, "A"),
      createGame(aldeiaB.id, "B"),
    ]);
    fixtures.jogoA = gameA.jogoId;
    fixtures.jogoB = gameB.jogoId;
    fixtures.grelhaA = gameA.grelhaId;
    fixtures.grelhaB = gameB.grelhaId;

    const [tokenA, tokenB] = await Promise.all([
      issueToken(userA.id, userA.email),
      issueToken(userB.id, userB.email),
    ]);
    adminA = await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: { authorization: `Bearer ${tokenA}` },
    });
    adminB = await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: { authorization: `Bearer ${tokenB}` },
    });
  });

  test.afterAll(async () => {
    await adminA?.dispose();
    await adminB?.dispose();
    // O cenário positivo 1 cria uma segunda grelha no jogo A.
    // Limpar todas as grelhas por jogo evita deixar uma FK pendente no teardown.
    if (fixtures.jogoA || fixtures.jogoB) {
      await prisma.grelhaEuromilhoes.deleteMany({
        where: { jogoId: { in: [fixtures.jogoA, fixtures.jogoB].filter(Boolean) as string[] } },
      });
    }
    if (fixtures.jogoA || fixtures.jogoB) {
      await prisma.jogo.deleteMany({ where: { id: { in: [fixtures.jogoA, fixtures.jogoB].filter(Boolean) as string[] } } });
    }
    await prisma.evento.deleteMany({ where: { aldeiaId: { in: [fixtures.aldeiaA, fixtures.aldeiaB].filter(Boolean) as string[] } } });
    await prisma.userAldeiaRole.deleteMany({ where: { userId: { in: [fixtures.userA, fixtures.userB].filter(Boolean) as string[] } } });
    await prisma.user.deleteMany({ where: { id: { in: [fixtures.userA, fixtures.userB].filter(Boolean) as string[] } } });
    await prisma.aldeia.deleteMany({ where: { id: { in: [fixtures.aldeiaA, fixtures.aldeiaB].filter(Boolean) as string[] } } });
    await prisma.$disconnect();
  });

  test("1. Admin A cria grelha no jogo A → 201", async () => {
    const response = await adminA.post("/api/euromilhoes/grelhas", {
      data: { jogoId: fixtures.jogoA, premioDescricao: "Prémio A", premioValor: 100 },
    });
    expect(response.status()).toBe(201);
  });

  test("2. Admin A cria grelha no jogo B → 403", async () => {
    const response = await adminA.post("/api/euromilhoes/grelhas", {
      data: { jogoId: fixtures.jogoB, premioValor: 100 },
    });
    expect(response.status()).toBe(403);
  });

  test("3. Admin A fecha grelha A → 200", async () => {
    const response = await adminA.put(`/api/euromilhoes/grelhas/${fixtures.grelhaA}/fechar`);
    expect(response.status()).toBe(200);
  });

  test("4. Admin A fecha grelha B → 403", async () => {
    const response = await adminA.put(`/api/euromilhoes/grelhas/${fixtures.grelhaB}/fechar`);
    expect(response.status()).toBe(403);
  });

  test("5. Admin A sorteia grelha B → 403", async () => {
    const response = await adminA.put(`/api/euromilhoes/grelhas/${fixtures.grelhaB}/sortear`);
    expect(response.status()).toBe(403);
  });

  test("6. Admin B fecha grelha A → 403", async () => {
    const response = await adminB.put(`/api/euromilhoes/grelhas/${fixtures.grelhaA}/fechar`);
    expect(response.status()).toBe(403);
  });

  test("7. Admin B sorteia grelha A → 403", async () => {
    const response = await adminB.put(`/api/euromilhoes/grelhas/${fixtures.grelhaA}/sortear`);
    expect(response.status()).toBe(403);
  });
});
