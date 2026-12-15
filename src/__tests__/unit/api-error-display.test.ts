// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { extractFieldErrors } from "@/lib/api-error-display";

describe("api-error-display: extractFieldErrors", () => {
  it("mapeia issues Zod (details com path array) para campos amigáveis", () => {
    const errors = extractFieldErrors({
      error: "Dados inválidos",
      details: [
        { path: ["dadosCliente", "nome"], message: "Nome é obrigatório" },
        { path: ["dadosCliente", "telefone"], message: "Deve fornecer pelo menos um telefone ou email" },
        { path: ["dadosCliente", "email"], message: "Email inválido" },
      ],
    });

    expect(errors).toHaveLength(3);
    expect(errors[0]).toMatchObject({
      path: "dadosCliente.nome",
      campo: "Nome",
      mensagem: "Nome é obrigatório",
      inputId: "participacao-nome",
    });
    expect(errors[1]).toMatchObject({
      campo: "Telefone/Telemóvel",
      inputId: "participacao-telefone",
    });
    expect(errors[2]).toMatchObject({
      campo: "Email",
      inputId: "participacao-email",
    });
  });

  it("usa fieldErrors (path com pontos + mensagem) quando presente", () => {
    const errors = extractFieldErrors({
      error: "Dados inválidos",
      fieldErrors: [
        { path: "dadosCliente.nome", mensagem: "Nome é obrigatório" },
        { path: "quantidade", mensagem: "Quantidade inválida" },
      ],
    });

    expect(errors).toHaveLength(2);
    expect(errors[0].campo).toBe("Nome");
    expect(errors[0].inputId).toBe("participacao-nome");
    expect(errors[1].campo).toBe("Quantidade");
    expect(errors[1].inputId).toBeNull();
  });

  it("mapeia campos de topo (metodoPagamento, dadosParticipacao) sem input", () => {
    const errors = extractFieldErrors({
      fieldErrors: [
        { path: "metodoPagamento", mensagem: "Método inválido" },
        { path: "dadosParticipacao", mensagem: "Seleção inválida" },
        { path: "numerosSelecionados.0", mensagem: "Número fora do intervalo" },
      ],
    });

    expect(errors.map((e) => e.campo)).toEqual([
      "Método de pagamento",
      "Seleção do jogo",
      "Números selecionados",
    ]);
    expect(errors.every((e) => e.inputId === null)).toBe(true);
  });

  it("devolve [] para payloads sem erros de campo", () => {
    expect(extractFieldErrors(null)).toEqual([]);
    expect(extractFieldErrors(undefined)).toEqual([]);
    expect(extractFieldErrors("erro")).toEqual([]);
    expect(extractFieldErrors({ error: "Jogo não encontrado" })).toEqual([]);
    expect(extractFieldErrors({ details: { nome: ["obrigatório"] } })).toEqual([]);
  });

  it("ignora issues sem path nem mensagem", () => {
    const errors = extractFieldErrors({
      details: [{}, { path: [], message: "" }, { path: ["quantidade"], message: "Inválida" }],
    });
    expect(errors).toHaveLength(1);
    expect(errors[0].campo).toBe("Quantidade");
  });
});
