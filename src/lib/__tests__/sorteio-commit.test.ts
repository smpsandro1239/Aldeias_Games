import { describe, expect, it } from "vitest";
import { buildPreSaleCommit, isValidPreSaleCommit, shouldPreCommitOnCreate } from "../sorteio-commit";
import { isValidSha256Hash, hashClientSeed } from "../lottery-utils";

describe("shouldPreCommitOnCreate", () => {
  it("activa para rifa/tombola/poio em modo app", () => {
    expect(shouldPreCommitOnCreate("rifa", "app")).toBe(true);
    expect(shouldPreCommitOnCreate("tombola")).toBe(true);
    expect(shouldPreCommitOnCreate("poio_da_vaca", "app")).toBe(true);
  });

  it("não activa para raspadinha, euromilhões ou modo manual", () => {
    expect(shouldPreCommitOnCreate("raspadinha", "app")).toBe(false);
    expect(shouldPreCommitOnCreate("euromilhoes", "app")).toBe(false);
    expect(shouldPreCommitOnCreate("rifa", "externo")).toBe(false);
  });
});

describe("buildPreSaleCommit", () => {
  it("rejeita explicitamente clientSeedCommit nulo", () => {\n    expect(() => buildPreSaleCommit("jogo-1", null)).toThrow("CLIENT_SEED_COMMIT_REQUIRED");\n  });\n\n  it("produz client seed, salt e hash SHA-256 distintos por chamada", () => {
    const a = buildPreSaleCommit("jogo-1");
    const b = buildPreSaleCommit("jogo-1");
    expect(a.serverSeed).not.toBe(b.serverSeed);
    expect(a.commitSalt).not.toBe(b.commitSalt);
    expect(isValidSha256Hash(a.hashSorteio)).toBe(true);\n    expect(isValidSha256Hash(a.clientSeedCommit)).toBe(true);\n    expect(hashClientSeed(a.clientSeed)).toBe(a.clientSeedCommit);
    expect(a.hashSorteio).not.toBe(b.hashSorteio);
    expect(a.committedAtIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});


describe("isValidPreSaleCommit", () => {
  it("valida os dois registos persistidos e o hash recomputado", () => {
    const jogoId = "jogo-precommit-1";
    const commit = buildPreSaleCommit(jogoId);
    const jogo = {
      id: jogoId,
      hashSorteio: commit.hashSorteio,
      seedSorteio: commit.serverSeed,
      clientSeedCommit: commit.clientSeedCommit,
    };
    const sorteio = {
      seed: commit.serverSeed,
      hash: commit.hashSorteio,
      preCommitHash: commit.hashSorteio,
      commitSalt: commit.commitSalt,
      clientSeedCommit: commit.clientSeedCommit,
      fase: "pendente",
      createdAt: commit.committedAt,
    };

    expect(isValidPreSaleCommit(jogo, sorteio)).toBe(true);
    expect(isValidPreSaleCommit(jogo, { ...sorteio, fase: "revelado" })).toBe(false);
    expect(isValidPreSaleCommit(jogo, { ...sorteio, seed: "seed-alterada" })).toBe(false);
    expect(isValidPreSaleCommit(jogo, { ...sorteio, preCommitHash: null })).toBe(false);
    expect(isValidPreSaleCommit({ ...jogo, hashSorteio: "a".repeat(64) }, sorteio)).toBe(false);
  });
});

function hashClientSeedForTest(): string {
  return "a".repeat(64);
}
