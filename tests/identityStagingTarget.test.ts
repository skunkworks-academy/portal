import { describe, expect, it } from "vitest";
import { validateStagingTargets } from "../scripts/identity-staging-target.mjs";

describe("identity acceptance staging target guard", () => {
  it("requires the explicit dedicated staging hostname", () => {
    for (const value of [undefined, "", "https://portal.skunkworksacademy.com", "https://sso.skunkworks.africa", "http://portal-identity-staging.skunkworksacademy.com", "https://portal-identity-staging.skunkworksacademy.com/other", "https://portal-identity-staging.skunkworksacademy.com?x=1", "https://portal-identity-staging.skunkworksacademy.com.evil.invalid"]) {
      expect(() => validateStagingTargets(value)).toThrow();
    }
    expect(validateStagingTargets("https://portal-identity-staging.skunkworksacademy.com").base.origin).toBe("https://portal-identity-staging.skunkworksacademy.com");
    expect(validateStagingTargets("https://jobs-identity-staging.skunkworksacademy.com").base.origin).toBe("https://jobs-identity-staging.skunkworksacademy.com");
  });
  it("rejects non-staging direct functions origins", () => {
    const stage = "https://portal-identity-staging.skunkworksacademy.com";
    for (const direct of ["https://func-swa-portal-prod.azurewebsites.net", "https://identity-staging-origin.invalid", "https://identity-staging-example.azurewebsites.net/path"]) {
      expect(() => validateStagingTargets(stage, direct)).toThrow();
    }
    expect(validateStagingTargets(stage, "https://func-swa-identity-staging-pim5pfm3huo5e.azurewebsites.net").apiBase?.hostname).toContain("identity-staging-");
  });
});
