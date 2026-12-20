import { afterEach, describe, expect, it, vi } from "vitest";
import { getLatestFirstNumber, resetEuromilhoesProvider, setEuromilhoesProvider } from "@/lib/euromillions-api";

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("getLatestFirstNumber — fornecedor externo", () => {
  afterEach(() => {
    resetEuromilhoesProvider();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("aceita o primeiro número e a data do fornecedor primário", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({
      numbers: [17, 22, 31, 40, 48],
      drawDate: "2026-12-18",
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getLatestFirstNumber()).resolves.toEqual({
      numero: 17,
      fonte: "api",
      data: "2026-12-18",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://euromillions-api.vercel.app/api/euromillions/latest",
    );
  });

  it("usa o fornecedor secundário quando o primário responde com erro HTTP", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: "unavailable" }, 503))
      .mockResolvedValueOnce(response({
        numeros: [9, 14, 25, 36, 44],
        dataSorteio: "18/12/2026",
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getLatestFirstNumber()).resolves.toEqual({
      numero: 9,
      fonte: "api",
      data: "18/12/2026",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejeita número fora do intervalo e continua sem fallback manual", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ numbers: [51], date: "2026-12-18" }))
      .mockResolvedValueOnce(response({ numbers: [0], date: "2026-12-18" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getLatestFirstNumber()).resolves.toEqual({
      numero: null,
      fonte: "api",
      data: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejeita resposta sem data e tolera timeout/erro de rede dos dois fornecedores", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ numbers: [7] }))
      .mockRejectedValueOnce(new Error("timeout"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getLatestFirstNumber()).resolves.toEqual({
      numero: null,
      fonte: "api",
      data: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("permite injectar um provider determinístico e repor o provider HTTP", async () => {
    const injectedResult = { numero: 23, fonte: "api" as const, data: "2026-12-20" };
    const provider = {
      getLatestFirstNumber: vi.fn().mockResolvedValue(injectedResult),
    };

    setEuromilhoesProvider(provider);
    await expect(getLatestFirstNumber()).resolves.toEqual(injectedResult);
    expect(provider.getLatestFirstNumber).toHaveBeenCalledTimes(1);

    resetEuromilhoesProvider();
    const fetchMock = vi.fn().mockResolvedValueOnce(response({
      numbers: [31, 32, 33, 40, 48],
      drawDate: "2026-12-20",
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getLatestFirstNumber()).resolves.toEqual({
      numero: 31,
      fonte: "api",
      data: "2026-12-20",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
