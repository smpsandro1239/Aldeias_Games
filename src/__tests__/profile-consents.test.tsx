import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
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

import { ProfileConsents } from "@/components/profile-consents";

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const MARKETING_ON = {
  tipo: "marketing",
  concedido: true,
  versaoTexto: "v1",
  data: "2026-12-28T12:00:00.000Z",
};

describe("ProfileConsents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mostra os três consentimentos e a nota legal com link para a política", async () => {
    mocks.apiRequest.mockResolvedValueOnce(jsonResponse(200, []));

    render(<ProfileConsents />);

    expect(await screen.findByText("Consentimentos")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Comunicações de marketing" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Comunicações do serviço" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Cookies analíticos" })).toBeInTheDocument();
    expect(
      screen.getByText(/Podes retirar o consentimento a qualquer momento\. Ver/)
    ).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Política de Privacidade" });
    expect(link).toHaveAttribute("href", "/privacidade");
  });

  it("carrega o estado do GET e reflete consentimentos concedidos", async () => {
    mocks.apiRequest.mockResolvedValueOnce(jsonResponse(200, [MARKETING_ON]));

    render(<ProfileConsents />);

    const marketing = screen.getByRole("switch", { name: "Comunicações de marketing" });
    await waitFor(() => expect(marketing).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByRole("switch", { name: "Comunicações do serviço" })).toHaveAttribute(
      "aria-checked",
      "false"
    );
    expect(mocks.apiRequest).toHaveBeenCalledWith("/api/consentimentos");
  });

  it("alterna otimisticamente e envia POST com tipo, concedido e versaoTexto", async () => {
    mocks.apiRequest
      .mockResolvedValueOnce(jsonResponse(200, [MARKETING_ON]))
      .mockResolvedValueOnce(
        jsonResponse(200, { ...MARKETING_ON, concedido: false })
      );

    render(<ProfileConsents />);

    const marketing = screen.getByRole("switch", { name: "Comunicações de marketing" });
    await waitFor(() => expect(marketing).toHaveAttribute("aria-checked", "true"));

    fireEvent.click(marketing);

    expect(marketing).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(mocks.apiRequest).toHaveBeenCalledTimes(2));
    expect(mocks.apiRequest).toHaveBeenLastCalledWith("/api/consentimentos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo: "marketing", concedido: false, versaoTexto: "v1" }),
    });
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalled());
    expect(marketing).toHaveAttribute("aria-checked", "false");
  });

  it("reverte o estado e mostra erro quando o POST falha", async () => {
    mocks.apiRequest
      .mockResolvedValueOnce(jsonResponse(200, [MARKETING_ON]))
      .mockResolvedValueOnce(jsonResponse(500, { error: "Erro interno do servidor" }));

    render(<ProfileConsents />);

    const marketing = screen.getByRole("switch", { name: "Comunicações de marketing" });
    await waitFor(() => expect(marketing).toHaveAttribute("aria-checked", "true"));

    fireEvent.click(marketing);

    expect(marketing).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Erro interno do servidor"));
    expect(marketing).toHaveAttribute("aria-checked", "true");
  });
});
