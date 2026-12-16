import { describe, expect, it } from "vitest";
import {
  CategoriaPatrocinador,
  CATEGORIAS_PERMITIDAS,
  CATEGORIAS_PROIBIDAS,
  isCategoriaPermitida,
} from "../categories";

describe("categorias de patrocinador", () => {
  it("classifica todas as categorias permitidas como permitidas", () => {
    for (const categoria of CATEGORIAS_PERMITIDAS) {
      expect(isCategoriaPermitida(categoria), categoria).toBe(true);
    }
  });
  it("classifica todas as categorias proibidas como não permitidas", () => {
    for (const categoria of CATEGORIAS_PROIBIDAS) {
      expect(isCategoriaPermitida(categoria), categoria).toBe(false);
    }
  });
  it("classifica todas as categorias do enum sem omissões nem duplicados", () => {
    const values = Object.values(CategoriaPatrocinador);
    expect(new Set(values).size).toBe(values.length);
    expect(CATEGORIAS_PERMITIDAS.length + CATEGORIAS_PROIBIDAS.length).toBe(values.length);
    expect([...CATEGORIAS_PERMITIDAS, ...CATEGORIAS_PROIBIDAS].sort()).toEqual([...values].sort());
  });
  it("rejeita valores desconhecidos e tipos não-string", () => {
    expect(isCategoriaPermitida("CATEGORIA_INEXISTENTE")).toBe(false);
    expect(isCategoriaPermitida(null)).toBe(false);
    expect(isCategoriaPermitida(123)).toBe(false);
  });
});
