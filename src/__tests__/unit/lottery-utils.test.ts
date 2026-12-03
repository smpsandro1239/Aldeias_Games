import { describe, expect, it } from "vitest";
import { computeCommitHash, computeFinalHash, hashClientSeed, hashToIndex } from "@/lib/lottery-utils";

describe("lottery-utils", () => {
  it("uses all 256 bits of the final hash for deterministic selection", () => {
    const prefix = "000000000000";
    const hashA = prefix + "0".repeat(52);
    const hashB = prefix + "0".repeat(51) + "1";

    expect(hashToIndex(hashA, 7)).toBe(0);
    expect(hashToIndex(hashB, 7)).toBe(1);
    expect(hashToIndex(hashB, 7)).toBe(hashToIndex(hashB, 7));
  });

  it("rejects malformed hashes and invalid selection bounds", () => {
    expect(() => hashToIndex("not-a-hash", 10)).toThrow();
    expect(() => hashToIndex("a".repeat(64), 0)).toThrow();
    expect(() => hashToIndex("a".repeat(64), 1.5)).toThrow();
  });

  it("binds client seed, salt, game and timestamp into the commitment", () => {
    const serverSeed = "server-seed-test";
    const clientSeed = "client-seed-test";
    const clientSeedCommit = hashClientSeed(clientSeed);
    const timestamp = "2026-12-03T00:00:00.000Z";
    const base = computeCommitHash(serverSeed, "salt", "game-1", timestamp, clientSeedCommit);

    expect(computeCommitHash(serverSeed, "salt", "game-1", timestamp, clientSeedCommit)).toBe(base);
    expect(computeCommitHash(serverSeed, "salt-2", "game-1", timestamp, clientSeedCommit)).not.toBe(base);
    expect(computeCommitHash(serverSeed, "salt", "game-2", timestamp, clientSeedCommit)).not.toBe(base);
    expect(computeCommitHash(serverSeed, "salt", "game-1", timestamp, hashClientSeed("other"))).not.toBe(base);
    expect(computeFinalHash(serverSeed, clientSeed)).not.toBe(computeFinalHash(serverSeed, "other"));
  });
});
