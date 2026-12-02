// @vitest-environment jsdom
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLIC_RETURN_KEY, PUBLIC_RETURN_TTL, savePublicReturn } from "../src/public-return";

const runtime = vi.hoisted(() => ({
  roots: [] as { unmount(): void }[], callback: null as null | ((event: { eventType: string }) => void),
  active: null as any, accounts: [] as any[],
  initialize: vi.fn(), redirect: vi.fn(), setActive: vi.fn()
}));
vi.mock("@azure/msal-browser", () => ({
  EventType: { LOGOUT_START: "msal:logoutStart" },
  PublicClientApplication: class {
    initialize = runtime.initialize;
    handleRedirectPromise = runtime.redirect;
    getActiveAccount = () => runtime.active;
    getAllAccounts = () => runtime.accounts;
    setActiveAccount = (account: any) => { runtime.active = account; runtime.setActive(account); };
    addEventCallback = (callback: typeof runtime.callback) => { runtime.callback = callback; return "listener"; };
  }
}));
vi.mock("@azure/msal-react", () => ({ MsalProvider: ({ children }: any) => children }));
vi.mock("react-dom/client", async importOriginal => {
  const original = await importOriginal<typeof import("react-dom/client")>();
  const createRoot: typeof original.createRoot = (...args) => {
    const root = original.createRoot(...args); runtime.roots.push(root); return root;
  };
  return { ...original, default: { ...original, createRoot }, createRoot };
});
vi.mock("../src/App", () => ({ App: ({ startupNotice }: any) => <div data-portal>{startupNotice || "Portal workspace"}</div> }));
vi.mock("../src/SkunkieCompanion", () => ({ SkunkieCompanion: () => <div data-companion /> }));
vi.mock("../src/instructor-account-navigation", () => ({}));
vi.mock("../src/staff-account-navigation", () => ({}));
vi.mock("../src/workspace-card-navigation", () => ({}));
vi.mock("../src/form-field-metadata", () => ({}));

const destination = "https://www.skunkworksacademy.com/courses/?q=cloud#requirements";
const account = (id: string) => ({ homeAccountId: id, localAccountId: id,
  tenantId: "synthetic-tenant", environment: "login.windows.net" });
async function bootstrap() { await act(async () => { await import("../src/main"); }); }
beforeEach(() => {
  vi.resetModules(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.innerHTML = '<div id="root"></div>';
  history.replaceState({}, "", "/"); sessionStorage.clear();
  runtime.roots = []; runtime.active = null; runtime.accounts = []; runtime.callback = null;
  runtime.initialize.mockReset().mockResolvedValue(undefined);
  runtime.redirect.mockReset().mockResolvedValue(null); runtime.setActive.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  act(() => runtime.roots.forEach(root => root.unmount()));
  document.body.innerHTML = "";
  document.querySelectorAll('script[data-skunkworks-global-nav="v9"]').forEach(script => script.remove());
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});

describe("real Portal bootstrap with a navigation-only return hint", () => {
  it("removes returnTo before Microsoft handles the callback and preserves the selected account", async () => {
    const old = account("old"), signedIn = account("signed-in");
    runtime.accounts = [old, signedIn]; runtime.active = old;
    history.replaceState({}, "", "/?returnTo=" + encodeURIComponent(destination) + "#code=synthetic&state=synthetic");
    runtime.redirect.mockImplementation(async () => {
      expect(location.search).not.toContain("returnTo");
      expect(location.hash).toContain("code=synthetic");
      return { account: signedIn };
    });
    await bootstrap();
    expect(runtime.active).toBe(signedIn);
    expect(document.querySelector("h1")?.textContent).toContain("You're signed in");
    expect(document.activeElement).toBe(document.querySelector("h1"));
    expect(document.querySelector<HTMLAnchorElement>(".post-sign-in__return")?.href).toBe(destination);
    expect(document.querySelector("[data-portal]")).toBeNull();
    expect(document.querySelector("[data-companion]")).toBeNull();
    expect(location.hash).toBe("");
    await act(async () => document.querySelector<HTMLButtonElement>(".post-sign-in__portal")!.click());
    expect(document.querySelector("[data-portal]")).not.toBeNull();
    expect(runtime.active).toBe(signedIn);
    expect(sessionStorage.getItem(PUBLIC_RETURN_KEY)).toBeNull();
    expect(document.querySelectorAll('script[data-skunkworks-global-nav="v9"]')).toHaveLength(1);
  });

  it("keeps the return action a native link and clears its hint after choosing it", async () => {
    runtime.accounts = [account("one")]; runtime.active = runtime.accounts[0];
    history.replaceState({}, "", "/?returnTo=" + encodeURIComponent(destination));
    await bootstrap();
    const link = document.querySelector<HTMLAnchorElement>(".post-sign-in__return")!;
    expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
    let preventedBeforeTestListener = true;
    const stopNavigation = (event: MouseEvent) => { preventedBeforeTestListener = event.defaultPrevented; event.preventDefault(); };
    document.addEventListener("click", stopNavigation, { once: true });
    await act(async () => link.click());
    expect(preventedBeforeTestListener).toBe(false);
    expect(sessionStorage.getItem(PUBLIC_RETURN_KEY)).toBeNull();
  });

  it("does not select an arbitrary account from an ambiguous cache", async () => {
    runtime.accounts = [account("old"), account("other")];
    history.replaceState({}, "", "/?returnTo=" + encodeURIComponent(destination));
    await bootstrap();
    expect(runtime.setActive).not.toHaveBeenCalled();
    expect(document.querySelector(".post-sign-in")).toBeNull();
    expect(document.querySelector('script[data-skunkworks-global-nav="v9"]')).toBeNull();
  });

  it("clears a cancelled login's hint and shows recovery without a chooser", async () => {
    savePublicReturn(destination, sessionStorage);
    runtime.redirect.mockRejectedValue(new Error("Synthetic user cancellation"));
    await bootstrap();
    expect(sessionStorage.getItem(PUBLIC_RETURN_KEY)).toBeNull();
    expect(document.querySelector(".post-sign-in")).toBeNull();
    expect(document.querySelector("[data-portal]")?.textContent).toContain("Microsoft sign-in could not finish");
  });

  it("expires a hint if authentication completes after its deadline", async () => {
    vi.useFakeTimers(); vi.setSystemTime(1_000_000);
    const signedIn = account("one"); runtime.accounts = [signedIn];
    let finish!: (value: unknown) => void;
    runtime.redirect.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    history.replaceState({}, "", "/?returnTo=" + encodeURIComponent(destination));
    await bootstrap();
    vi.setSystemTime(1_000_000 + PUBLIC_RETURN_TTL);
    await act(async () => finish({ account: signedIn }));
    expect(document.querySelector(".post-sign-in")).toBeNull();
    expect(sessionStorage.getItem(PUBLIC_RETURN_KEY)).toBeNull();
  });

  it("removes an expired choice while the chooser is open", async () => {
    vi.useFakeTimers(); vi.setSystemTime(1_000_000);
    runtime.accounts = [account("one")]; runtime.active = runtime.accounts[0];
    savePublicReturn(destination, sessionStorage, 1_000_000 - PUBLIC_RETURN_TTL + 1000);
    await bootstrap();
    expect(document.querySelector(".post-sign-in__return")).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(1000));
    expect(document.querySelector(".post-sign-in__return")).toBeNull();
    expect(document.querySelector('[role="status"]')?.textContent).toContain("expired");
    expect(document.querySelector(".post-sign-in__portal")).not.toBeNull();
    expect(sessionStorage.getItem(PUBLIC_RETURN_KEY)).toBeNull();
  });

  it("clears pending navigation context on any Microsoft logout", async () => {
    history.replaceState({}, "", "/?returnTo=" + encodeURIComponent(destination));
    await bootstrap();
    expect(sessionStorage.getItem(PUBLIC_RETURN_KEY)).not.toBeNull();
    runtime.callback?.({ eventType: "msal:logoutStart" });
    expect(sessionStorage.getItem(PUBLIC_RETURN_KEY)).toBeNull();
  });

  it("continues bootstrap when access to sessionStorage is blocked", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
    await bootstrap();
    expect(runtime.initialize).toHaveBeenCalledOnce();
    expect(runtime.redirect).toHaveBeenCalledOnce();
    expect(document.querySelector("[data-portal]")).not.toBeNull();
  });
});
