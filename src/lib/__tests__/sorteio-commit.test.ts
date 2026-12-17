import { describe, expect, it } from "vitest";
import { buildPreSaleCommit, buildRevealProvenance, computeClientSeedCommit, getScheduledDrawAt, isClientSeedRevealValid, isRevealWindowOpen, isValidPreSaleCommit, shouldPreCommitOnCreate } from "../sorteio-commit";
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
    expect(shouldPreCommitOnCreate("rifa", "externo")).toBe(false);
  });
});

describe("buildPreSaleCommit", () => {
  it("rejeita explicitamente clientSeedCommit nulo", () => {
    expect(() => buildPreSaleCommit("jogo-1", null)).toThrow("CLIENT_SEED_COMMIT_REQUIRED");
  });

  it("produz client seed, salt e hash SHA-256 distintos por chamada", () => {
    const a = buildPreSaleCommit("jogo-1");
    const b = buildPreSaleCommit("jogo-1");
    expect(a.serverSeed).not.toBe(b.serverSeed);
    expect(a.commitSalt).not.toBe(b.commitSalt);
    expect(isValidSha256Hash(a.hashSorteio)).toBe(true);
    expect(isValidSha256Hash(a.clientSeedCommit)).toBe(true);
    expect(computeClientSeedCommit(a.clientSeed)).toBe(a.clientSeedCommit);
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
      clientSeed: commit.clientSeed,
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


describe("client seed reveal and provenance", () => {
  it("blocks sales when the game has no valid client seed commitment", () => {
    const jogoId = "jogo-sem-client-seed";
    const commit = buildPreSaleCommit(jogoId);
    const jogo = {
      id: jogoId,
      hashSorteio: commit.hashSorteio,
      seedSorteio: commit.serverSeed,
      clientSeedCommit: null,
    };
    const sorteio = {
      seed: commit.serverSeed,
      hash: commit.hashSorteio,
      preCommitHash: commit.hashSorteio,
      commitSalt: commit.commitSalt,
      clientSeedCommit: null,
      clientSeed: commit.clientSeed,
      fase: "pendente",
      createdAt: commit.committedAt,
    };
    expect(isValidPreSaleCommit(jogo, sorteio)).toBe(false);
  });

  it("accepts a reveal matching the stored client seed commitment and records provenance", () => {
    const commit = buildPreSaleCommit("jogo-reveal-ok");
    const revealedAt = new Date(commit.committedAt.getTime() + 60_000);
    expect(isClientSeedRevealValid(commit.clientSeedCommit, commit.clientSeed)).toBe(true);
    expect(buildRevealProvenance(commit.committedAt, revealedAt, "admin-1")).toEqual({
      commitAt: commit.committedAt.toISOString(),
      revealedAt: revealedAt.toISOString(),
      actor: "admin-1",
      algorithmVersion: "sha256-v1",
    });
  });

  it("rejects a reveal with a client seed that does not match the commitment", () => {
    const commit = buildPreSaleCommit("jogo-reveal-wrong");
    expect(isClientSeedRevealValid(commit.clientSeedCommit, "wrong-client-seed")).toBe(false);
  });

  it("rejects reveal before the scheduled draw and accepts it at the scheduled time", () => {
    const scheduledAt = new Date("2026-12-20T20:00:00.000Z");
    expect(isRevealWindowOpen(scheduledAt, new Date("2026-12-20T19:59:59.999Z"))).toBe(false);
    expect(isRevealWindowOpen(scheduledAt, new Date("2026-12-20T20:00:00.000Z"))).toBe(true);
    expect(isRevealWindowOpen(null, new Date("2026-12-20T21:00:00.000Z"))).toBe(true);
  });

  it("derives the scheduled reveal time from the Rifa configuration", () => {
    const scheduledAt = getScheduledDrawAt(
      null,
      JSON.stringify({ dataSorteio: "2026-12-20", horaSorteio: "20:00" }),
    );
    expect(scheduledAt).toBeInstanceOf(Date);
    expect(isRevealWindowOpen(scheduledAt, new Date("2026-12-20T19:59:59.999Z"))).toBe(false);
  });
});
