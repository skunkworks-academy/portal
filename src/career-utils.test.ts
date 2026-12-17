import { describe, expect, it } from "vitest";
import { careerCsv, careerSummary, filterCareerRecords, safeCareerCsvCell } from "./career-utils";
import type { CareerApplication } from "./career-api";
const item = (title: string, status: CareerApplication["status"], updatedAt: string): CareerApplication => ({
  id: "slot-001-12345678-1234-4123-8123-123456789abc",
  title, employer: "Example Ltd", status, url: "https://careers.example.org/job",
  createdAt: "2026-10-01T00:00:00Z", updatedAt
});
describe("private classic tracker exports", () => {
  it("escapes formulas and CSV quotes instead of executing a spreadsheet formula", () => {
    for (const malicious of ["=cmd()", "+SUM(A1)", "-2+3", "@foo", " \t=HYPERLINK(1)"]) {
      expect(safeCareerCsvCell(malicious).startsWith(String.fromCharCode(34, 39))).toBe(true);
    }
    expect(safeCareerCsvCell('A "quote"')).toBe('"A ""quote"""');
    expect(careerCsv([item("=1+1", "Applied", "2026-11-29T00:00:00Z")])).toContain('"\'=1+1"');
  });
  it("sorts, filters, and reports statuses without mutating the source array", () => {
    const records = [item("Cloud Engineer", "Interview", "2026-11-27T10:00:00Z"), item("Data Analyst", "Offer", "2026-11-29T10:00:00Z")];
    expect(filterCareerRecords(records, "analyst").map(x=>x.title)).toEqual(["Data Analyst"]);
    expect(filterCareerRecords(records, "").map(x=>x.title)).toEqual(["Data Analyst", "Cloud Engineer"]);
    expect(records[0].title).toBe("Cloud Engineer");
    expect(careerSummary(records)).toEqual({total:2,active:2,interviews:1,offers:1});
  });
});
