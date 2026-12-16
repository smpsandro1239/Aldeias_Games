import { describe, expect, it } from "vitest";
import {
  computeCommitHash,
  computeFinalHash,
  hashClientSeed,
  hashToIndex,
  isValidSha256Hash,
} from "../lottery-utils";

describe("lottery-utils", () => {
  it("isValidSha256Hash aceita 64 hex e rejeita lixo", () => {
    expect(isValidSha256Hash("a".repeat(64))).toBe(true);
    expect(isValidSha256Hash("A".repeat(64))).toBe(true);
    expect(isValidSha256Hash("g".repeat(64))).toBe(false);
    expect(isValidSha256Hash("abc")).toBe(false);
  });

  it("hashClientSeed é determinístico e distinto da seed em claro", () => {
    const a = hashClientSeed("seed-1");
    const b = hashClientSeed("seed-1");
    const c = hashClientSeed("seed-2");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(isValidSha256Hash(a)).toBe(true);
    expect(a).not.toBe("seed-1");
  });

  it("computeCommitHash muda com salt, jogo ou timestamp", () => {
    const base = computeCommitHash("s", "salt", "jogo", "2026-01-01T00:00:00.000Z", null);
    const otherSalt = computeCommitHash("s", "salt2", "jogo", "2026-01-01T00:00:00.000Z", null);
    const otherJogo = computeCommitHash("s", "salt", "jogo2", "2026-01-01T00:00:00.000Z", null);
    expect(base).not.toBe(otherSalt);
    expect(base).not.toBe(otherJogo);
    expect(isValidSha256Hash(base)).toBe(true);
  });

  it("computeFinalHash combina server + client seed", () => {
    const h = computeFinalHash("server", "client");
    expect(isValidSha256Hash(h)).toBe(true);
    expect(h).not.toBe(computeFinalHash("server", "other"));
  });

  it("hashToIndex devolve valor em [0, max)", () => {
    const hash = "0".repeat(63) + "f"; // pequeno
    const idx = hashToIndex(hash, 10);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThan(10);
  });

  it("hashToIndex rejeita hash inválido e max inválido", () => {
    expect(() => hashToIndex("abc", 10)).toThrow();
    expect(() => hashToIndex("a".repeat(64), 0)).toThrow(RangeError);
  });
});
