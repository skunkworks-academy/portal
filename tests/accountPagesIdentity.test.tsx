// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";
import { AccountPages } from "../src/AccountPages";
import { portalAccountKey } from "../src/jobs/account";
import { profileDraftKey } from "../src/account-profile";
import { accountPreferencesKey } from "../src/account-preferences";

const api = vi.hoisted(() => ({ myProfile: vi.fn(), updateProfile: vi.fn() }));
vi.mock("../src/api", () => ({ portalApi: api }));
const home: AccountInfo = { homeAccountId: "same-home-account", localAccountId: "home-object", tenantId: "home-tenant", environment: "login.windows.net", username: "learner@example.test" };
const guest: AccountInfo = { ...home, localAccountId: "guest-object", tenantId: "guest-tenant" };
const instance = {} as IPublicClientApplication;
let host: HTMLDivElement, root: Root;
async function render(account: AccountInfo, page: "profile" | "settings" = "profile") {
  await act(async () => root.render(<AccountPages page={page} auth={{ instance, account }}
    profile={{ name: "Learner", username: account.username, tenantId: account.tenantId, roles: [], isAdmin: false, portalRole: "Student" }} activeRole="Student" />));
}
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear(); localStorage.clear();
  api.myProfile.mockReset().mockResolvedValue(null); api.updateProfile.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("Account page tenant-profile isolation", () => {
  it("separates profile drafts and ignores a late save after switching tenant profile", async () => {
    let finishSave!: () => void;
    api.updateProfile.mockImplementation(input => new Promise(resolve => { finishSave = () => resolve({ ...input, id: "home-profile" }); }));
    await render(home);
    act(() => {
      const bio = host.querySelector("textarea")!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(bio, "Private home-tenant draft");
      bio.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(api.updateProfile.mock.calls[0][1].account).toBe(home);
    await render(guest); await act(async () => finishSave());
    expect(api.myProfile.mock.calls.at(-1)![0].account).toBe(guest);
    expect(host.querySelector("textarea")?.value).toBe("");
    expect(host.textContent).not.toContain("Your profile was saved");
    expect(sessionStorage.getItem(profileDraftKey(portalAccountKey(home)))).toContain("Private home-tenant draft");
    expect(sessionStorage.getItem(profileDraftKey(portalAccountKey(guest)))).toBeNull();
  });

  it("keeps saved motion preferences separate for tenant profiles sharing a home account", async () => {
    await render(home, "settings");
    act(() => { const select = host.querySelector("select")!; select.value = "reduce"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(sessionStorage.getItem(accountPreferencesKey(portalAccountKey(home)))).toContain("reduce");
    await render(guest, "settings");
    expect(host.querySelector("select")?.value).toBe("system");
    expect(sessionStorage.getItem(accountPreferencesKey(portalAccountKey(guest)))).toBeNull();
  });
});
