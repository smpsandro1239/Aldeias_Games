// @vitest-environment node
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from "vitest";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";
import { buildPreSaleCommit, persistPreSaleCommit, isValidPreSaleCommit } from "@/lib/sorteio-commit";

// Utilizador controlado pelo teste — substitui getFullUserFromRequest
const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
}));

describe("Real DB: Jogos — diagnóstico e remediação do compromisso pré-venda", () => {
  let prisma: any;
  let compromissoGET: any;
  let compromissoPOST: any;
  let adminA: any;
  let adminB: any;
  let comprador: any;
  let aldeiaA: any;
  let evento: any;

  const req = () =>
    ({ headers: new Headers(), json: async () => ({}), url: "http://test" }) as any;
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

  async function criarRifa(nome: string, overrides: Record<string, unknown> = {}) {
    return prisma.jogo.create({
      data: {
        nome,
        tipo: "rifa",
        precoCents: 200,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 10 }),
        ...overrides,
      },
    });
  }

  async function criarParticipacaoPaga(jogoId: string) {
    return prisma.participacao.create({
      data: {
        jogoId,
        userId: comprador.id,
        dadosParticipacao: JSON.stringify({ numero: 1 }),
        valorPagoCents: 200,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
      },
    });
  }

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();

    const rota = await import("@/app/api/jogos/[id]/compromisso/route");
    compromissoGET = rota.GET;
    compromissoPOST = rota.POST;

    const permManage = await prisma.permission.create({
      data: { key: "MANAGE_ALDEIA", description: "Gerir aldeia" },
    });
    const roleAdmin = await prisma.role.create({
      data: { name: "ALDEIA_ADMIN", description: "Admin compromisso" },
    });
    await prisma.rolePermission.create({
      data: { roleId: roleAdmin.id, permissionId: permManage.id },
    });

    aldeiaA = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Compromisso A",
        slug: "aldeia-compromisso-a",
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: "compromisso-a@teste.pt",
        morada: "Rua A, 1",
      },
    });
    const aldeiaB = await prisma.aldeia.create({
      data: {
        nome: "Aldeia Compromisso B",
        slug: "aldeia-compromisso-b",
        tipoOrganizacao: "aldeia",
        telefone: "912345679",
        email: "compromisso-b@teste.pt",
        morada: "Rua B, 1",
      },
    });

    adminA = await prisma.user.create({
      data: {
        nome: "Admin Compromisso A",
        email: "admincompromisso-a@teste.pt",
        password: "$2b$10$fakehash",
        role: "aldeia_admin",
        aldeia: { connect: { id: aldeiaA.id } },
      },
    });
    await prisma.userGlobalRole.create({
      data: { userId: adminA.id, roleId: roleAdmin.id },
    });

    adminB = await prisma.user.create({
      data: {
        nome: "Admin Compromisso B",
        email: "admincompromisso-b@teste.pt",
        password: "$2b$10$fakehash",
        role: "aldeia_admin",
        aldeia: { connect: { id: aldeiaB.id } },
      },
    });
    await prisma.userGlobalRole.create({
      data: { userId: adminB.id, roleId: roleAdmin.id },
    });

    comprador = await prisma.user.create({
      data: {
        nome: "Comprador Compromisso",
        email: "compradorcompromisso@teste.pt",
        password: "$2b$10$fakehash",
        role: "user",
        saldoCents: 100000,
      },
    });

    evento = await prisma.evento.create({
      data: {
        nome: "Evento Compromisso",
        slug: "evento-compromisso",
        aldeiaId: aldeiaA.id,
        dataInicio: new Date(),
        dataFim: new Date(Date.now() + 86400000),
      },
    });

    mocks.user = adminA;
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    mocks.user = adminA;
    await prisma.rateLimit.deleteMany({});
  });

  it("GET sem autenticação devolve 401", async () => {
    mocks.user = null;
    const jogo = await criarRifa("Rifa GET anónimo");
    const response = await compromissoGET(req(), ctx(jogo.id));
    expect(response.status).toBe(401);
  });

  it("GET utilizador sem MANAGE_ALDEIA devolve 403", async () => {
    mocks.user = comprador;
    const jogo = await criarRifa("Rifa GET sem permissão");
    const response = await compromissoGET(req(), ctx(jogo.id));
    expect(response.status).toBe(403);
  });

  it("GET jogo legacy sem vendas indica que pode criar compromisso", async () => {
    const jogo = await criarRifa("Rifa Legacy Sem Vendas");
    const response = await compromissoGET(req(), ctx(jogo.id));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.jogoId).toBe(jogo.id);
    expect(body.requerCompromisso).toBe(true);
    expect(body.temCompromisso).toBe(false);
    expect(body.compromissoValido).toBe(false);
    expect(body.totalParticipacoes).toBe(0);
    expect(body.podeCriarCompromisso).toBe(true);
    expect(body.motivoBloqueio).toBeNull();
  });

  it("GET jogo com participações pagas sem compromisso não pode remediar", async () => {
    const jogo = await criarRifa("Rifa Legacy Com Vendas");
    await criarParticipacaoPaga(jogo.id);
    const response = await compromissoGET(req(), ctx(jogo.id));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.podeCriarCompromisso).toBe(false);
    expect(body.participacoesPagas).toBe(1);
    expect(body.motivoBloqueio).toContain("sem compromisso pré-venda");
  });

  it("GET jogo com compromisso válido reporta válido", async () => {
    const jogo = await criarRifa("Rifa Com Compromisso");
    await prisma.$transaction((tx: any) =>
      persistPreSaleCommit(tx, {
        jogoId: jogo.id,
        userId: adminA.id,
        aldeiaId: aldeiaA.id,
        jogoNome: jogo.nome,
        commit: buildPreSaleCommit(jogo.id),
      }),
    );

    const response = await compromissoGET(req(), ctx(jogo.id));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.temCompromisso).toBe(true);
    expect(body.compromissoValido).toBe(true);
    expect(body.hashSorteio).toMatch(/^[0-9a-f]{64}$/);
  });

  it("GET cross-aldeia (admin de outra aldeia) devolve 403", async () => {
    mocks.user = adminB;
    const jogo = await criarRifa("Rifa Cross Aldeia GET");
    const response = await compromissoGET(req(), ctx(jogo.id));
    expect(response.status).toBe(403);
  });

  it("POST publica compromisso pré-venda em jogo sem vendas e desbloqueia vendas", async () => {
    const jogo = await criarRifa("Rifa Remediável");

    const response = await compromissoPOST(req(), ctx(jogo.id));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.hashSorteio).toMatch(/^[0-9a-f]{64}$/);

    const [jogoDepois, sorteioDepois] = await Promise.all([
      prisma.jogo.findUnique({ where: { id: jogo.id }, include: { sorteio: true } }),
      prisma.sorteio.findUnique({ where: { jogoId: jogo.id } }),
    ]);
    expect(jogoDepois.hashSorteio).toBe(body.hashSorteio);
    expect(jogoDepois.seedSorteio).toBeTruthy();
    expect(jogoDepois.estado).toBe("aberto");
    expect(sorteioDepois).toBeTruthy();
    expect(isValidPreSaleCommit(jogoDepois, sorteioDepois)).toBe(true);
  });

  it("POST repetido após publicar devolve 409 sem duplicar", async () => {
    const jogo = await criarRifa("Rifa Remediável Repetida");

    const primeiro = await compromissoPOST(req(), ctx(jogo.id));
    expect(primeiro.status).toBe(200);

    const segundo = await compromissoPOST(req(), ctx(jogo.id));
    expect(segundo.status).toBe(409);
    const body = await segundo.json();
    expect(body.code).toBe("PRE_COMMIT_NOT_CREATABLE");

    const totalSorteios = await prisma.sorteio.count({ where: { jogoId: jogo.id } });
    expect(totalSorteios).toBe(1);
  });

  it("POST recusa jogo que já tem participações pagas (provably-fair)", async () => {
    const jogo = await criarRifa("Rifa Com Vendas POST");
    await criarParticipacaoPaga(jogo.id);

    const response = await compromissoPOST(req(), ctx(jogo.id));
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe("PRE_COMMIT_NOT_CREATABLE");

    const jogoDepois = await prisma.jogo.findUnique({ where: { id: jogo.id } });
    expect(jogoDepois.hashSorteio).toBeNull();
    expect(jogoDepois.seedSorteio).toBeNull();
    const totalSorteios = await prisma.sorteio.count({ where: { jogoId: jogo.id } });
    expect(totalSorteios).toBe(0);
  });

  it("POST cross-aldeia devolve 403 e não cria compromisso", async () => {
    mocks.user = adminB;
    const jogo = await criarRifa("Rifa Cross Aldeia POST");

    const response = await compromissoPOST(req(), ctx(jogo.id));
    expect(response.status).toBe(403);

    const jogoDepois = await prisma.jogo.findUnique({ where: { id: jogo.id } });
    expect(jogoDepois.hashSorteio).toBeNull();
  });

  it("GET jogo inexistente devolve 404", async () => {
    const response = await compromissoGET(req(), ctx("jogo-inexistente-id"));
    expect(response.status).toBe(404);
  });
});
