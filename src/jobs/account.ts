import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";

export function isJobsPage() {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("workspace") === "jobs";
}
export function portalAccountKey(account: AccountInfo): string;
export function portalAccountKey(account: AccountInfo | null | undefined): string | undefined;
export function portalAccountKey(account: AccountInfo | null | undefined): string | undefined {
  if (!account) return undefined;
  // homeAccountId alone can be shared by distinct guest-tenant profiles.
  // Keep browser state and in-flight work bound to the complete MSAL identity.
  return JSON.stringify([account.homeAccountId, account.localAccountId ?? "", account.tenantId ?? "", account.environment ?? ""]);
}
export function selectedPortalAccount(accounts: AccountInfo[], instance: IPublicClientApplication) {
  const active = instance.getActiveAccount?.();
  if (active) {
    // A Microsoft redirect may select an account other than the first cached
    // identity. Keep the same tenant profile across every Portal surface, and
    // never substitute another account while the active one is being removed.
    const activeKey = portalAccountKey(active);
    return accounts.find(account => portalAccountKey(account) === activeKey);
  }
  // MSAL also returns null after the active account is removed. A different
  // cached account is not a replacement selection, even when only one remains.
  // Bootstrap sets the active account from a successful Microsoft redirect.
  return undefined;
}
