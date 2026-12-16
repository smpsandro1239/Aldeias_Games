// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  useSponsor,
  type SponsorPosition,
} from "@/hooks/use-sponsor";

type HookProps = {
  jogoId: string;
  posicao: Exclude<SponsorPosition, "ALL">;
};

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function routeByJogoId(handlers: Record<string, () => Promise<Response>>) {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input);
    for (const [jogoId, handler] of Object.entries(handlers)) {
      if (url.includes(`/jogos/${jogoId}/patrocinio`)) return handler();
    }
    throw new Error(`URL inesperado: ${url}`);
  });
}

function callsFor(jogoId: string): number {
  return fetchMock.mock.calls.filter(([input]) =>
    String(input).includes(`/jogos/${jogoId}/patrocinio`)
  ).length;
}

function sponsorPayload(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    nome: "Padaria Central",
    logoUrl: "https://example.com/logo.png",
    url: "https://example.com",
    posicao: "TOPO",
    ...overrides,
  };
}

describe("useSponsor (F7-F3)", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("devolve o patrocinador da posição pedida a partir de uma resposta válida", async () => {
    routeByJogoId({
      "hook-ok": async () => jsonResponse([sponsorPayload()]),
    });

    const { result } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-ok", posicao: "TOPO" } }
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.nome).toBe("Padaria Central");
    expect(result.current?.posicao).toBe("TOPO");
  });

  it("trata resposta null da API como ausência de patrocinador", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    routeByJogoId({
      "hook-null": async () => jsonResponse(null),
    });

    const { result } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-null", posicao: "TOPO" } }
    );

    await waitFor(() => expect(callsFor("hook-null")).toBe(1));
    await act(async () => undefined);
    expect(result.current).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("rejeita resposta que não é um array", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    routeByJogoId({
      "hook-obj": async () => jsonResponse(sponsorPayload()),
    });

    const { result } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-obj", posicao: "TOPO" } }
    );

    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it("rejeita array com um elemento inválido (validação elemento a elemento)", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    routeByJogoId({
      "hook-invalid-item": async () =>
        jsonResponse([
          sponsorPayload(),
          sponsorPayload({ nome: "Inválido", posicao: "MEIO" }),
        ]),
    });

    const { result } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-invalid-item", posicao: "TOPO" } }
    );

    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it("rejeita elemento com estado fora do enum", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    routeByJogoId({
      "hook-bad-estado": async () =>
        jsonResponse([sponsorPayload({ estado: "QUALQUER" })]),
    });

    const { result } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-bad-estado", posicao: "TOPO" } }
    );

    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it("aceita estado válido opcional na resposta", async () => {
    routeByJogoId({
      "hook-estado-ok": async () =>
        jsonResponse([sponsorPayload({ estado: "ACTIVO" })]),
    });

    const { result } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-estado-ok", posicao: "TOPO" } }
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.estado).toBe("ACTIVO");
  });

  it("não devolve patrocinador de outra posição", async () => {
    routeByJogoId({
      "hook-posicao": async () =>
        jsonResponse([sponsorPayload({ posicao: "RODAPE" })]),
    });

    const { result } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-posicao", posicao: "TOPO" } }
    );

    await waitFor(() => expect(callsFor("hook-posicao")).toBe(1));
    await act(async () => undefined);
    expect(result.current).toBeNull();
  });

  it("posição ALL corresponde a qualquer posição pedida", async () => {
    routeByJogoId({
      "hook-all": async () =>
        jsonResponse([sponsorPayload({ posicao: "ALL" })]),
    });

    const { result } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-all", posicao: "LATERAL" } }
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.posicao).toBe("ALL");
  });

  it("reutiliza a cache para o mesmo jogoId sem refazer o pedido", async () => {
    routeByJogoId({
      "hook-cache": async () => jsonResponse([sponsorPayload()]),
    });

    const first = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-cache", posicao: "TOPO" } }
    );
    await waitFor(() => expect(first.result.current).not.toBeNull());
    first.unmount();

    const second = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-cache", posicao: "TOPO" } }
    );
    await waitFor(() => expect(second.result.current).not.toBeNull());

    expect(callsFor("hook-cache")).toBe(1);
  });

  it("não devolve o patrocinador do jogo anterior ao trocar de jogoId", async () => {
    routeByJogoId({
      "hook-jogo-a": async () =>
        jsonResponse([sponsorPayload({ nome: "Patrocinador A" })]),
      "hook-jogo-b": async () =>
        jsonResponse([sponsorPayload({ nome: "Patrocinador B" })]),
    });

    const { result, rerender } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-jogo-a", posicao: "TOPO" } }
    );
    await waitFor(() => expect(result.current?.nome).toBe("Patrocinador A"));

    rerender({ jogoId: "hook-jogo-b", posicao: "TOPO" });
    expect(result.current).toBeNull();

    await waitFor(() => expect(result.current?.nome).toBe("Patrocinador B"));
  });

  it("não devolve patrocinador de outra posição ao trocar de posição", async () => {
    routeByJogoId({
      "hook-troca-posicao": async () =>
        jsonResponse([
          sponsorPayload({ nome: "Topo", posicao: "TOPO" }),
          sponsorPayload({ nome: "Lateral", posicao: "LATERAL" }),
        ]),
    });

    const { result, rerender } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      {
        initialProps: {
          jogoId: "hook-troca-posicao",
          posicao: "TOPO",
        },
      }
    );
    await waitFor(() => expect(result.current?.nome).toBe("Topo"));

    rerender({ jogoId: "hook-troca-posicao", posicao: "LATERAL" });
    expect(result.current).toBeNull();

    await waitFor(() => expect(result.current?.nome).toBe("Lateral"));
    expect(callsFor("hook-troca-posicao")).toBe(1);
  });

  it("falha de rede não deixa dados em cache (recuperação na remontagem)", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const first = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-falha", posicao: "TOPO" } }
    );
    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(first.result.current).toBeNull();
    first.unmount();

    fetchMock.mockResolvedValueOnce(jsonResponse([sponsorPayload()]));
    const second = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-falha", posicao: "TOPO" } }
    );
    await waitFor(() => expect(second.result.current).not.toBeNull());

    expect(callsFor("hook-falha")).toBe(2);
  });

  it("resposta HTTP de erro não é aceite nem fica em cache", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    routeByJogoId({
      "hook-http500": async () => jsonResponse({ error: "boom" }, 500),
    });

    const first = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-http500", posicao: "TOPO" } }
    );
    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(first.result.current).toBeNull();
    first.unmount();

    routeByJogoId({
      "hook-http500": async () => jsonResponse([sponsorPayload()]),
    });
    const second = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-http500", posicao: "TOPO" } }
    );
    await waitFor(() => expect(second.result.current).not.toBeNull());

    expect(callsFor("hook-http500")).toBe(2);
  });

  it("jogoId null devolve null sem chamar a API", async () => {
    const { result } = renderHook(() =>
      useSponsor(null, "TOPO" as Exclude<SponsorPosition, "ALL">)
    );

    await act(async () => undefined);
    expect(result.current).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });


  it("ignora uma resposta atrasada do jogo anterior quando as respostas chegam fora de ordem", async () => {
    let resolveA: ((response: Response) => void) | undefined;
    let resolveB: ((response: Response) => void) | undefined;

    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/jogos/hook-race-a/patrocinio")) {
        return new Promise<Response>((resolve) => {
          resolveA = resolve;
        });
      }
      if (url.includes("/jogos/hook-race-b/patrocinio")) {
        return new Promise<Response>((resolve) => {
          resolveB = resolve;
        });
      }
      throw new Error(`URL inesperado: ${url}`);
    });

    const { result, rerender } = renderHook(
      (props: HookProps) => useSponsor(props.jogoId, props.posicao),
      { initialProps: { jogoId: "hook-race-a", posicao: "TOPO" } }
    );

    await waitFor(() => expect(resolveA).toBeTypeOf("function"));
    rerender({ jogoId: "hook-race-b", posicao: "TOPO" });
    await waitFor(() => expect(resolveB).toBeTypeOf("function"));

    await act(async () => {
      resolveB?.(jsonResponse([sponsorPayload({ nome: "Patrocinador B" })]));
    });
    await waitFor(() =>
      expect(result.current?.nome).toBe("Patrocinador B")
    );

    await act(async () => {
      resolveA?.(jsonResponse([sponsorPayload({ nome: "Patrocinador A" })]));
    });

    expect(result.current?.nome).toBe("Patrocinador B");
  });


  it("mantém a cache partilhada válida quando um consumidor desmonta antes da resposta", async () => {
    let resolveResponse: ((response: Response) => void) | undefined;
    fetchMock.mockImplementation(() =>
      new Promise<Response>((resolve) => {
        resolveResponse = resolve;
      })
    );

    const first = renderHook(() => useSponsor("hook-unmount", "TOPO"));
    await waitFor(() => expect(resolveResponse).toBeTypeOf("function"));
    first.unmount();

    const second = renderHook(() => useSponsor("hook-unmount", "TOPO"));
    await act(async () => {
      resolveResponse?.(jsonResponse([sponsorPayload({ nome: "Cache partilhada" })]));
    });

    await waitFor(() =>
      expect(second.result.current?.nome).toBe("Cache partilhada")
    );
    expect(callsFor("hook-unmount")).toBe(1);
  });
});
