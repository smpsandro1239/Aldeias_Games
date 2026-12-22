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
