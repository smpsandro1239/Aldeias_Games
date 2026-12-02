// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  checkPaymentStatus: vi.fn(),
  participacaoFindMany: vi.fn(),
  transacaoFindMany: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));
vi.mock("@/lib/mbway", () => ({
  checkPaymentStatus: mocks.checkPaymentStatus,
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    participacao: { findMany: mocks.participacaoFindMany },
    transacao: { findMany: mocks.transacaoFindMany },
  },
}));

import { GET } from "@/app/api/mbway/status/route";

function request() {
  return {
    url: "https://example.test/api/mbway/status?transactionId=mb-reference",
  } as import("next/server").NextRequest;
}

describe("GET /api/mbway/status — referência interna única", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({ id: "user-1" });
    mocks.participacaoFindMany.mockResolvedValue([]);
    mocks.transacaoFindMany.mockResolvedValue([]);
    mocks.checkPaymentStatus.mockResolvedValue({
      transactionId: "mb-reference",
      status: "completed",
      amount: 10,
    });
  });

  it("não consulta o fornecedor quando a referência pertence a duas participações", async () => {
    mocks.participacaoFindMany.mockResolvedValue([
      { userId: "user-1" },
      { userId: "user-1" },
    ]);

    const response = await GET(request());

    expect(response.status).toBe(404);
    expect(mocks.checkPaymentStatus).not.toHaveBeenCalled();
    expect(mocks.participacaoFindMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 2,
    }));
  });

  it("não consulta o fornecedor quando a referência colide entre participação e carregamento", async () => {
    mocks.participacaoFindMany.mockResolvedValue([{ userId: "user-1" }]);
    mocks.transacaoFindMany.mockResolvedValue([{ userId: "user-1" }]);

    const response = await GET(request());

    expect(response.status).toBe(404);
    expect(mocks.checkPaymentStatus).not.toHaveBeenCalled();
  });

  it("consulta o fornecedor apenas quando existe um único registo pertencente ao utilizador", async () => {
    mocks.participacaoFindMany.mockResolvedValue([{ userId: "user-1" }]);

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(mocks.checkPaymentStatus).toHaveBeenCalledWith("mb-reference");
  });
});
