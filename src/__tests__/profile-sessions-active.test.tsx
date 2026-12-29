import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  useRouter: vi.fn(() => ({ push: vi.fn(), replace: vi.fn() })),
}));

vi.mock("@/lib/api-client", () => ({
  apiRequest: mocks.apiRequest,
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: mocks.useRouter,
}));

import { ProfileSessionsActive } from "@/components/profile-sessions-active";

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const CURRENT_SESSION = {
  id: "rt-1",
  device: "Chrome em Windows",
  ip: "127.0.0.1",
  createdAt: "2026-12-28T10:00:00.000Z",
  lastUsedAt: "2026-12-28T11:00:00.000Z",
  current: true,
};

const OTHER_SESSION = {
  id: "rt-2",
  device: "Safari em iOS",
  ip: "10.0.0.5",
  createdAt: "2026-12-28T09:00:00.000Z",
  lastUsedAt: null,
  current: false,
};

describe("ProfileSessionsActive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("carrega sessões do GET /api/auth/sessions", async () => {
    mocks.apiRequest.mockResolvedValueOnce(
      jsonResponse(200, [CURRENT_SESSION, OTHER_SESSION])
    );

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(screen.getByText("Sessões ativas")).toBeInTheDocument()
    );
    expect(mocks.apiRequest).toHaveBeenCalledWith("/api/auth/sessions");
    expect(screen.getByText("Chrome em Windows")).toBeInTheDocument();
    expect(screen.getByText("Safari em iOS")).toBeInTheDocument();
    expect(screen.getByText("IP: 127.0.0.1")).toBeInTheDocument();
    expect(screen.getByText("IP: 10.0.0.5")).toBeInTheDocument();
  });

  it("mostra badge 'Esta sessão' na atual e botões Terminar nas outras", async () => {
    mocks.apiRequest.mockResolvedValueOnce(
      jsonResponse(200, [CURRENT_SESSION, OTHER_SESSION])
    );

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(screen.getByText("Sessões ativas")).toBeInTheDocument()
    );

    expect(screen.getByText("Esta sessão")).toBeInTheDocument();
    // "Terminar" individual + "Terminar todas as outras"
    const botoes = screen.getAllByRole("button", { name: /terminar/i });
    expect(botoes).toHaveLength(2);
  });

  it("sem outras sessões → sem botões de terminar", async () => {
    mocks.apiRequest.mockResolvedValueOnce(jsonResponse(200, [CURRENT_SESSION]));

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(screen.getByText("Esta sessão")).toBeInTheDocument()
    );
    expect(screen.queryByRole("button", { name: /terminar/i })).toBeNull();
  });

  it("mostra 'Último uso: Nunca' quando lastUsedAt é null", async () => {
    mocks.apiRequest.mockResolvedValueOnce(
      jsonResponse(200, [
        { ...CURRENT_SESSION, lastUsedAt: null },
      ])
    );

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(screen.getByText(/Último uso: Nunca/)).toBeInTheDocument()
    );
  });

  it("termina sessão individual após confirmação e remove-a da lista", async () => {
    mocks.apiRequest
      .mockResolvedValueOnce(jsonResponse(200, [CURRENT_SESSION, OTHER_SESSION]))
      .mockResolvedValueOnce(jsonResponse(204, null));

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(screen.getByText("Safari em iOS")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole("button", { name: "Terminar" }));

    await waitFor(() =>
      expect(mocks.apiRequest).toHaveBeenLastCalledWith("/api/auth/sessions/rt-2", {
        method: "DELETE",
      })
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Sessão terminada");
    await waitFor(() =>
      expect(screen.queryByText("Safari em iOS")).not.toBeInTheDocument()
    );
    expect(screen.getByText("Chrome em Windows")).toBeInTheDocument();
  });

  it("não termina a sessão quando o utilizador cancela a confirmação", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    mocks.apiRequest.mockResolvedValueOnce(
      jsonResponse(200, [CURRENT_SESSION, OTHER_SESSION])
    );

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(screen.getByText("Safari em iOS")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole("button", { name: "Terminar" }));

    expect(mocks.apiRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Safari em iOS")).toBeInTheDocument();
  });

  it("termina todas as outras sessões com DELETE /api/auth/sessions", async () => {
    mocks.apiRequest
      .mockResolvedValueOnce(jsonResponse(200, [CURRENT_SESSION, OTHER_SESSION]))
      .mockResolvedValueOnce(jsonResponse(204, null));

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(screen.getByText("Safari em iOS")).toBeInTheDocument()
    );

    fireEvent.click(
      screen.getByRole("button", { name: /terminar todas as outras/i })
    );

    await waitFor(() =>
      expect(mocks.apiRequest).toHaveBeenLastCalledWith("/api/auth/sessions", {
        method: "DELETE",
      })
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Todas as outras sessões foram terminadas"
    );
    await waitFor(() =>
      expect(screen.queryByText("Safari em iOS")).not.toBeInTheDocument()
    );
    expect(screen.getByText("Esta sessão")).toBeInTheDocument();
  });

  it("mostra erro quando o DELETE individual falha", async () => {
    mocks.apiRequest
      .mockResolvedValueOnce(jsonResponse(200, [CURRENT_SESSION, OTHER_SESSION]))
      .mockResolvedValueOnce(jsonResponse(400, { error: "Sessão já terminada" }));

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(screen.getByText("Safari em iOS")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole("button", { name: "Terminar" }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Sessão já terminada")
    );
    expect(screen.getByText("Safari em iOS")).toBeInTheDocument();
  });

  it("mostra estado vazio quando não há sessões", async () => {
    mocks.apiRequest.mockResolvedValueOnce(jsonResponse(200, []));

    render(<ProfileSessionsActive />);

    await waitFor(() =>
      expect(
        screen.getByText("Nenhuma sessão ativa encontrada")
      ).toBeInTheDocument()
    );
  });
});