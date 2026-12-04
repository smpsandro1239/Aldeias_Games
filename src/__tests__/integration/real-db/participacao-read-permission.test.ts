// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  getPrisma,
  setupTestDatabase,
  teardownTestDatabase,
} from "../../helpers/test-db";

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; role: string; aldeiaId: string | null },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: async () => auth.user,
}));

describe("GET /api/participacoes/[id] — capacidade de leitura tenant-aware", () => {
  let db: Awaited<ReturnType<typeof getPrisma>>;
  let GET: typeof import("@/app/api/participacoes/[id]/route").GET;
  let GET_LIST: typeof import("@/app/api/participacoes/route").GET;
  let aldeia: { id: string };
  let vendedorSemPermissao: { id: string; email: string };
  let vendedorComPermissao: { id: string; email: string };
  let cliente: { id: string };
  let participacaoId: string;

  beforeAll(async () => {
    setupTestDatabase();
    db = await getPrisma();
    ({ GET } = await import("@/app/api/participacoes/[id]/route"));
    ({ GET: GET_LIST } = await import("@/app/api/participacoes/route"));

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
        valorPago: 1,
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
});
