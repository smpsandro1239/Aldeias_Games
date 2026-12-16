// @vitest-environment node
import { describe, beforeAll, afterAll, it, expect, vi } from "vitest";
import {
  setupTestDatabase,
  teardownTestDatabase,
  getPrisma,
} from "../../helpers/test-db";
import {
  buildPreSaleCommit,
  isValidPreSaleCommit,
  persistPreSaleCommit,
} from "@/lib/sorteio-commit";

const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => mocks.user,
}));
vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: async () => null,
}));

describe("Real DB: pré-compromisso obrigatório nos produtores recorrentes", () => {
  let prisma: any;
  let createRecurring: any;
  let processRecurringGames: any;
  let processRecurringEvents: any;
  let admin: any;
  let aldeia: any;
  let evento: any;
  const previousCronSecret = process.env.CRON_SECRET;

  const request = (body?: unknown, headers: Record<string, string> = {}) => ({
    json: async () => body,
    headers: new Headers(headers),
  }) as any;

  const createGame = async (data: Record<string, unknown>) => prisma.jogo.create({
    data: {
      nome: "Jogo template",
      tipo: "rifa",
      configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 100 }),
      precoCents: 200,
      stockInicial: 100,
      stockAtual: 100,
      estado: "aberto",
      eventoId: evento.id,
      aldeiaId: aldeia.id,
      modoSorteio: "app",
      ...data,
    },
  });

  const assertValidCommit = async (jogoId: string) => {
    const [jogo, sorteio] = await Promise.all([
      prisma.jogo.findUnique({ where: { id: jogoId } }),
      prisma.sorteio.findUnique({ where: { jogoId } }),
    ]);
    expect(isValidPreSaleCommit(jogo, sorteio)).toBe(true);
    expect(jogo.hashSorteio).toBeTruthy();
    expect(jogo.seedSorteio).toBeTruthy();
    expect(sorteio.fase).toBe("pendente");
    return { jogo, sorteio };
  };

  beforeAll(async () => {
    setupTestDatabase();
    prisma = await getPrisma();
    process.env.CRON_SECRET = "p0-10-cron-secret";

    const jogosRecorrentes = await import("@/app/api/jogos/recorrentes/route");
    const eventosRecorrentes = await import("@/app/api/eventos/process-recurring/route");
    createRecurring = jogosRecorrentes.POST;
    processRecurringGames = jogosRecorrentes.PUT;
    processRecurringEvents = eventosRecorrentes.POST;

    aldeia = await prisma.aldeia.create({
      data: {
        nome: "Aldeia P0-10",
        slug: "aldeia-p0-10",
        tipoOrganizacao: "aldeia",
        telefone: "912345678",
        email: "p010@aldeia.pt",
        morada: "Rua P0-10, 1",
      },
    });

    admin = await prisma.user.create({
      data: {
        nome: "Admin P0-10",
        email: "admin-p0-10@teste.pt",
        password: "$2b$10$fakehash",
        role: "aldeia_admin",
        aldeiaId: aldeia.id,
      },
    });
    mocks.user = admin;

    evento = await prisma.evento.create({
      data: {
        nome: "Evento P0-10",
        slug: "evento-p0-10",
        aldeiaId: aldeia.id,
        dataInicio: new Date(Date.now() - 86400000),
        dataFim: new Date(Date.now() + 30 * 86400000),
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect?.();
    teardownTestDatabase();
    if (previousCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousCronSecret;
  });

  it("POST /api/jogos/recorrentes cria o jogo e o compromisso na mesma transação", async () => {
    const response = await createRecurring(
      request({
        eventoId: evento.id,
        tipoJogo: "rifa",
        frequencia: "semanal",
        diaSemana: new Date().getDay(),
        hora: 9,
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.jogo.hashSorteio).toBeTruthy();
    expect(body.jogo.seedSorteio).toBeUndefined();
    await assertValidCommit(body.jogo.id);
  });

  it("PUT /api/jogos/recorrentes gera novo compromisso por ocorrência e é idempotente", async () => {
    const parent = await createGame({
      nome: "Jogo recorrente pai",
      recorrente: true,
      frequenciaRecorrencia: "semanal",
      proximaDataCriacao: new Date(Date.now() - 60000),
      configuracao: JSON.stringify({ frequencia: "semanal", numeroInicial: 1, numeroFinal: 100 }),
    });
    const parentCommit = buildPreSaleCommit(parent.id);
    await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
      jogoId: parent.id,
      userId: admin.id,
      aldeiaId: aldeia.id,
      jogoNome: parent.nome,
      commit: parentCommit,
    }));

    const first = await processRecurringGames(
      request(undefined, { authorization: "Bearer p0-10-cron-secret" }),
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.created).toBe(1);
    expect(firstBody.jogos).toHaveLength(1);
    const childId = firstBody.jogos[0];
    const { jogo: child, sorteio: childCommit } = await assertValidCommit(childId);
    expect(child.jogoPaiId).toBe(parent.id);
    expect(child.seedSorteio).not.toBe(parent.seedSorteio);
    expect(childCommit.hash).not.toBe(parentCommit.hashSorteio);

    const second = await processRecurringGames(
      request(undefined, { authorization: "Bearer p0-10-cron-secret" }),
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody.created).toBe(0);
    expect(await prisma.jogo.count({ where: { jogoPaiId: parent.id } })).toBe(1);
  });

  it("POST /api/eventos/process-recurring cria evento, jogos e compromissos atomicamente", async () => {
    const template = await prisma.evento.create({
      data: {
        nome: "Template P0-10",
        slug: "template-p0-10",
        aldeiaId: aldeia.id,
        dataInicio: new Date(Date.now() - 2 * 3600000),
        dataFim: new Date(Date.now() + 14 * 86400000),
        isTemplate: true,
        frequenciaRecorrencia: "semanal",
        diaSemanaRecorrencia: new Date().getDay(),
        proximaData: new Date(Date.now() - 60000),
        maxOcorrencias: 3,
        ocorrenciasCriadas: 0,
      },
    });
    const templateGame = await prisma.jogo.create({
      data: {
        nome: "Rifa do template",
        tipo: "rifa",
        configuracao: JSON.stringify({ numeroInicial: 1, numeroFinal: 50 }),
        precoCents: 200,
        stockInicial: 50,
        stockAtual: 50,
        estado: "aberto",
        eventoId: template.id,
        aldeiaId: aldeia.id,
        modoSorteio: "app",
      },
    });
    const templateCommit = buildPreSaleCommit(templateGame.id);
    await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
      jogoId: templateGame.id,
      userId: admin.id,
      aldeiaId: aldeia.id,
      jogoNome: templateGame.nome,
      commit: templateCommit,
    }));

    const first = await processRecurringEvents(
      request(undefined, { "x-cron-secret": "p0-10-cron-secret" }),
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.createdEvents).toHaveLength(1);
    const createdEventId = firstBody.createdEvents[0].id;
    const createdGame = await prisma.jogo.findFirstOrThrow({
      where: { eventoId: createdEventId },
    });
    const { jogo, sorteio } = await assertValidCommit(createdGame.id);
    expect(jogo.seedSorteio).not.toBe(templateGame.seedSorteio);
    expect(sorteio.hash).not.toBe(templateCommit.hashSorteio);

    const second = await processRecurringEvents(
      request(undefined, { "x-cron-secret": "p0-10-cron-secret" }),
    );
    expect(second.status).toBe(200);
    expect((await second.json()).createdEvents).toHaveLength(0);
    expect(await prisma.evento.count({ where: { isTemplate: false, slug: { startsWith: "template-p0-10-" } } })).toBe(1);
  });
});
