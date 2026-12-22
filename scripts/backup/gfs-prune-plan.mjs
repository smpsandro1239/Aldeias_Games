/**
 * Operational deletion guard around the pure GFS retention calculation.
 * Inputs must contain only dates with a readable, completed manifest.
 */
export function planGfsPrune(validBackupDates, retainedDates, { today, todayBackupVerified }) {
  if (!todayBackupVerified) throw new Error("today's backup is not verified; pruning is forbidden");
  if (!Array.isArray(validBackupDates) || validBackupDates.length === 0) {
    throw new Error("no valid completed backup; pruning is forbidden");
  }
  const valid = [...new Set(validBackupDates)].sort();
  if (!valid.includes(today)) throw new Error("today's verified backup is absent; pruning is forbidden");
  const keep = new Set(retainedDates);
  keep.add(valid.at(-1)); // hard guard: never delete the newest valid backup
  return valid.filter((date) => !keep.has(date));
}


/**
 * Fail-closed operational assessment. This function never authorizes deletion:
 * a race-safe R2 inventory/version precondition protocol is not implemented yet.
 * It exists to make dry-run blockers explicit and testable.
 */
export function assessGfsPruneSafety({
  enabled = false,
  manifestValid = false,
  objectsPresent = false,
  sizesVerified = false,
  hashesVerified = false,
  networkOk = false,
  inventoryComplete = false,
  latestRecoverable = false,
} = {}) {
  const checks = {
    enabled, manifestValid, objectsPresent, sizesVerified, hashesVerified,
    networkOk, inventoryComplete, latestRecoverable,
  };
  const blockers = Object.entries(checks)
    .filter(([, passed]) => passed !== true)
    .map(([name]) => name);
  // Even if all static checks pass, validation-to-delete races remain unresolved.
  blockers.push("race_safe_delete_protocol_not_implemented");
  return {
    status: blockers.length ? "BLOCKED" : "BLOCKED",
    deletionAuthorized: false,
    checks,
    blockers,
  };
}
