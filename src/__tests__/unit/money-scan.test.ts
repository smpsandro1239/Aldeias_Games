import { describe, expect, it } from "vitest";
import { MONEY_SCAN_FIELDS } from "../../../scripts/refactor-money/money-fields";
import {
  createMoneyScanReport,
  inspectMoneyValue,
} from "../../../scripts/refactor-money/scanner-core";

describe("scanner financeiro 1bc — classificação read-only", () => {
  it("conta valores exactos e calcula os limites em cêntimos", () => {
    const report = createMoneyScanReport({
      model: "user",
      field: "saldo",
      nullable: false,
    });

    inspectMoneyValue(report, "u1", 12.34);
    inspectMoneyValue(report, "u2", "0.01");
    inspectMoneyValue(report, "u3", -2.5);

    expect(report.totalRows).toBe(3);
    expect(report.convertible).toBe(3);
    expect(report.invalidValues).toBe(0);
    expect(report.minCents).toBe("-250");
    expect(report.maxCents).toBe("1234");
  });

  it("preserva NULL em campos opcionais sem o contar como inválido", () => {
    const report = createMoneyScanReport({
      model: "jogo",
      field: "custoQuadrado",
      nullable: true,
    });

    inspectMoneyValue(report, "j1", null);

    expect(report.totalRows).toBe(1);
    expect(report.nullValues).toBe(1);
    expect(report.convertible).toBe(0);
    expect(report.invalidValues).toBe(0);
  });

  it("rejeita NULL em campos obrigatórios", () => {
    const report = createMoneyScanReport({
      model: "user",
      field: "saldo",
      nullable: false,
    });

    inspectMoneyValue(report, "u-null", null);

    expect(report.invalidValues).toBe(1);
    expect(report.errorsByCode.NULL_NOT_ALLOWED).toBe(1);
    expect(report.sampleIdsByCode.NULL_NOT_ALLOWED).toEqual(["u-null"]);
  });

  it("não arredonda fracções de cêntimo e limita amostras de IDs", () => {
    const report = createMoneyScanReport({
      model: "participacao",
      field: "valorPago",
      nullable: false,
    });

    for (let index = 0; index < 12; index += 1) {
      inspectMoneyValue(report, `p-${index}`, "1.005");
    }

    expect(report.invalidValues).toBe(12);
    expect(report.errorsByCode.SCALE_EXCEEDED).toBe(12);
    expect(report.sampleIdsByCode.SCALE_EXCEEDED).toHaveLength(10);
  });

  it("sinaliza overflow do INTEGER PostgreSQL sem o converter em valor válido", () => {
    const report = createMoneyScanReport({
      model: "plano",
      field: "precoMensal",
      nullable: false,
    });

    inspectMoneyValue(report, "plan-ok", "21474836.47");
    inspectMoneyValue(report, "plan-over", "21474836.48");
    inspectMoneyValue(report, "plan-under", "-21474836.49");

    expect(report.convertible).toBe(1);
    expect(report.int32Overflow).toBe(2);
    expect(report.errorsByCode.INT32_OVERFLOW).toBe(2);
    expect(report.invalidValues).toBe(2);
  });
});


describe("inventário nominal da fase 1bc", () => {
  it("mantém exactamente 22 campos sem pares modelo/campo duplicados", () => {
    const keys = MONEY_SCAN_FIELDS.map(({ model, field }) => `${model}.${field}`);

    expect(MONEY_SCAN_FIELDS).toHaveLength(22);
    expect(new Set(keys).size).toBe(22);
    expect(keys).toEqual([
      "user.saldo",
      "user.comissaoTotal",
      "transacao.valor",
      "vendedorCashbox.saldo",
      "vendedorCashboxTransaction.valor",
      "vault.saldo",
      "vaultTransaction.valor",
      "participacao.valorPago",
      "jogo.preco",
      "pedidoDepositoCofre.valor",
      "comissao.bonusMeta",
      "jogo.custoQuadrado",
      "jogo.valorPremioVaca",
      "jogo.custoPremioDinheiro",
      "jogo.valorCompraVaca",
      "premio.valorDinheiroAlternative",
      "venda.valor",
      "venda.comissao",
      "pedidoCarregamento.valor",
      "entregaSaldo.valor",
      "grelhaEuromilhoes.premioValor",
      "plano.precoMensal",
    ]);
  });
});
