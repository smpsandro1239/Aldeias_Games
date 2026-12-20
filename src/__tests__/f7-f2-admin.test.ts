// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  sponsorCreate: vi.fn(),
  sponsorFindFirst: vi.fn(),
  sponsorFindMany: vi.fn(),
  sponsorUpdate: vi.fn(),
  configFind: vi.fn(),
  auditCreate: vi.fn(),
  cleanupCreate: vi.fn(),
  jogoFind: vi.fn(),
  auditFindMany: vi.fn(),
  upload: vi.fn(),
  del: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/sponsorship/route-auth", () => ({
  authorizeSponsorJogo: mocks.authorize,
  auditRequestMetadata: () => ({ ip: "127.0.0.1", userAgent: "test" }),
}));
vi.mock("@/lib/sponsorship/blob", () => ({ uploadSponsorLogo: mocks.upload }));
vi.mock("@vercel/blob", () => ({ del: mocks.del }));
vi.mock("@/lib/db", () => ({
  prisma: {
    patrocinadorJogo: {
      create: mocks.sponsorCreate,
      findFirst: mocks.sponsorFindFirst,
      findMany: mocks.sponsorFindMany,
      update: mocks.sponsorUpdate,
    },
    configuracaoPlataforma: { findUnique: mocks.configFind },
    auditLog: { create: mocks.auditCreate, findMany: mocks.auditFindMany },
    patrocinadorLogoCleanup: { create: mocks.cleanupCreate },
    jogo: { findUnique: mocks.jogoFind },
    $transaction: mocks.transaction,
  },
}));

import {
  POST as createSponsor,
  PATCH as editSponsor,
  DELETE as removeSponsor,
  GET as publicSponsors,
} from "@/app/api/jogos/[id]/patrocinio/route";
import { GET as sponsorDetail } from "@/app/api/admin/jogos/[id]/patrocinio/detalhe/route";

const jogo = { id: "jogo-a", evento: { aldeiaId: "aldeia-a", aldeia: { patrocinioEnabled: true } } };
const user = { id: "admin-a" };
const params = { params: Promise.resolve({ id: "jogo-a" }) };
const jsonRequest = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function multipartRequest(url: string, method: string, fields: Record<string, string>, withLogo = true) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  if (withLogo) form.set("logo", new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" }));
  return new NextRequest(url, { method, body: form });
}

const baseFields = {
  nome: "Comércio Local",
  categoria: "SERVICOS_LOCAIS",
  valorPagoCents: "5000",
  posicao: "TOPO",
  dataInicio: "2026-12-14T00:00:00.000Z",
  dataFim: "2027-01-14T00:00:00.000Z",
  url: "https://example.pt",
};

describe("F7 F2 — patrocínios Admin Aldeia", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.BLOB_READ_WRITE_TOKEN = "test-token";
    mocks.authorize.mockResolvedValue({ user, jogo });
    mocks.upload.mockResolvedValue({ url: "https://blob.test/logo.png", blobKey: "sponsors/jogo-a/logo.png" });
    mocks.configFind.mockResolvedValue({ feePercentagem: 15, feeMinimoCents: 1000 });
    mocks.sponsorCreate.mockResolvedValue({ id: "sponsor-1", ...baseFields, feeCents: 1000 });
    mocks.auditCreate.mockResolvedValue({});
    mocks.sponsorFindFirst.mockResolvedValue(null);
    mocks.sponsorFindMany.mockResolvedValue([]);
    mocks.sponsorUpdate.mockResolvedValue({ id: "sponsor-1", estado: "REMOVIDO" });
    mocks.cleanupCreate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
      callback({
        patrocinadorJogo: { create: mocks.sponsorCreate, update: mocks.sponsorUpdate, findMany: mocks.sponsorFindMany },
        patrocinadorLogoCleanup: { create: mocks.cleanupCreate },
        auditLog: { create: mocks.auditCreate },
      })
    );
  });

  it("POST cria patrocínio com snapshot da fee e estado activo", async () => {
    const response = await createSponsor(
      multipartRequest("http://localhost/api/jogos/jogo-a/patrocinio", "POST", baseFields),
      params,
    );
    expect(response.status).toBe(201);
    expect(mocks.sponsorCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        feePercentagemAplicada: 15,
        feeMinimoAplicadoCents: 1000,
        feeCents: 1000,
        estado: "ATIVO",
      }),
    }));
  });

  it("POST categoria proibida devolve 400, audita e não cria", async () => {
    const response = await createSponsor(
      multipartRequest("http://localhost/api/jogos/jogo-a/patrocinio", "POST", { ...baseFields, categoria: "TABACO" }),
      params,
    );
    expect(response.status).toBe(400);
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "PATROCINIO_CATEGORIA_PROIBIDA" }),
    }));
    expect(mocks.sponsorCreate).not.toHaveBeenCalled();
  });

  it("POST rejeita posição ocupada com 409", async () => {
    mocks.sponsorFindMany.mockResolvedValue([{ id: "existing", posicao: "TOPO" }]);
    const response = await createSponsor(
      multipartRequest("http://localhost/api/jogos/jogo-a/patrocinio", "POST", baseFields),
      params,
    );
    expect(response.status).toBe(409);
  });

  it("POST bloqueia administrador de outra aldeia", async () => {
    mocks.authorize.mockResolvedValue({ response: new Response(null, { status: 403 }) });
    const response = await createSponsor(
      multipartRequest("http://localhost/api/jogos/jogo-a/patrocinio", "POST", baseFields),
      params,
    );
    expect(response.status).toBe(403);
    expect(mocks.sponsorCreate).not.toHaveBeenCalled();
  });

  it("POST bloqueia quando o toggle está OFF", async () => {
    mocks.authorize.mockResolvedValue({
      user,
      jogo: { ...jogo, evento: { ...jogo.evento, aldeia: { patrocinioEnabled: false } } },
    });
    const response = await createSponsor(
      multipartRequest("http://localhost/api/jogos/jogo-a/patrocinio", "POST", baseFields),
      params,
    );
    expect(response.status).toBe(403);
  });

  it("PATCH recalcula fee com o snapshot antigo, não com a configuração actual", async () => {
    mocks.sponsorFindFirst.mockResolvedValue({
      id: "sponsor-1", jogoId: "jogo-a", aldeiaId: "aldeia-a", valorPagoCents: 5000,
      feePercentagemAplicada: 10, feeMinimoAplicadoCents: 200, feeCents: 500,
      dataInicio: new Date("2026-12-14"), dataFim: new Date("2027-01-14"),
      posicao: "TOPO", logoBlobKey: null,
    });
    const request = multipartRequest("http://localhost/api/jogos/jogo-a/patrocinio", "PATCH", {
      patrocinadorId: "sponsor-1", valorPagoCents: "10000",
    }, false);
    const response = await editSponsor(request, params);
    expect(response.status).toBe(200);
    expect(mocks.sponsorUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ valorPagoCents: 10000, feeCents: 1000 }),
    }));
    expect(mocks.configFind).not.toHaveBeenCalled();
  });

  it("PATCH bloqueia acesso cross-tenant", async () => {
    mocks.authorize.mockResolvedValue({ response: new Response(null, { status: 403 }) });
    const response = await editSponsor(
      multipartRequest("http://localhost/api/jogos/jogo-a/patrocinio", "PATCH", { patrocinadorId: "sponsor-1", nome: "Novo Nome" }, false),
      params,
    );
    expect(response.status).toBe(403);
  });

  it("DELETE faz soft delete e agenda limpeza do Blob para 30 dias", async () => {
    mocks.sponsorFindFirst.mockResolvedValue({
      id: "sponsor-1", estado: "ATIVO", logoBlobKey: "sponsors/jogo-a/logo.png",
    });
    const response = await removeSponsor(
      jsonRequest("http://localhost/api/jogos/jogo-a/patrocinio", "DELETE", { patrocinadorId: "sponsor-1" }),
      params,
    );
    expect(response.status).toBe(200);
    expect(mocks.sponsorUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: { estado: "REMOVIDO" },
    }));
    expect(mocks.cleanupCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ blobKey: "sponsors/jogo-a/logo.png" }),
    }));
  });

  it("DELETE não permite eliminar patrocinador de outro jogo", async () => {
    mocks.sponsorFindFirst.mockResolvedValue(null);
    const response = await removeSponsor(
      jsonRequest("http://localhost/api/jogos/jogo-a/patrocinio", "DELETE", { patrocinadorId: "foreign" }),
      params,
    );
    expect(response.status).toBe(404);
  });

  it("GET público devolve apenas os quatro campos permitidos", async () => {
    mocks.jogoFind.mockResolvedValue({
      id: "jogo-a", evento: { aldeia: { patrocinioEnabled: true } },
    });
    mocks.sponsorFindMany.mockResolvedValue([{
      nome: "Comércio Local", logoUrl: "https://blob.test/logo.png",
      websiteUrl: "https://example.pt", posicao: "TOPO",
      valorPagoCents: 5000, feeCents: 750,
    }]);
    const response = await publicSponsors(
      new NextRequest("http://localhost/api/jogos/jogo-a/patrocinio"),
      params,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body[0]).toEqual({
      nome: "Comércio Local",
      logoUrl: "https://blob.test/logo.png",
      url: "https://example.pt",
      posicao: "TOPO",
    });
    expect(JSON.stringify(body)).not.toContain("feeCents");
    expect(JSON.stringify(body)).not.toContain("valorPagoCents");
  });

  it("GET público devolve null quando toggle está OFF", async () => {
    mocks.jogoFind.mockResolvedValue({
      id: "jogo-a", evento: { aldeia: { patrocinioEnabled: false } },
    });
    const response = await publicSponsors(
      new NextRequest("http://localhost/api/jogos/jogo-a/patrocinio"),
      params,
    );
    expect(await response.json()).toBeNull();
    expect(mocks.sponsorFindMany).not.toHaveBeenCalled();
  });

  it("GET detalhe exige acesso à aldeia", async () => {
    mocks.authorize.mockResolvedValue({ response: new Response(null, { status: 403 }) });
    const response = await sponsorDetail(new NextRequest("http://localhost/api/admin/jogos/jogo-a/patrocinio/detalhe"), params);
    expect(response.status).toBe(403);
  });

  it("GET detalhe devolve valores, fees e histórico", async () => {
    mocks.sponsorFindMany.mockResolvedValue([{ id: "sponsor-1", valorPagoCents: 5000, feeCents: 750 }]);
    mocks.auditFindMany.mockResolvedValue([{ action: "PATROCINIO_CRIADO" }]);
    const response = await sponsorDetail(new NextRequest("http://localhost/api/admin/jogos/jogo-a/patrocinio/detalhe"), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: [{ id: "sponsor-1", valorPagoCents: 5000, feeCents: 750 }],
      history: [{ action: "PATROCINIO_CRIADO" }],
    });
  });
});
