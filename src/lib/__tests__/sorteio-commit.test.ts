import { describe, expect, it } from "vitest";
import { buildPreSaleCommit, shouldPreCommitOnCreate } from "../sorteio-commit";
import { isValidSha256Hash } from "../lottery-utils";

describe("shouldPreCommitOnCreate", () => {
  it("activa para rifa/tombola/poio em modo app", () => {
    expect(shouldPreCommitOnCreate("rifa", "app")).toBe(true);
    expect(shouldPreCommitOnCreate("tombola")).toBe(true);
    expect(shouldPreCommitOnCreate("poio_da_vaca", "app")).toBe(true);
  });

  it("não activa para raspadinha, euromilhões ou modo manual", () => {
    expect(shouldPreCommitOnCreate("raspadinha", "app")).toBe(false);
    expect(shouldPreCommitOnCreate("euromilhoes", "app")).toBe(false);
    expect(shouldPreCommitOnCreate("rifa", "manual")).toBe(false);
  });
});

describe("buildPreSaleCommit", () => {
  it("produz seed, salt e hash SHA-256 distintos por chamada", () => {
    const a = buildPreSaleCommit("jogo-1");
    const b = buildPreSaleCommit("jogo-1");
    expect(a.serverSeed).not.toBe(b.serverSeed);
    expect(a.commitSalt).not.toBe(b.commitSalt);
    expect(isValidSha256Hash(a.hashSorteio)).toBe(true);
    expect(a.hashSorteio).not.toBe(b.hashSorteio);
    expect(a.committedAtIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
