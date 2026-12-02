import { describe, expect, it } from "vitest";
import { isConfirmedPosSale } from "@/features/vendedor/pos-result";

describe("POS — confirmação explícita da venda", () => {
  it("só considera concluída uma resposta com success === true", () => {
    expect(isConfirmedPosSale({ success: true })).toBe(true);
    expect(isConfirmedPosSale({ success: false })).toBe(false);
    expect(isConfirmedPosSale({})).toBe(false);
    expect(isConfirmedPosSale(undefined)).toBe(false);
    expect(isConfirmedPosSale(null)).toBe(false);
    expect(isConfirmedPosSale({ success: "true" })).toBe(false);
  });
});
