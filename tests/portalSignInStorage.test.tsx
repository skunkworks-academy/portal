// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { loginRequest, skunkworksTenantId } from "../src/authConfig";
import { portalAccountKey } from "../src/jobs/account";

const auth = vi.hoisted(() => ({ accounts: [] as any[], instance: {
  getActiveAccount: vi.fn(), loginRedirect: vi.fn(), logoutRedirect: vi.fn()
} }));
const api = vi.hoisted(() => ({
  health: vi.fn(), jobs: vi.fn(), courses: vi.fn(), classes: vi.fn(), myClasses: vi.fn(),
  myApplications: vi.fn(), adminApplications: vi.fn(), adminProfiles: vi.fn(),
  myProfile: vi.fn(), updateProfile: vi.fn()
}));
vi.mock("@azure/msal-react", () => ({ useMsal: () => auth }));
vi.mock("../src/api", () => ({ portalApi: api }));
vi.mock("../src/AccountPages", () => ({ AccountPreferences: () => null, AccountPages: () => null }));
vi.mock("../src/NotificationBell", () => ({ NotificationBell: () => null }));
vi.mock("../src/LearnerOnboardingGate", () => ({ LearnerOnboardingGate: ({ children }: any) => children(null, () => {}) }));
vi.mock("../src/student-experience", () => ({ StudentExperience: ({ profile }: any) => <main>Student workspace: {profile.name}</main> }));
vi.mock("../src/academy-workspace", () => ({ AcademyWorkspace: ({ role, profile }: any) => <main>{role} workspace: {profile.name}</main> }));

let host: HTMLDivElement;
let root: Root;
const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
function account(id: string, roles: string[] = []) {
  return { homeAccountId: id, localAccountId: id, tenantId: skunkworksTenantId,
    environment: "login.windows.net", name: id, username: `${id}@example.invalid`,
    idTokenClaims: { tid: skunkworksTenantId, oid: id, roles } };
}
const menu = () => (window as any).SKUNKWORKS_ACADEMY_NAV_ACCOUNT;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  history.replaceState({}, "", "/");
  localStorage.clear();
  auth.accounts = [];
  auth.instance.getActiveAccount.mockReset().mockImplementation(() => auth.accounts[0] ?? null);
  auth.instance.loginRedirect.mockReset().mockResolvedValue(undefined);
  auth.instance.logoutRedirect.mockReset().mockResolvedValue(undefined);
  for (const method of Object.values(api)) method.mockReset().mockResolvedValue([]);
  api.myProfile.mockResolvedValue({ displayName: "Saved profile", portalRole: "Student" });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (localStorageDescriptor) Object.defineProperty(globalThis, "localStorage", localStorageDescriptor);
});

describe("Microsoft sign-in with unavailable preference storage", () => {
  it.each(["getter", "read"])("keeps the public sign-in usable when localStorage %s throws", async failure => {
    if (failure === "getter") Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new DOMException("Blocked", "SecurityError"); } });
    else vi.stubGlobal("localStorage", { getItem() { throw new Error("Blocked"); }, removeItem() { throw new Error("Blocked"); } });
    await act(async () => root.render(<App />));
    const signIn = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Sign in with Microsoft"))!;
    expect(signIn).toBeDefined();
    await act(async () => signIn.click());
    expect(auth.instance.loginRedirect).toHaveBeenCalledExactlyOnceWith(loginRequest);
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it("keeps the verified Staff default when preferences cannot be read", async () => {
    auth.accounts = [account("staff", ["Portal.Staff"])];
    vi.stubGlobal("localStorage", { getItem() { throw new Error("Blocked"); } });
    await act(async () => root.render(<App />));
    expect(host.textContent).toContain("Staff workspace: staff");
    expect(host.textContent).not.toContain("Student workspace");
  });

  it("keeps an authorised in-memory workspace choice and sign-in when writes fail", async () => {
    auth.accounts = [account("staff", ["Portal.Staff"])];
    vi.stubGlobal("localStorage", { getItem: () => null, removeItem: vi.fn(), setItem() { throw new Error("Quota exceeded"); } });
    await act(async () => root.render(<App />));
    await act(async () => menu().selectWorkspace("Instructor"));
    expect(host.textContent).toContain("Instructor workspace: staff");
    await act(async () => menu().signIn());
    expect(auth.instance.loginRedirect).toHaveBeenCalledExactlyOnceWith(loginRequest);
  });

  it("does not apply another account's choice or accept an unassigned role", async () => {
    const old = account("old", ["Portal.Staff", "Portal.Student"]);
    const active = account("active", ["Portal.Staff"]);
    localStorage.setItem("portalRoleAccount", portalAccountKey(old));
    localStorage.setItem("portalRoleOverride", "Student");
    auth.accounts = [old, active]; auth.instance.getActiveAccount.mockReturnValue(active);
    await act(async () => root.render(<App />));
    expect(host.textContent).toContain("Staff workspace: active");
    expect(api.myProfile.mock.calls.every(([request]) => request.account === active)).toBe(true);
    await act(async () => menu().selectWorkspace("Student"));
    expect(host.textContent).toContain("Staff workspace: active");
  });

  it("keeps the Jobs sign-in return path when storage is blocked", async () => {
    history.replaceState({}, "", "/?workspace=jobs");
    vi.stubGlobal("localStorage", { getItem() { throw new Error("Blocked"); } });
    await act(async () => root.render(<App />));
    await act(async () => host.querySelector("button")!.click());
    expect(auth.instance.loginRedirect).toHaveBeenCalledExactlyOnceWith({ ...loginRequest, redirectStartPage: window.location.origin + "/?workspace=jobs" });
  });
});
