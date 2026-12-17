import type { MoneyScanField } from "./scanner-core";

/**
 * Lista nominal e única dos 22 campos da fase 1bc.
 * Manter alinhada com docs/audit/INVENTARIO-MOVIMENTOS-FINANCEIROS.md.
 */
export const MONEY_SCAN_FIELDS = [
  { model: "user", field: "saldo", nullable: false },
  { model: "user", field: "comissaoTotal", nullable: false },
  { model: "transacao", field: "valor", nullable: false },
  { model: "vendedorCashbox", field: "saldo", nullable: false },
  { model: "vendedorCashboxTransaction", field: "valor", nullable: false },
  { model: "vault", field: "saldo", nullable: false },
  { model: "vaultTransaction", field: "valor", nullable: false },
  { model: "participacao", field: "valorPago", nullable: false },
  { model: "jogo", field: "preco", nullable: false },
  { model: "pedidoDepositoCofre", field: "valor", nullable: false },
  { model: "comissao", field: "bonusMeta", nullable: true },
  { model: "jogo", field: "custoQuadrado", nullable: true },
  { model: "jogo", field: "valorPremioVaca", nullable: true },
  { model: "jogo", field: "custoPremioDinheiro", nullable: true },
  { model: "jogo", field: "valorCompraVaca", nullable: true },
  { model: "premio", field: "valorDinheiroAlternative", nullable: true },
  { model: "venda", field: "valor", nullable: false },
  { model: "venda", field: "comissao", nullable: false },
  { model: "pedidoCarregamento", field: "valor", nullable: false },
  { model: "entregaSaldo", field: "valor", nullable: false },
  { model: "grelhaEuromilhoes", field: "premioValor", nullable: true },
  { model: "plano", field: "precoMensal", nullable: false },
] as const satisfies readonly MoneyScanField[];
