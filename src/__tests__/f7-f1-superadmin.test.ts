// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(), requireRole: vi.fn(),
  configUpsert: vi.fn(), configUpdate: vi.fn(),
  auditCreate: vi.fn(), aldeiaFind: vi.fn(), aldeiaFindFirst: vi.fn(), aldeiaUpdate: vi.fn(),
  sponsorFindMany: vi.fn(), sponsorCount: vi.fn(), sponsorAggregate: vi.fn(),
  sponsorFindUnique: vi.fn(), sponsorUpdateMany: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getUserFromRequest: mocks.getUserFromRequest }));
vi.mock("@/lib/rbac/require-role", () => ({ requireRole: mocks.requireRole }));
vi.mock("@/lib/db", () => ({ prisma: {
  $transaction: async (callback: (tx: any) => unknown) => callback({
    aldeia: { findUnique: mocks.aldeiaFind, findFirst: mocks.aldeiaFindFirst, update: mocks.aldeiaUpdate },
    auditLog: { create: mocks.auditCreate },
  }),
  configuracaoPlataforma: { upsert: mocks.configUpsert, update: mocks.configUpdate },
  auditLog: { create: mocks.auditCreate },
  aldeia: { findUnique: mocks.aldeiaFind, findFirst: mocks.aldeiaFindFirst, update: mocks.aldeiaUpdate },
  patrocinadorJogo: {
    findMany: mocks.sponsorFindMany, count: mocks.sponsorCount,
    aggregate: mocks.sponsorAggregate, findUnique: mocks.sponsorFindUnique,
    updateMany: mocks.sponsorUpdateMany,
  },
} }));
import { GET as getConfig, PATCH as patchConfig } from "@/app/api/superadmin/configuracao/route";
import { POST as toggle } from "@/app/api/superadmin/aldeias/[id]/toggle-patrocinio/route";
import { GET as getSponsors } from "@/app/api/superadmin/patrocinios/route";
import { PATCH as markPaid } from "@/app/api/superadmin/patrocinios/[id]/marcar-pago/route";

const request = (url: string, method = "GET", body?: unknown) =>
  new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });

describe("F7 F1 — endpoints Super Admin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUserFromRequest.mockResolvedValue({ userId: "sa-1", role: "super_admin" });
    mocks.requireRole.mockResolvedValue(null);
    mocks.auditCreate.mockResolvedValue({});
    mocks.aldeiaFindFirst.mockResolvedValue(null);
  });

  it("GET configuração cria singleton por upsert e devolve defaults", async () => {
    const config = { id: "global", feePercentagem: 15, feeMinimoCents: 1000 };
    mocks.configUpsert.mockResolvedValue(config);
    const response = await getConfig(request("http://localhost/api/superadmin/configuracao"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(config);
    expect(mocks.configUpsert).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "global" } }));
  });
  it("GET configuração rejeita admin local (403)", async () => {
    mocks.requireRole.mockResolvedValue(new Response(null, { status: 403 }));
    const response = await getConfig(request("http://localhost/api/superadmin/configuracao"));
    expect(response.status).toBe(403);
  });
  it("PATCH configuração actualiza e audita antes/depois", async () => {
    mocks.configUpsert.mockResolvedValue({ feePercentagem: 15, feeMinimoCents: 1000 });
    mocks.configUpdate.mockResolvedValue({ feePercentagem: 12, feeMinimoCents: 900 });
    const response = await patchConfig(request("http://localhost/api/superadmin/configuracao", "PATCH", { feePercentagem: 12 }));
    expect(response.status).toBe(200);
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "CONFIG_ALTERADA" }) }));
  });
  it("PATCH configuração rejeita valores fora do intervalo", async () => {
    const response = await patchConfig(request("http://localhost/api/superadmin/configuracao", "PATCH", { feePercentagem: 51 }));
    expect(response.status).toBe(400);
  });
  it("POST toggle altera aldeia e regista auditoria", async () => {
    mocks.aldeiaFind.mockResolvedValue({ id: "a1", patrocinioEnabled: false });
    mocks.aldeiaUpdate.mockResolvedValue({ id: "a1", patrocinioEnabled: true });
    const response = await toggle(request("http://localhost/api/superadmin/aldeias/a1/toggle-patrocinio", "POST", { enabled: true }), { params: Promise.resolve({ id: "a1" }) });
    expect(response.status).toBe(200);
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "TOGGLE_PATROCINIO" }) }));
  });
  it("POST toggle rejeita admin local", async () => {
    mocks.requireRole.mockResolvedValue(new Response(null, { status: 403 }));
    const response = await toggle(request("http://localhost/api/superadmin/aldeias/a1/toggle-patrocinio", "POST", { enabled: true }), { params: Promise.resolve({ id: "a1" }) });
    expect(response.status).toBe(403);
  });
  it("GET patrocínios devolve dados e totais", async () => {
    mocks.sponsorFindMany.mockResolvedValue([{ id: "p1" }]);
    mocks.sponsorCount.mockResolvedValue(1);
    mocks.sponsorAggregate.mockResolvedValueOnce({ _sum: { valorPagoCents: 5000, feeCents: 750 } }).mockResolvedValueOnce({ _sum: { feeCents: 750 } });
    const response = await getSponsors(request("http://localhost/api/superadmin/patrocinios"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: [{ id: "p1" }], totals: { count: 1, valorPagoTotalCents: 5000, feeTotalCents: 750, feePendenteCents: 750 } });
  });
  it("GET patrocínios rejeita admin local", async () => {
    mocks.requireRole.mockResolvedValue(new Response(null, { status: 403 }));
    const response = await getSponsors(request("http://localhost/api/superadmin/patrocinios"));
    expect(response.status).toBe(403);
  });
  it("PATCH marcar-pago actualiza uma única vez e audita", async () => {
    mocks.sponsorFindUnique.mockResolvedValueOnce({ id: "p1", feePaga: false, valorPagoCents: 5000, aldeiaId: "a1" }).mockResolvedValueOnce({ id: "p1", feePaga: true });
    mocks.sponsorUpdateMany.mockResolvedValue({ count: 1 });
    const response = await markPaid(request("http://localhost/api/superadmin/patrocinios/p1/marcar-pago", "PATCH", { referencia: "TRF-123", dataPagamento: "2026-12-14T10:00:00Z" }), { params: Promise.resolve({ id: "p1" }) });
    expect(response.status).toBe(200);
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "FEE_PAGA" }) }));
  });
  it("PATCH marcar-pago devolve 409 para operação duplicada", async () => {
    mocks.sponsorFindUnique.mockResolvedValue({ id: "p1", feePaga: true, valorPagoCents: 5000, aldeiaId: "a1" });
    const response = await markPaid(request("http://localhost/api/superadmin/patrocinios/p1/marcar-pago", "PATCH", { referencia: "TRF-123", dataPagamento: "2026-12-14T10:00:00Z" }), { params: Promise.resolve({ id: "p1" }) });
    expect(response.status).toBe(409);
  });
  it("PATCH marcar-pago rejeita referência inválida", async () => {
    const response = await markPaid(request("http://localhost/api/superadmin/patrocinios/p1/marcar-pago", "PATCH", { referencia: "x", dataPagamento: "not-a-date" }), { params: Promise.resolve({ id: "p1" }) });
    expect(response.status).toBe(400);
  });

  it("PATCH marcar-pago grava exactamente a data de pagamento recebida", async () => {
    const dataPagamento = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    mocks.sponsorFindUnique.mockResolvedValueOnce({ id: "p1", feePaga: false, valorPagoCents: 5000, aldeiaId: "a1" }).mockResolvedValueOnce({ id: "p1", feePaga: true });
    mocks.sponsorUpdateMany.mockResolvedValue({ count: 1 });
    const response = await markPaid(request("http://localhost/api/superadmin/patrocinios/p1/marcar-pago", "PATCH", { referencia: "TRF-123", dataPagamento }), { params: Promise.resolve({ id: "p1" }) });
    expect(response.status).toBe(200);
    expect(mocks.sponsorUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ feePagaAt: new Date(dataPagamento) }),
    }));
  });

  it("PATCH marcar-pago rejeita data futura", async () => {
    const dataPagamento = new Date(Date.now() + 60_000).toISOString();
    const response = await markPaid(request("http://localhost/api/superadmin/patrocinios/p1/marcar-pago", "PATCH", { referencia: "TRF-123", dataPagamento }), { params: Promise.resolve({ id: "p1" }) });
    expect(response.status).toBe(400);
    expect(mocks.sponsorFindUnique).not.toHaveBeenCalled();
  });

  it("PATCH marcar-pago rejeita data com mais de 30 dias", async () => {
    const dataPagamento = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
    const response = await markPaid(request("http://localhost/api/superadmin/patrocinios/p1/marcar-pago", "PATCH", { referencia: "TRF-123", dataPagamento }), { params: Promise.resolve({ id: "p1" }) });
    expect(response.status).toBe(400);
    expect(mocks.sponsorFindUnique).not.toHaveBeenCalled();
  });


  it("GET patrocínios filtra pela categoria RESTAURACAO", async () => {
    mocks.sponsorFindMany.mockResolvedValue([{ id: "p-rest", categoria: "RESTAURACAO" }]);
    mocks.sponsorCount.mockResolvedValue(1);
    mocks.sponsorAggregate.mockResolvedValueOnce({ _sum: { valorPagoCents: 5000, feeCents: 750 } }).mockResolvedValueOnce({ _sum: { feeCents: 750 } });
    const response = await getSponsors(request("http://localhost/api/superadmin/patrocinios?categoria=RESTAURACAO"));
    expect(response.status).toBe(200);
    expect(mocks.sponsorFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ categoria: "RESTAURACAO" }),
    }));
    expect((await response.json()).data).toEqual([{ id: "p-rest", categoria: "RESTAURACAO" }]);
  });

  it("GET patrocínios aceita categoria proibida TABACO e devolve lista vazia", async () => {
    mocks.sponsorFindMany.mockResolvedValue([]);
    mocks.sponsorCount.mockResolvedValue(0);
    mocks.sponsorAggregate.mockResolvedValue({ _sum: { valorPagoCents: null, feeCents: null } });
    const response = await getSponsors(request("http://localhost/api/superadmin/patrocinios?categoria=TABACO"));
    expect(response.status).toBe(200);
    expect(mocks.sponsorFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ categoria: "TABACO" }),
    }));
    expect((await response.json()).data).toEqual([]);
  });

  it("GET patrocínios rejeita categoria inválida", async () => {
    const response = await getSponsors(request("http://localhost/api/superadmin/patrocinios?categoria=INVALID"));
    expect(response.status).toBe(400);
    expect(mocks.sponsorFindMany).not.toHaveBeenCalled();
    expect(mocks.sponsorCount).not.toHaveBeenCalled();
  });

});
