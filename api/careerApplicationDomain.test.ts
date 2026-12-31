import { describe, expect, it } from "vitest";
import { careerSlotFromId, reserveCareerApplication, validateCareerCreate, validateCareerId, validateCareerStatus, type CareerApplication } from "./careerApplicationDomain.js";
import { HttpError } from "./http.js";

describe("learner career application validation", () => {
  it("accepts a legitimate opportunity", () => {
    expect(validateCareerCreate({ title: "Junior Engineer", employer: "Acme", url: "https://example.org/jobs/1" }))
      .toEqual({ title: "Junior Engineer", employer: "Acme", url: "https://example.org/jobs/1" });
  });
  it("never accepts user-selected record ownership, scripts or insecure URLs", () => {
    expect(() => validateCareerCreate({ title: "Analyst", employer: "Acme", ownerId: "other-user" })).toThrow();
    expect(() => validateCareerCreate({ title: "Analyst", employer: "Acme", url: "javascript:alert(1)" })).toThrow();
    expect(() => validateCareerCreate({ title: "Analyst", employer: "Acme", url: "http://example.org/job" })).toThrow();
    expect(() => validateCareerCreate({ title: "", employer: "Acme" })).toThrow();
  });
  it("accepts only defined status transitions and UUID record IDs", () => {
    expect(validateCareerStatus({ status: "Interview" })).toBe("Interview");
    expect(() => validateCareerStatus({ status: "Hired", admin: true })).toThrow();
    expect(() => validateCareerStatus({ status: "Hired" })).toThrow();
    expect(validateCareerId("slot-100-a4a45555-2222-4222-8222-123456789abc")).toBe("slot-100-a4a45555-2222-4222-8222-123456789abc");
    expect(() => validateCareerId("../other-user")).toThrow();
  });
});

describe("atomic career quota", () => {
  it("limits 115 competing POST allocations to exactly 100 records", async () => {
    const records = new Map<string, CareerApplication>();
    const store = {
      list: async <T,>(_collection: string, prefix: string): Promise<T[]> =>
        [...records].filter(([key]) => key.startsWith(prefix)).map(([, record]) => record as T),
      put: async <T,>(_collection: string, key: string, value: T, options?: { ifAbsent?: boolean }): Promise<void> => {
        expect(options?.ifAbsent).toBe(true);
        if (records.has(key)) throw new HttpError(409, "Concurrent create conflict.");
        records.set(key, value as CareerApplication);
      }
    };
    const input = validateCareerCreate({ title: "Engineer", employer: "Example", url: "" });
    const result = await Promise.allSettled(Array.from({ length: 115 }, () =>
      reserveCareerApplication(store, "career-applications-v1", "academy:user:", input)));
    expect(result.filter(x => x.status === "fulfilled")).toHaveLength(100);
    expect(result.filter(x => x.status === "rejected")).toHaveLength(15);
    expect(records.size).toBe(100);
    expect(new Set([...records.values()].map(x => careerSlotFromId(x.id))).size).toBe(100);
  }, 30000);
  it("rejects stale or out-of-range record identifiers", () => {
    expect(() => validateCareerId("slot-000-a4a45555-2222-4222-8222-123456789abc")).toThrow();
    expect(() => validateCareerId("slot-101-a4a45555-2222-4222-8222-123456789abc")).toThrow();
  });
});
