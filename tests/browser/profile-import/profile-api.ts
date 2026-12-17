import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";
import type { PortalProfile, PortalProfileInput } from "../../../src/types";
import { portalAccountKey } from "../../../src/jobs/account";

declare const PORTAL_PROFILE_BROWSER_ONLY: boolean;
if (typeof PORTAL_PROFILE_BROWSER_ONLY === "undefined" || !PORTAL_PROFILE_BROWSER_ONLY || window.location.origin !== "http://127.0.0.1:4179") {
  throw new Error("Synthetic profile service requires the explicit loopback browser-test configuration.");
}

export const accounts: Record<"A" | "B", AccountInfo> = {
  A: { homeAccountId: "synthetic-shared-home", localAccountId: "synthetic-object-a", tenantId: "synthetic-tenant-a", environment: "login.windows.net", username: "learner@example.test", name: "Synthetic learner A" },
  B: { homeAccountId: "synthetic-shared-home", localAccountId: "synthetic-object-b", tenantId: "synthetic-tenant-b", environment: "login.windows.net", username: "learner@example.test", name: "Synthetic learner B" }
};
const records = new Map<string, PortalProfile>();
for (const [label, account] of Object.entries(accounts)) records.set(portalAccountKey(account), {
  id: `synthetic-profile-${label}`, objectId: `synthetic-subject-${label}`, displayName: `Existing learner ${label}`,
  email: account.username, phone: `Existing phone ${label}`, location: `Existing location ${label}`,
  bio: `Existing biography ${label}`, portalRole: "Instructor", cvFileName: "", updatedAt: "2026-12-03"
});
type Auth = { account: AccountInfo; instance: IPublicClientApplication };
const calls: { action: "load" | "save"; accountKey: string; input?: PortalProfileInput }[] = [];

export const portalApi = {
  async myProfile(auth: Auth): Promise<PortalProfile> {
    const key = portalAccountKey(auth.account);
    calls.push({ action: "load", accountKey: key });
    const value = records.get(key);
    if (!value) throw new Error("Unknown synthetic account");
    return structuredClone(value);
  },
  async updateProfile(input: PortalProfileInput, auth: Auth): Promise<PortalProfile> {
    const key = portalAccountKey(auth.account);
    const current = records.get(key);
    if (!current) throw new Error("Unknown synthetic account");
    calls.push({ action: "save", accountKey: key, input: structuredClone(input) });
    const next = { ...current, ...input };
    records.set(key, next);
    return structuredClone(next);
  }
};

export const serviceSnapshot = () => ({ calls: structuredClone(calls), records: Object.fromEntries(records), keys: { A: portalAccountKey(accounts.A), B: portalAccountKey(accounts.B) } });
