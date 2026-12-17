// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  getPrisma,
  setupTestDatabase,
  teardownTestDatabase,
} from "../../helpers/test-db";

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; role: string; aldeiaId: string | null; emailVerificado?: boolean },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));

describe("GET /api/participacoes/[id] — capacidade de leitura tenant-aware", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let GET: typeof import("@/app/api/participacoes/[id]/route").GET;
  let GET_LIST: typeof import("@/app/api/participacoes/route").GET;
  let GET_NUMEROS: typeof import("@/app/api/numeros-jogados/route").GET;
  let aldeia: { id: string };
  let vendedorSemPermissao: { id: string; email: string };
  let vendedorComPermissao: { id: string; email: string };
  let cliente: { id: string };
  let participacaoId: string;
  let scratchParticipationId: string;
  let emailOnlyUser: { id: string; email: string };

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ GET } = await import("@/app/api/participacoes/[id]/route"));
    ({ GET: GET_LIST } = await import("@/app/api/participacoes/route"));
    ({ GET: GET_NUMEROS } = await import("@/app/api/numeros-jogados/route"));

    aldeia = await db.aldeia.create({
      data: { nome: "Aldeia read permission", slug: "aldeia-read-permission", tipoOrganizacao: "aldeia" },
    });
    vendedorSemPermissao = await db.user.create({
      data: {
        nome: "Vendedor sem permissão",
        email: "vendedor-sem-permissao@example.test",
        password: "test-only",
        role: "vendedor",
        aldeiaId: aldeia.id,
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    vendedorComPermissao = await db.user.create({
      data: {
        nome: "Vendedor com permissão",
        email: "vendedor-com-permissao@example.test",
        password: "test-only",
        role: "vendedor",
        aldeiaId: aldeia.id,
        saldo: 0,
      },
      select: { id: true, email: true },
    });
    cliente = await db.user.create({
      data: {
        nome: "Cliente read",
        email: "cliente-read@example.test",
        telefone: "912345678",
        password: "test-only",
        role: "user",
        saldo: 0,
      },
      select: { id: true },
    });
    const evento = await db.evento.create({
      data: {
        nome: "Evento read permission",
        slug: "evento-read-permission",
        dataInicio: new Date("2026-01-01T00:00:00.000Z"),
        dataFim: new Date("2027-01-01T00:00:00.000Z"),
        estado: "ativo",
        aldeiaId: aldeia.id,
      },
    });
    const jogo = await db.jogo.create({
      data: {
        nome: "Rifa read permission",
        tipo: "rifa",
        configuracao: JSON.stringify({}),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
    });
    participacaoId = (await db.participacao.create({
      data: {
        jogoId: jogo.id,
        userId: cliente.id,
        valorPagoCents: 100,
        metodoPagamento: "saldo",
        estadoPagamento: "concluido",
        dadosParticipacao: JSON.stringify({ numero: 1 }),
      },
      select: { id: true },
    })).id;

    const permission = await db.permission.upsert({
      where: { key: "EXECUTE_VENDA" },
      create: { key: "EXECUTE_VENDA", description: "Executar vendas" },
      update: {},
    });
    await db.userPermission.create({
      data: {
        userId: vendedorComPermissao.id,
        permissionId: permission.id,
        aldeiaId: aldeia.id,
        allow: true,
      },
    });

    const scratchGame = await db.jogo.create({
      data: {
        nome: "Raspadinha leitura protegida",
        tipo: "raspadinha",
        configuracao: JSON.stringify({ premios: [{ nome: "Prémio público", valorDinheiroAlternative: 20 }] }),
        preco: 1,
        stockInicial: 10,
        stockAtual: 10,
        estado: "aberto",
        eventoId: evento.id,
      },
    });
    scratchParticipationId = (await db.participacao.create({
      data: {
        jogoId: scratchGame.id,
        userId: cliente.id,
        vendedorId: vendedorComPermissao.id,
        emailCliente: "email-only-read@example.test",
        valorPagoCents: 100,
        metodoPagamento: "dinheiro",
        estadoPagamento: "concluido",
        ganhador: true,
        premioEntregue: false,
        revelado: false,
        seedRaspe: "SECRET-SEED-READ-TEST",
        resultadoRaspe: "SEGREDO-GRID-READ-TEST",
        dadosVerificacao: JSON.stringify({ seed: "SECRET-SEED-READ-TEST" }),
        dadosParticipacao: JSON.stringify({
          grid: Array.from({ length: 9 }, () => ({ nome: "SEGREDO-GRID-READ-TEST", valorDinheiroAlternative: 20 })),
          hasWin: true,
          winningPrize: { nome: "SEGREDO-GRID-READ-TEST", valorDinheiroAlternative: 20 },
          uniqueSalt: "SECRET-SALT-READ-TEST",
        }),
      },
      select: { id: true },
    })).id;

    emailOnlyUser = await db.user.create({
      data: {
        nome: "Email only read",
        email: "email-only-read@example.test",
        password: "test-only",
        role: "user",
        emailVerificado: false,
        saldo: 0,
      },
      select: { id: true, email: true },
    });
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  function request() {
    return new NextRequest(`http://localhost/api/participacoes/${participacaoId}`);
  }

  it("nega a leitura de dados pessoais a um operador da aldeia sem capacidade", async () => {
    auth.user = {
      id: vendedorSemPermissao.id,
      email: vendedorSemPermissao.email,
      role: "vendedor",
      aldeiaId: aldeia.id,
    };
    const response = await GET(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(403);
  });

  it("preserva a leitura para um operador com EXECUTE_VENDA na aldeia correcta", async () => {
    auth.user = {
      id: vendedorComPermissao.id,
      email: vendedorComPermissao.email,
      role: "vendedor",
      aldeiaId: aldeia.id,
    };
    const response = await GET(request(), { params: Promise.resolve({ id: participacaoId }) });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data.user.email).toBe("cliente-read@example.test");
    expect(payload.data.user.telefone).toBe("912345678");
  });

  it("nega a listagem de participações a vendedor sem VIEW_VENDAS ou EXECUTE_VENDA", async () => {
    auth.user = {
      id: vendedorSemPermissao.id,
      email: vendedorSemPermissao.email,
      role: "vendedor",
      aldeiaId: aldeia.id,
    };
    const response = await GET_LIST(new NextRequest("http://localhost/api/participacoes"));
    expect(response.status).toBe(403);
  });

  it("preserva a listagem para vendedor com EXECUTE_VENDA no tenant", async () => {
    auth.user = {
      id: vendedorComPermissao.id,
      email: vendedorComPermissao.email,
      role: "vendedor",
      aldeiaId: aldeia.id,
    };
    const response = await GET_LIST(new NextRequest("http://localhost/api/participacoes"));
    expect(response.status).toBe(200);
  });

  it("redige o resultado da raspadinha para operadores antes da revelação, em GET por ID e listagem", async () => {
    auth.user = {
      id: vendedorComPermissao.id,
      email: vendedorComPermissao.email,
      role: "vendedor",
      aldeiaId: aldeia.id,
    };
    const detailResponse = await GET(
      new NextRequest(`http://localhost/api/participacoes/${scratchParticipationId}`),
      { params: Promise.resolve({ id: scratchParticipationId }) },
    );
    expect(detailResponse.status).toBe(200);
    const detail = await detailResponse.json();
    expect(detail.data.seedRaspe).toBeNull();
    expect(detail.data.resultadoRaspe).toBeNull();
    expect(detail.data.ganhador).toBe(false);
    expect(detail.data.grid).toBeNull();
    expect(JSON.stringify(detail.data)).not.toContain("SEGREDO-GRID-READ-TEST");

    const listResponse = await GET_LIST(new NextRequest("http://localhost/api/participacoes"));
    expect(listResponse.status).toBe(200);
    const list = await listResponse.json();
    const scratch = list.data.find((item: { id: string }) => item.id === scratchParticipationId);
    expect(scratch).toBeDefined();
    expect(scratch.seedRaspe).toBeNull();
    expect(scratch.resultadoRaspe).toBeNull();
    expect(scratch.ganhador).toBe(false);
    expect(JSON.stringify(scratch)).not.toContain("SEGREDO-GRID-READ-TEST");
  });

  it("não enumera raspadinhas vencedoras antes da revelação em /api/numeros-jogados", async () => {
    auth.user = {
      id: vendedorComPermissao.id,
      email: vendedorComPermissao.email,
      role: "vendedor",
      aldeiaId: aldeia.id,
    };
    const winnersResponse = await GET_NUMEROS(
      new NextRequest("http://localhost/api/numeros-jogados?ganhador=true&jogoTipo=raspadinha"),
    );
    expect(winnersResponse.status).toBe(200);
    const winners = await winnersResponse.json();
    expect(winners.data).toHaveLength(0);

    const allResponse = await GET_NUMEROS(
      new NextRequest("http://localhost/api/numeros-jogados"),
    );
    expect(allResponse.status).toBe(200);
    const all = await allResponse.json();
    const scratch = all.data.find((item: { id: string }) => item.id === scratchParticipationId);
    expect(scratch).toBeDefined();
    expect(scratch.seedRaspe).toBeNull();
    expect(scratch.resultadoRaspe).toBeNull();
    expect(scratch.ganhador).toBe(false);
  });

  it("não permite inferir vencedores de raspadinhas não reveladas através do filtro ganhador", async () => {
    auth.user = {
      id: vendedorComPermissao.id,
      email: vendedorComPermissao.email,
      role: "vendedor",
      aldeiaId: aldeia.id,
    };

    for (const winnerFilter of ["true", "false"]) {
      const response = await GET_LIST(
        new NextRequest(`http://localhost/api/participacoes?ganhador=${winnerFilter}`),
      );
      expect(response.status).toBe(200);
      const payload = await response.json();
      expect(payload.data.some((item: { id: string }) => item.id === scratchParticipationId)).toBe(false);
      expect(payload.pagination.total).toBe(0);
    }
  });

  it("não devolve bilhetes encontrados por email não verificado", async () => {
    auth.user = {
      id: emailOnlyUser.id,
      email: emailOnlyUser.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: false,
    };
    const response = await GET_LIST(new NextRequest("http://localhost/api/participacoes"));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data).toHaveLength(0);
  });

  it("não permite consultar por ID um bilhete associado a email não verificado", async () => {
    auth.user = {
      id: emailOnlyUser.id,
      email: emailOnlyUser.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: false,
    };
    const response = await GET(
      new NextRequest(`http://localhost/api/participacoes/${scratchParticipationId}`),
      { params: Promise.resolve({ id: scratchParticipationId }) },
    );
    expect(response.status).toBe(403);
  });

  it("permite recuperar por email apenas depois de confirmar o endereço", async () => {
    await db.user.update({
      where: { id: emailOnlyUser.id },
      data: { emailVerificado: true },
    });
    auth.user = {
      id: emailOnlyUser.id,
      email: emailOnlyUser.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: true,
    };
    const response = await GET_LIST(new NextRequest("http://localhost/api/participacoes"));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data.some((item: { id: string }) => item.id === scratchParticipationId)).toBe(true);
  });

  it("permite consultar por ID o bilhete associado ao email já confirmado", async () => {
    auth.user = {
      id: emailOnlyUser.id,
      email: emailOnlyUser.email,
      role: "user",
      aldeiaId: null,
      emailVerificado: true,
    };
    const response = await GET(
      new NextRequest(`http://localhost/api/participacoes/${scratchParticipationId}`),
      { params: Promise.resolve({ id: scratchParticipationId }) },
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data.id).toBe(scratchParticipationId);
    expect(payload.data.grid).toBeNull();
    expect(payload.data.seedRaspe).toBeNull();
  });
});
