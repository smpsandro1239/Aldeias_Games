import { describe, expect, it } from "vitest";
import { calculateFeeCents } from "../calculate-fee";

describe("calculateFeeCents", () => {
  it("aplica 15% por defeito", () => {
    expect(calculateFeeCents({ valorPagoCents: 10000, feePercentagem: 15, feeMinimoCents: 1000 })).toBe(1500);
  });
  it("suporta percentagem configurada de 20%", () => {
    expect(calculateFeeCents({ valorPagoCents: 10000, feePercentagem: 20, feeMinimoCents: 1000 })).toBe(2000);
  });
  it("aplica o mínimo quando a percentagem é inferior", () => {
    expect(calculateFeeCents({ valorPagoCents: 2000, feePercentagem: 15, feeMinimoCents: 1000 })).toBe(1000);
  });
  it("não cobra fee para valor zero", () => {
    expect(calculateFeeCents({ valorPagoCents: 0, feePercentagem: 15, feeMinimoCents: 1000 })).toBe(0);
  });
  it("rejeita valor negativo", () => {
    expect(() => calculateFeeCents({ valorPagoCents: -1, feePercentagem: 15, feeMinimoCents: 1000 })).toThrow(RangeError);
  });
  it("rejeita valor que não seja inteiro em cêntimos", () => {
    expect(() => calculateFeeCents({ valorPagoCents: 10.5, feePercentagem: 15, feeMinimoCents: 1000 })).toThrow(TypeError);
  });
  it("arredonda a fee ao cêntimo mais próximo", () => {
    expect(calculateFeeCents({ valorPagoCents: 101, feePercentagem: 15, feeMinimoCents: 0 })).toBe(15);
  });
  it("permite percentagem zero quando o mínimo também é zero", () => {
    expect(calculateFeeCents({ valorPagoCents: 5000, feePercentagem: 0, feeMinimoCents: 0 })).toBe(0);
  });
  it("rejeita percentagem fora do intervalo permitido", () => {
    expect(() => calculateFeeCents({ valorPagoCents: 5000, feePercentagem: 101, feeMinimoCents: 0 })).toThrow(RangeError);
  });
  it("não cobra fee superior ao valor do patrocínio", () => {
    expect(calculateFeeCents({ valorPagoCents: 500, feePercentagem: 100, feeMinimoCents: 1000 })).toBe(500);
  });
});
