/**
 * Pure GFS retention calculation. All inputs are UTC calendar dates (YYYY-MM-DD).
 * Backups are retained by their backup date, not by upload timestamp.
 */
const DAY_MS = 86_400_000;

function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError(`Invalid ISO calendar date: ${value}`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`Invalid ISO calendar date: ${value}`);
  }
  return date;
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function startOfIsoWeek(date) {
  const day = date.getUTCDay() || 7;
  return new Date(date.getTime() - (day - 1) * DAY_MS);
}

/**
 * @param {string[]} backupDates Unique or repeated UTC dates with a completed backup.
 * @param {string} referenceDate UTC date at which retention is evaluated.
 * @returns {string[]} Sorted ascending dates to retain, with no duplicates.
 */
export function computeGfsRetention(backupDates, referenceDate) {
  if (!Array.isArray(backupDates)) throw new TypeError("backupDates must be an array");
  const reference = parseDate(referenceDate);
  const available = [...new Set(backupDates.map((value) => isoDate(parseDate(value))))].sort();
  const retained = new Set();

  // Two-day safety buffer: retain every backup dated today or in the prior 48 calendar hours.
  const bufferStart = isoDate(new Date(reference.getTime() - 2 * DAY_MS));
  for (const date of available) if (date >= bufferStart && date <= referenceDate) retained.add(date);

  // Daily: seven most recent available backup dates (not seven calendar slots).
  for (const date of available.slice(-7)) retained.add(date);

  // Weekly: last four ISO weeks that were fully complete before referenceDate.
  const currentWeekStart = startOfIsoWeek(reference);
  for (let offset = 1; offset <= 4; offset += 1) {
    const weekStart = new Date(currentWeekStart.getTime() - offset * 7 * DAY_MS);
    const weekEnd = new Date(weekStart.getTime() + 6 * DAY_MS);
    const candidate = available.filter((value) => {
      const d = parseDate(value);
      return d >= weekStart && d <= weekEnd;
    }).at(-1);
    if (candidate) retained.add(candidate);
  }

  // Monthly: last available backup in each of the prior twelve complete calendar months.
  const monthCursor = new Date(Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), 1));
  for (let offset = 1; offset <= 12; offset += 1) {
    const monthStart = new Date(Date.UTC(monthCursor.getUTCFullYear(), monthCursor.getUTCMonth() - offset, 1));
    const monthEnd = new Date(monthCursor.getTime() - (offset - 1) * 0); // overwritten below for clarity
    const nextMonthStart = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1));
    const end = new Date(nextMonthStart.getTime() - DAY_MS);
    const candidate = available.filter((value) => {
      const d = parseDate(value);
      return d >= monthStart && d <= end;
    }).at(-1);
    if (candidate) retained.add(candidate);
    void monthEnd;
  }

  return [...retained].sort();
}
