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

import { ProfilePasswordChange } from "@/components/profile-password-change";

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const VALID_CURRENT = "AtualPassword!123";
const VALID_NEW = "NovaPassword!456";

function openAndFill(current: string, next: string, confirm: string) {
  fireEvent.click(screen.getByRole("button", { name: "Alterar palavra-passe" }));
  fireEvent.change(screen.getByLabelText("Palavra-passe atual"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("Confirmar nova palavra-passe"), { target: { value: confirm } });
}

describe("ProfilePasswordChange", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("só mostra o formulário depois de clicar em alterar", () => {
    render(<ProfilePasswordChange />);

    expect(screen.queryByLabelText("Palavra-passe atual")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Alterar palavra-passe" }));

    expect(screen.getByLabelText("Palavra-passe atual")).toBeInTheDocument();
    expect(screen.getByLabelText("Nova palavra-passe")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirmar nova palavra-passe")).toBeInTheDocument();
  });

  it("mostra erros de preenchimento obrigatório sem chamar a API", () => {
    render(<ProfilePasswordChange />);
    fireEvent.click(screen.getByRole("button", { name: "Alterar palavra-passe" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));

    expect(screen.getByText("A palavra-passe atual é obrigatória")).toBeInTheDocument();
    expect(screen.getByText("A nova palavra-passe é obrigatória")).toBeInTheDocument();
    expect(screen.getByText("Confirme a nova palavra-passe")).toBeInTheDocument();
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });

  it("valida a nova password com o schema partilhado e a confirmação", () => {
    render(<ProfilePasswordChange />);
    openAndFill(VALID_CURRENT, "curta", "outra");

    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));

    expect(screen.getByText("Password deve ter pelo menos 12 caracteres")).toBeInTheDocument();
    expect(screen.getByText("As palavras-passe não coincidem")).toBeInTheDocument();
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });

  it("rejeita nova password igual à atual", () => {
    render(<ProfilePasswordChange />);
    openAndFill(VALID_NEW, VALID_NEW, VALID_NEW);

    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));

    expect(screen.getByText("A nova palavra-passe deve ser diferente da atual")).toBeInTheDocument();
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });

  it("alterna a visibilidade das palavras-passe", () => {
    render(<ProfilePasswordChange />);
    fireEvent.click(screen.getByRole("button", { name: "Alterar palavra-passe" }));

    const currentInput = screen.getByLabelText("Palavra-passe atual");
    expect(currentInput).toHaveAttribute("type", "password");

    fireEvent.click(screen.getByRole("button", { name: "Mostrar palavras-passe" }));
    expect(currentInput).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("Nova palavra-passe")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("Confirmar nova palavra-passe")).toHaveAttribute("type", "text");

    fireEvent.click(screen.getByRole("button", { name: "Ocultar palavras-passe" }));
    expect(currentInput).toHaveAttribute("type", "password");
  });

  it("envia o pedido correto e fecha o formulário após sucesso", async () => {
    mocks.apiRequest.mockResolvedValueOnce(jsonResponse(200, { success: true, message: "Password alterada com sucesso" }));
    render(<ProfilePasswordChange />);
    openAndFill(VALID_CURRENT, VALID_NEW, VALID_NEW);

    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));

    await waitFor(() => {
      expect(mocks.apiRequest).toHaveBeenCalledWith("/api/users/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passwordAtual: VALID_CURRENT, novaPassword: VALID_NEW }),
      });
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Password alterada com sucesso");
    await waitFor(() => {
      expect(screen.queryByLabelText("Palavra-passe atual")).toBeNull();
    });
    expect(screen.getByRole("button", { name: "Alterar palavra-passe" })).toBeInTheDocument();
  });

  it("mostra erro de password atual no campo e mantém o formulário aberto", async () => {
    mocks.apiRequest.mockResolvedValueOnce(jsonResponse(400, { error: "Password atual está incorreta" }));
    render(<ProfilePasswordChange />);
    openAndFill(VALID_CURRENT, VALID_NEW, VALID_NEW);

    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));

    await waitFor(() => {
      expect(screen.getByText("Password atual está incorreta")).toBeInTheDocument();
    });
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Palavra-passe atual")).toBeInTheDocument();
  });

  it("mostra toast de erro para falhas genéricas da API", async () => {
    mocks.apiRequest.mockResolvedValueOnce(jsonResponse(500, { error: "Erro interno do servidor" }));
    render(<ProfilePasswordChange />);
    openAndFill(VALID_CURRENT, VALID_NEW, VALID_NEW);

    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith("Erro interno do servidor");
    });
    expect(screen.getByLabelText("Palavra-passe atual")).toBeInTheDocument();
  });

  it("mostra toast de erro em falha de rede", async () => {
    mocks.apiRequest.mockRejectedValueOnce(new Error("network"));
    render(<ProfilePasswordChange />);
    openAndFill(VALID_CURRENT, VALID_NEW, VALID_NEW);

    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith("Erro ao alterar palavra-passe");
    });
  });

  it("cancelar fecha e limpa o formulário", () => {
    render(<ProfilePasswordChange />);
    openAndFill(VALID_CURRENT, VALID_NEW, VALID_NEW);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText("Palavra-passe atual")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Alterar palavra-passe" }));
    expect(screen.getByLabelText("Palavra-passe atual")).toHaveValue("");
    expect(screen.getByLabelText("Nova palavra-passe")).toHaveValue("");
    expect(screen.getByLabelText("Confirmar nova palavra-passe")).toHaveValue("");
  });
});
