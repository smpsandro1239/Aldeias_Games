import { describe, expect, it } from "vitest";
import {
  calcularRentabilidade,
  incumpreLucroMinimo,
  LUCRO_MINIMO_PERCENT_REQUERIDO,
  TIPOS_COM_LUCRO_MINIMO,
} from "../rentabilidade";

describe("calcularRentabilidade", () => {
  it("raspadinha: margem a partir de percentagens de prémio", () => {
    const r = calcularRentabilidade("raspadinha", {
      precoCents: 200,
      stockInicial: 100,
      premios: [
        { percentagem: 10, valorDinheiroAlternativeCents: 500 },
        { percentagem: 5, valorDinheiroAlternativeCents: 1000 },
      ],
    });
    // receita 200; custo médio 0.5+0.5=1 por bilhete → lucro 100 → 50%
    expect(r.receitaEsperada).toBe(200);
    expect(r.custoMedioPrevisto).toBe(1);
    expect(r.lucroLiquidoPrevisto).toBe(100);
    expect(r.lucroMinimoPercent).toBe(50);
    expect(r.percentagemTotalPremios).toBe(15);
  });

  it("rifa: prémios a valor fixo", () => {
    const r = calcularRentabilidade("rifa", {
      precoCents: 500,
      stockInicial: 20,
      premios: [
        { valorDinheiroAlternativeCents: 3000 },
        { valorDinheiroAlternativeCents: 2000 },
      ],
    });
    expect(r.receitaEsperada).toBe(100);
    expect(r.lucroLiquidoPrevisto).toBe(50);
    expect(r.lucroMinimoPercent).toBe(50);
  });

  it("poio_da_vaca: receita = quadrados × custo; custo = valorCompraVaca", () => {
    const r = calcularRentabilidade("poio_da_vaca", {
      dimensoesCampo: JSON.stringify({ x: 10, y: 10 }),
      custoQuadradoCents: 100,
      valorCompraVacaCents: 4000,
    });
    expect(r.receitaEsperada).toBe(100);
    expect(r.lucroLiquidoPrevisto).toBe(60);
    expect(r.lucroMinimoPercent).toBe(60);
  });

  it("receita zero → lucroMinimoPercent 0", () => {
    const r = calcularRentabilidade("rifa", { precoCents: 0, stockInicial: 10, premios: [] });
    expect(r.lucroMinimoPercent).toBe(0);
  });
});

describe("incumpreLucroMinimo", () => {
  it("só aplica a tipos com margem mínima", () => {
    expect(TIPOS_COM_LUCRO_MINIMO).toContain("raspadinha");
    expect(TIPOS_COM_LUCRO_MINIMO).toContain("poio_da_vaca");
    expect(incumpreLucroMinimo("rifa", { lucroMinimoPercent: 10 })).toBe(false);
  });

  it("falha abaixo do limiar de 50%", () => {
    expect(
      incumpreLucroMinimo("raspadinha", {
        lucroMinimoPercent: LUCRO_MINIMO_PERCENT_REQUERIDO - 0.01,
      }),
    ).toBe(true);
    expect(
      incumpreLucroMinimo("poio_da_vaca", {
        lucroMinimoPercent: LUCRO_MINIMO_PERCENT_REQUERIDO,
      }),
    ).toBe(false);
  });
});
