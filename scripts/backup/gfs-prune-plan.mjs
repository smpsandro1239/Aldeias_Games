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
