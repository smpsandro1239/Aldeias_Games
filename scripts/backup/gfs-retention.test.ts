import { describe, expect, it } from "vitest";
import { computeGfsRetention } from "./gfs-retention.mjs";

describe("computeGfsRetention", () => {
  it("keeps the seven latest daily backups and deduplicates dates", () => {
    const dates = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    expect(computeGfsRetention([...dates, dates[9]], "2026-12-10")).toEqual(dates.slice(3));
  });

  it("retains the last backup in each of four completed ISO weeks", () => {
    const dates = ["2026-11-02", "2026-11-05", "2026-11-09", "2026-11-12", "2026-11-16", "2026-11-19", "2026-11-23", "2026-11-26", "2026-11-30"];
    const result = computeGfsRetention(dates, "2026-12-02");
    for (const date of ["2026-11-05", "2026-11-12", "2026-11-19", "2026-11-26"]) {
      expect(result).toContain(date);
    }
    expect(result).not.toContain("2026-11-30");
  });

  it("retains the last backup in each of twelve completed months without promoting empty months", () => {
    const dates = ["2025-12-29", "2026-01-30", "2026-03-30", "2026-04-29", "2026-05-30", "2026-06-29", "2026-07-30", "2026-08-30", "2026-09-29", "2026-10-30", "2026-11-29", "2026-12-01"];
    const result = computeGfsRetention(dates, "2026-12-03");
    expect(result).toContain("2025-12-29");
    expect(result).toContain("2026-01-30");
    expect(result).not.toContain("2026-02-01");
    expect(result).toContain("2026-11-29");
  });

  it("applies the two-day buffer and keeps overlapping categories once", () => {
    expect(computeGfsRetention(["2026-12-01", "2026-12-02", "2026-12-03"], "2026-12-03"))
      .toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });

  it("rejects malformed dates", () => {
    expect(() => computeGfsRetention(["2026-02-30"], "2026-03-01")).toThrow();
  });
});
