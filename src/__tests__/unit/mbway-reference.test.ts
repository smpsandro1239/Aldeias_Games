import { describe, expect, it } from "vitest";
import { generateMbwayReference } from "@/lib/mbway";

describe("generateMbwayReference", () => {
  it("gera referências alfanuméricas com entropia aleatória suficiente", () => {
    const references = Array.from({ length: 250 }, () => generateMbwayReference());

    expect(references.every((reference) => /^AG[A-Z0-9]+[A-F0-9]{12}$/.test(reference))).toBe(true);
    expect(new Set(references).size).toBe(references.length);
  });
});
