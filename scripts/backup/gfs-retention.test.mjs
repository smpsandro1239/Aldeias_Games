import test from "node:test";
import assert from "node:assert/strict";
import { computeGfsRetention } from "./gfs-retention.mjs";

test("keeps the seven latest daily backups and deduplicates dates", () => {
  const dates = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  assert.deepEqual(computeGfsRetention([...dates, dates[9]], "2026-12-10"), dates.slice(3));
});

test("retains the last backup in each of four completed ISO weeks", () => {
  const dates = ["2026-11-02", "2026-11-05", "2026-11-09", "2026-11-12", "2026-11-16", "2026-11-19", "2026-11-23", "2026-11-26", "2026-11-30"];
  const result = computeGfsRetention(dates, "2026-12-02");
  for (const date of ["2026-11-05", "2026-11-12", "2026-11-19", "2026-11-26"]) assert.ok(result.includes(date));
  assert.ok(!result.includes("2026-11-30"));
});

test("retains month-end candidates only in non-empty completed months", () => {
  const dates = ["2025-12-29", "2026-01-30", "2026-03-30", "2026-04-29", "2026-05-30", "2026-06-29", "2026-07-30", "2026-08-30", "2026-09-29", "2026-10-30", "2026-11-29", "2026-12-01"];
  const result = computeGfsRetention(dates, "2026-12-03");
  assert.ok(result.includes("2025-12-29"));
  assert.ok(result.includes("2026-01-30"));
  assert.ok(!result.includes("2026-02-01"));
  assert.ok(result.includes("2026-11-29"));
});

test("applies the two-day buffer and deduplicates overlapping categories", () => {
  assert.deepEqual(computeGfsRetention(["2026-12-01", "2026-12-02", "2026-12-03"], "2026-12-03"), ["2026-12-01", "2026-12-02", "2026-12-03"]);
});

test("rejects malformed dates and ignores future-dated backups", () => {
  assert.throws(() => computeGfsRetention(["2026-02-30"], "2026-03-01"));
  assert.deepEqual(computeGfsRetention(["2026-12-02", "2026-12-04"], "2026-12-03"), ["2026-12-02"]);
});
