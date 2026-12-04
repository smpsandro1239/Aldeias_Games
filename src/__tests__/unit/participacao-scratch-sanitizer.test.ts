import { describe, expect, it } from "vitest";
import { sanitizeScratchParticipation } from "@/app/api/participacoes/_lib/security";

describe("sanitizeScratchParticipation", () => {
  it("remove grid, seed e resultado de raspadinha ainda não revelada", () => {
    const participation = {
      id: "scratch-1",
      revelado: false,
      ganhador: true,
      premioEntregue: false,
      seedRaspe: "secret-seed",
      resultadoRaspe: "Prémio secreto",
      dadosVerificacao: JSON.stringify({ seed: "secret-seed" }),
      dadosParticipacao: JSON.stringify({
        grid: [{ nome: "Prémio secreto" }],
        hasWin: true,
        winningPrize: { nome: "Prémio secreto" },
        uniqueSalt: "secret-salt",
        generatedAt: "2026-12-04T00:00:00.000Z",
        publicLabel: "Raspadinha",
      }),
      jogo: { tipo: "raspadinha" },
    };

    const sanitized = sanitizeScratchParticipation(participation);
    const safeData = JSON.parse(sanitized.dadosParticipacao as string);

    expect(sanitized.seedRaspe).toBeNull();
    expect(sanitized.resultadoRaspe).toBeNull();
    expect(sanitized.dadosVerificacao).toBeNull();
    expect(sanitized.ganhador).toBe(false);
    expect(sanitized.grid).toBeNull();
    expect(sanitized.hasWin).toBe(false);
    expect(safeData).toEqual({ publicLabel: "Raspadinha" });
    expect(JSON.stringify(sanitized)).not.toContain("secret-seed");
    expect(JSON.stringify(sanitized)).not.toContain("Prémio secreto");
  });

  it("preserva o resultado depois da revelação", () => {
    const participation = {
      id: "scratch-2",
      revelado: true,
      ganhador: true,
      seedRaspe: "seed",
      resultadoRaspe: "Prémio",
      dadosParticipacao: JSON.stringify({ grid: [{ nome: "Prémio" }], hasWin: true }),
      jogo: { tipo: "raspadinha" },
    };

    expect(sanitizeScratchParticipation(participation)).toBe(participation);
  });

  it("não altera participações de outros jogos", () => {
    const participation = {
      id: "rifa-1",
      revelado: false,
      ganhador: true,
      dadosParticipacao: JSON.stringify({ numeros: [7] }),
      jogo: { tipo: "rifa" },
    };

    expect(sanitizeScratchParticipation(participation)).toBe(participation);
  });
});
