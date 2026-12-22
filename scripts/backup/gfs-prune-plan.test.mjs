import test from "node:test";
import assert from "node:assert/strict";
import { planGfsPrune } from "./gfs-prune-plan.mjs";

test("refuses pruning when today's backup failed", () => {
  assert.throws(() => planGfsPrune(["2026-01-01"], [], { today:"2026-01-02", todayBackupVerified:false }), /pruning is forbidden/);
});
test("preserves the last valid backup even if retention input omits it", () => {
  assert.deepEqual(planGfsPrune(["2026-01-01","2026-01-02"], ["2026-01-01"], { today:"2026-01-02", todayBackupVerified:true }), []);
});
test("never prunes backups inside the two-day buffer when GFS marks them retained", () => {
  assert.deepEqual(planGfsPrune(["2026-01-01","2026-01-02","2026-01-03"], ["2026-01-02","2026-01-03"], { today:"2026-01-03", todayBackupVerified:true }), ["2026-01-01"]);
});
test("a backup without a completed manifest is not a valid candidate", () => {
  assert.throws(() => planGfsPrune(["2026-01-01"], ["2026-01-01"], { today:"2026-01-02", todayBackupVerified:true }), /today's verified backup is absent/);
});
test("rejects pruning if no completed backup is valid", () => {
  assert.throws(() => planGfsPrune([], [], { today:"2026-01-02", todayBackupVerified:true }), /no valid completed backup/);
});


import { assessGfsPruneSafety } from "./gfs-prune-plan.mjs";

test("pruning is disabled by default and never authorizes deletion", () => {
  const result = assessGfsPruneSafety();
  assert.equal(result.deletionAuthorized, false);
  assert.ok(result.blockers.includes("enabled"));
});

test("missing manifest blocks deletion", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:false });
  assert.equal(r.deletionAuthorized, false);
  assert.ok(r.blockers.includes("manifestValid"));
});

test("invalid manifest blocks deletion", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:false, objectsPresent:true });
  assert.equal(r.deletionAuthorized, false);
});

test("missing dump/object blocks deletion", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:true, objectsPresent:false });
  assert.equal(r.deletionAuthorized, false);
  assert.ok(r.blockers.includes("objectsPresent"));
});

test("incorrect hash blocks deletion", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:true, objectsPresent:true, sizesVerified:true, hashesVerified:false });
  assert.equal(r.deletionAuthorized, false);
  assert.ok(r.blockers.includes("hashesVerified"));
});

test("incorrect size blocks deletion", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:true, objectsPresent:true, sizesVerified:false });
  assert.equal(r.deletionAuthorized, false);
  assert.ok(r.blockers.includes("sizesVerified"));
});

test("network failure blocks deletion", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:true, objectsPresent:true, sizesVerified:true, hashesVerified:true, networkOk:false });
  assert.equal(r.deletionAuthorized, false);
  assert.ok(r.blockers.includes("networkOk"));
});

test("incomplete inventory blocks deletion", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:true, objectsPresent:true, sizesVerified:true, hashesVerified:true, networkOk:true, inventoryComplete:false });
  assert.equal(r.deletionAuthorized, false);
  assert.ok(r.blockers.includes("inventoryComplete"));
});

test("last recoverable backup must be confirmed before any future pruning", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:true, objectsPresent:true, sizesVerified:true, hashesVerified:true, networkOk:true, inventoryComplete:true, latestRecoverable:false });
  assert.equal(r.deletionAuthorized, false);
  assert.ok(r.blockers.includes("latestRecoverable"));
});

test("GFS calculation remains independent and functional", () => {
  assert.deepEqual(planGfsPrune(["2026-01-01","2026-01-02"], ["2026-01-02"], { today:"2026-01-02", todayBackupVerified:true }), ["2026-01-01"]);
});

test("dry-run safety assessment never invokes destructive operations", () => {
  const r = assessGfsPruneSafety({ enabled:true, manifestValid:true, objectsPresent:true, sizesVerified:true, hashesVerified:true, networkOk:true, inventoryComplete:true, latestRecoverable:true });
  assert.equal(r.deletionAuthorized, false);
  assert.ok(r.blockers.includes("race_safe_delete_protocol_not_implemented"));
});

test("any failed or unknown validation remains blocked", () => {
  for (const value of [false, undefined, null, "unknown"]) {
    const r = assessGfsPruneSafety({ enabled:true, manifestValid:true, objectsPresent:true, sizesVerified:true, hashesVerified:true, networkOk:true, inventoryComplete:value, latestRecoverable:true });
    assert.equal(r.deletionAuthorized, false);
  }
});
