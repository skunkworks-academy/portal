import { describe, expect, it } from "vitest";
import { assertReadOnlyGraph, validateEntitlementStageConfig } from "../api/entitlementStageConfig.js";

describe("entitlement staging isolation", () => {
  it("fails startup without explicitly isolated configuration", () => {
    expect(() => validateEntitlementStageConfig({})).toThrow();
    expect(() => validateEntitlementStageConfig({ ENTITLEMENT_STAGE_ONLY: "true" })).toThrow();
  });
  it("only permits GET to the Microsoft Graph v1.0 endpoint", () => {
    expect(() => assertReadOnlyGraph("https://graph.microsoft.com/v1.0/sites", {})).not.toThrow();
    for (const method of ["POST", "PATCH", "DELETE", "PUT"]) {
      expect(() => assertReadOnlyGraph("https://graph.microsoft.com/v1.0/sites", { method })).toThrow();
    }
    expect(() => assertReadOnlyGraph("https://example.invalid/v1.0/sites", {})).toThrow();
    expect(() => assertReadOnlyGraph("https://graph.microsoft.com/beta/sites", {})).toThrow();
    expect(() => assertReadOnlyGraph("https://graph.microsoft.com/v1.0/sites", { body: "unexpected" })).toThrow();
  });
});
