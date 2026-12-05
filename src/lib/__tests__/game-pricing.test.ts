import { describe, expect, it } from "vitest";
import { getPrecoEfetivo, syncPoioPrecoFields } from "../game-pricing";

describe("getPrecoEfetivo", () => {
  it("poio usa custoQuadrado quando positivo", () => {
    expect(
      getPrecoEfetivo({ tipo: "poio_da_vaca", preco: 9, custoQuadrado: 1.5 }),
    ).toBe(1.5);
  });

  it("poio faz fallback para preco se custoQuadrado inválido", () => {
    expect(
      getPrecoEfetivo({ tipo: "poio_da_vaca", preco: 2, custoQuadrado: 0 }),
    ).toBe(2);
    expect(
      getPrecoEfetivo({ tipo: "poio_da_vaca", preco: 2, custoQuadrado: null }),
    ).toBe(2);
    expect(
      getPrecoEfetivo({ tipo: "poio_da_vaca", preco: 2, custoQuadrado: -1 }),
    ).toBe(2);
  });

  it("outros tipos usam preco", () => {
    expect(getPrecoEfetivo({ tipo: "rifa", preco: 3 })).toBe(3);
    expect(getPrecoEfetivo({ tipo: "raspadinha", preco: null })).toBe(0);
  });
});

describe("syncPoioPrecoFields", () => {
  it("prefere custoQuadrado positivo", () => {
    expect(syncPoioPrecoFields({ preco: 5, custoQuadrado: 1.2 })).toEqual({
      preco: 1.2,
      custoQuadrado: 1.2,
    });
  });

  it("usa preco quando custoQuadrado ausente ou ≤ 0", () => {
    expect(syncPoioPrecoFields({ preco: 2 })).toEqual({
      preco: 2,
      custoQuadrado: 2,
    });
    expect(syncPoioPrecoFields({ preco: 3, custoQuadrado: 0 })).toEqual({
      preco: 3,
      custoQuadrado: 3,
    });
  });

  it("zero quando ambos inválidos", () => {
    expect(syncPoioPrecoFields({})).toEqual({ preco: 0, custoQuadrado: 0 });
  });
});
