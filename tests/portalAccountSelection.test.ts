import { describe, expect, it } from "vitest";
import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";
import { portalAccountKey, selectedPortalAccount } from "../src/jobs/account";

const accountA: AccountInfo = {
  homeAccountId: "account-a.home-tenant", localAccountId: "account-a",
  tenantId: "home-tenant", environment: "login.windows.net", username: "a@example.test"
};
const accountB: AccountInfo = {
  homeAccountId: "account-b.home-tenant", localAccountId: "account-b",
  tenantId: "home-tenant", environment: "login.windows.net", username: "b@example.test"
};
const instance = (active: AccountInfo | null) => ({ getActiveAccount: () => active } as IPublicClientApplication);

describe("Portal Microsoft account selection", () => {
  it("uses the explicitly selected Microsoft account rather than cache order", () => {
    expect(selectedPortalAccount([accountA, accountB], instance(accountB))).toBe(accountB);
    expect(selectedPortalAccount([accountB, accountA], instance(accountA))).toBe(accountA);
  });

  it("returns the current account record rather than stale active-account claims", () => {
    const refreshed = { ...accountB, name: "Updated display name" };
    expect(selectedPortalAccount([accountA, refreshed], instance(accountB))).toBe(refreshed);
  });

  it("never substitutes another cached account when the selected identity disappears", () => {
    expect(selectedPortalAccount([accountA], instance(accountB))).toBeUndefined();
    expect(selectedPortalAccount([], instance(accountB))).toBeUndefined();
  });

  it.each(["localAccountId", "tenantId", "environment"] as const)("keeps the selected Microsoft %s profile isolated", field => {
    const differentProfile = { ...accountB, [field]: `other-${field}` };
    expect(portalAccountKey(differentProfile)).not.toBe(portalAccountKey(accountB));
    expect(selectedPortalAccount([differentProfile], instance(accountB))).toBeUndefined();
    expect(selectedPortalAccount([differentProfile, accountB], instance(accountB))).toBe(accountB);
  });

  it("uses a stable identity key independently of display names and claim refreshes", () => {
    expect(portalAccountKey({ ...accountA, name: "Updated", username: "updated@example.test" })).toBe(portalAccountKey(accountA));
    expect(portalAccountKey(undefined)).toBeUndefined();
  });

  it("requires an explicit active identity even when only one cached account remains", () => {
    expect(selectedPortalAccount([accountA], instance(accountA))).toBe(accountA);
    expect(selectedPortalAccount([accountA], instance(null))).toBeUndefined();
    expect(selectedPortalAccount([accountA, accountB], instance(null))).toBeUndefined();
    expect(selectedPortalAccount([], instance(null))).toBeUndefined();
  });

  it("does not select cached A when MSAL returns null after active B was removed", () => {
    let active: AccountInfo | null = accountB;
    const msal = { getActiveAccount: () => active } as IPublicClientApplication;
    expect(selectedPortalAccount([accountA, accountB], msal)).toBe(accountB);
    // Real MSAL resolves its active filter against the cache and returns null
    // when the selected account no longer exists, rather than returning stale B.
    active = null;
    expect(selectedPortalAccount([accountA], msal)).toBeUndefined();
  });
});
