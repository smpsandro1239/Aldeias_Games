// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  prisma: {
    consentimento: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
  },
  getFullUserFromRequest: vi.fn(),
  logCRUD: vi.fn(),
  getClientIP: vi.fn(() => "127.0.0.1"),
}));

vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/auth", () => ({ getFullUserFromRequest: h.getFullUserFromRequest }));
vi.mock("@/lib/audit", () => ({ logCRUD: h.logCRUD, getClientIP: h.getClientIP }));

import { GET, POST } from "@/app/api/consentimentos/route";

const updatedAt = new Date("2026-12-28T12:00:00.000Z");

function makeGetRequest() {
  return new NextRequest("http://localhost:3000/api/consentimentos", {
    method: "GET",
    headers: { "user-agent": "vitest" },
  });
}

function makePostRequest(body: unknown, rawBody?: string) {
  return new NextRequest("http://localhost:3000/api/consentimentos", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "vitest" },
    body: rawBody ?? JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.getFullUserFromRequest.mockResolvedValue({
    id: "user-1",
    nome: "Ana Teste",
    email: "ana@teste.pt",
    role: "user",
  });
  h.getClientIP.mockReturnValue("127.0.0.1");
});

describe("GET /api/consentimentos", () => {
  it("sem autenticação → 401 sem consultar a BD", async () => {
    h.getFullUserFromRequest.mockResolvedValueOnce(null);

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
    expect(h.prisma.consentimento.findMany).not.toHaveBeenCalled();
  });

  it("sem registos → array vazio", async () => {
    h.prisma.consentimento.findMany.mockResolvedValueOnce([]);

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
    expect(h.prisma.consentimento.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      orderBy: { tipo: "asc" },
    });
  });

  it("devolve apenas { tipo, concedido, versaoTexto, data } do utilizador", async () => {
    h.prisma.consentimento.findMany.mockResolvedValueOnce([
      {
        id: "c-1",
        userId: "user-1",
        tipo: "marketing",
        concedeu: true,
        versaoTexto: "v2",
        ip: "10.0.0.1",
        userAgent: "Mozilla",
        createdAt: new Date("2026-12-01T10:00:00.000Z"),
        updatedAt,
      },
    ]);

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      {
        tipo: "marketing",
        concedido: true,
        versaoTexto: "v2",
        data: updatedAt.toISOString(),
      },
    ]);
  });
});

describe("POST /api/consentimentos", () => {
  it("sem autenticação → 401 sem validar nem gravar", async () => {
    h.getFullUserFromRequest.mockResolvedValueOnce(null);

    const res = await POST(
      makePostRequest({ tipo: "marketing", concedido: true, versaoTexto: "v1" })
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autorizado" });
    expect(h.prisma.consentimento.upsert).not.toHaveBeenCalled();
    expect(h.logCRUD).not.toHaveBeenCalled();
  });

  it("cria consentimento concedido via upsert por userId+tipo e audita", async () => {
    h.prisma.consentimento.upsert.mockResolvedValueOnce({
      id: "c-1",
      userId: "user-1",
      tipo: "marketing",
      concedeu: true,
      versaoTexto: "v1",
      ip: "127.0.0.1",
      userAgent: "vitest",
      updatedAt,
    });

    const res = await POST(
      makePostRequest({ tipo: "marketing", concedido: true, versaoTexto: "v1" })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      tipo: "marketing",
      concedido: true,
      versaoTexto: "v1",
      data: updatedAt.toISOString(),
    });
    expect(h.prisma.consentimento.upsert).toHaveBeenCalledWith({
      where: { userId_tipo: { userId: "user-1", tipo: "marketing" } },
      create: {
        userId: "user-1",
        tipo: "marketing",
        concedeu: true,
        versaoTexto: "v1",
        ip: "127.0.0.1",
        userAgent: "vitest",
      },
      update: {
        concedeu: true,
        versaoTexto: "v1",
        ip: "127.0.0.1",
        userAgent: "vitest",
      },
    });
    expect(h.logCRUD).toHaveBeenCalledWith(
      "user-1",
      "consent_changed",
      "consentimento",
      "c-1",
      { tipo: "marketing", concedido: true, versaoTexto: "v1" },
      "127.0.0.1",
      "vitest"
    );
  });

  it("atualiza consentimento existente (mesmo userId+tipo)", async () => {
    h.prisma.consentimento.upsert.mockResolvedValueOnce({
      id: "c-1",
      userId: "user-1",
      tipo: "comunicacoes",
      concedeu: true,
      versaoTexto: "v2",
      updatedAt,
    });

    const res = await POST(
      makePostRequest({ tipo: "comunicacoes", concedido: true, versaoTexto: "v2" })
    );

    expect(res.status).toBe(200);
    expect(h.prisma.consentimento.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_tipo: { userId: "user-1", tipo: "comunicacoes" } },
        update: expect.objectContaining({ concedeu: true, versaoTexto: "v2" }),
      })
    );
    expect(h.logCRUD).toHaveBeenCalledWith(
      "user-1",
      "consent_changed",
      "consentimento",
      "c-1",
      { tipo: "comunicacoes", concedido: true, versaoTexto: "v2" },
      "127.0.0.1",
      "vitest"
    );
  });

  it("retira consentimento (concedido=false) e audita", async () => {
    h.prisma.consentimento.upsert.mockResolvedValueOnce({
      id: "c-1",
      userId: "user-1",
      tipo: "cookies_analiticos",
      concedeu: false,
      versaoTexto: "v1",
      updatedAt,
    });

    const res = await POST(
      makePostRequest({ tipo: "cookies_analiticos", concedido: false, versaoTexto: "v1" })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      tipo: "cookies_analiticos",
      concedido: false,
      versaoTexto: "v1",
      data: updatedAt.toISOString(),
    });
    expect(h.prisma.consentimento.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ concedeu: false, versaoTexto: "v1" }),
      })
    );
    expect(h.logCRUD).toHaveBeenCalledWith(
      "user-1",
      "consent_changed",
      "consentimento",
      "c-1",
      { tipo: "cookies_analiticos", concedido: false, versaoTexto: "v1" },
      "127.0.0.1",
      "vitest"
    );
  });

  it("tipo inválido → 400 sem gravar nem auditar", async () => {
    const res = await POST(
      makePostRequest({ tipo: "publicidade", concedido: true, versaoTexto: "v1" })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Tipo de consentimento inválido" });
    expect(h.prisma.consentimento.upsert).not.toHaveBeenCalled();
    expect(h.logCRUD).not.toHaveBeenCalled();
  });

  it("concedido não booleano ou versaoTexto em falta → 400", async () => {
    const resBool = await POST(
      makePostRequest({ tipo: "marketing", concedido: "sim", versaoTexto: "v1" })
    );
    expect(resBool.status).toBe(400);
    expect(await resBool.json()).toEqual({ error: "concedido deve ser um booleano" });

    const resVersion = await POST(
      makePostRequest({ tipo: "marketing", concedido: true })
    );
    expect(resVersion.status).toBe(400);
    expect(h.prisma.consentimento.upsert).not.toHaveBeenCalled();
    expect(h.logCRUD).not.toHaveBeenCalled();
  });

  it("JSON inválido → 400", async () => {
    const res = await POST(makePostRequest(null, "{invalido"));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Pedido inválido" });
    expect(h.prisma.consentimento.upsert).not.toHaveBeenCalled();
  });
});
