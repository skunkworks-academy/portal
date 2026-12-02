// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountInfo } from "@azure/msal-browser";

const runtime = vi.hoisted(() => ({
  active: null as AccountInfo | null,
  accounts: [] as AccountInfo[],
  initialize: vi.fn(), handleRedirectPromise: vi.fn(), setActiveAccount: vi.fn(),
  getActiveAccount: vi.fn(), getAllAccounts: vi.fn(), render: vi.fn()
}));
vi.mock("@azure/msal-browser", () => ({
  EventType: { LOGOUT_START: "msal:logoutStart" },
  PublicClientApplication: class {
    addEventCallback = vi.fn();
    initialize = runtime.initialize;
    handleRedirectPromise = runtime.handleRedirectPromise;
    setActiveAccount = runtime.setActiveAccount;
    getActiveAccount = runtime.getActiveAccount;
    getAllAccounts = runtime.getAllAccounts;
  }
}));
vi.mock("react-dom/client", () => ({ default: { createRoot: () => ({ render: runtime.render }) } }));
vi.mock("@azure/msal-react", () => ({ MsalProvider: () => null }));
vi.mock("../src/App", () => ({ App: () => null }));
vi.mock("../src/SkunkieCompanion", () => ({ SkunkieCompanion: () => null }));
vi.mock("../src/instructor-account-navigation", () => ({}));
vi.mock("../src/staff-account-navigation", () => ({}));
vi.mock("../src/workspace-card-navigation", () => ({}));
vi.mock("../src/form-field-metadata", () => ({}));

const account = (id: string): AccountInfo => ({
  homeAccountId: id, localAccountId: id, tenantId: "test-tenant",
  environment: "login.windows.net", username: `${id}@example.test`
});
const a = account("a"), b = account("b");
const navigation = () => document.querySelector('script[data-skunkworks-global-nav="v9"]');
async function bootstrap() {
  await import("../src/main");
  await vi.waitFor(() => expect(runtime.render).toHaveBeenCalledOnce());
}
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks();
  document.body.innerHTML = '<div id="root"></div>'; navigation()?.remove();
  history.replaceState({}, "", "/");
  runtime.active = null; runtime.accounts = [];
  runtime.initialize.mockResolvedValue(undefined);
  runtime.handleRedirectPromise.mockResolvedValue(null);
  runtime.getActiveAccount.mockImplementation(() => runtime.active);
  runtime.getAllAccounts.mockImplementation(() => runtime.accounts);
  runtime.setActiveAccount.mockImplementation((value: AccountInfo) => { runtime.active = value; });
});
afterEach(() => { navigation()?.remove(); document.body.innerHTML = ""; });

describe("Portal bootstrap preserves Microsoft account selection", () => {
  it("uses the redirect-selected account when another account is cached first", async () => {
    runtime.accounts = [a, b]; runtime.active = a;
    runtime.handleRedirectPromise.mockResolvedValue({ account: b });
    await bootstrap();
    expect(runtime.active).toBe(b);
    expect(runtime.setActiveAccount.mock.calls.every(([selected]) => selected === b)).toBe(true);
    expect(navigation()).not.toBeNull();
  });

  it("keeps an existing explicit active account across a normal reload", async () => {
    runtime.accounts = [a, b]; runtime.active = b;
    await bootstrap();
    expect(runtime.setActiveAccount).toHaveBeenCalledExactlyOnceWith(b);
    expect(navigation()).not.toBeNull();
  });

  it("does not silently select the first account from an ambiguous cache", async () => {
    runtime.accounts = [a, b];
    await bootstrap();
    expect(runtime.setActiveAccount).not.toHaveBeenCalled();
    expect(navigation()).toBeNull();
  });

  it("does not fall back to a different account when the explicit account is absent", async () => {
    runtime.accounts = [a]; runtime.active = b;
    await bootstrap();
    expect(runtime.setActiveAccount).not.toHaveBeenCalled();
    expect(navigation()).toBeNull();
  });

  it("keeps an explicitly active single account usable", async () => {
    runtime.accounts = [a]; runtime.active = a;
    await bootstrap();
    expect(runtime.setActiveAccount).toHaveBeenCalledExactlyOnceWith(a);
    expect(navigation()).not.toBeNull();
  });

  it("does not replace a removed active account with the one remaining cached account", async () => {
    // MSAL returns null when its former active account is no longer cached.
    runtime.accounts = [a]; runtime.active = null;
    await bootstrap();
    expect(runtime.setActiveAccount).not.toHaveBeenCalled();
    expect(navigation()).toBeNull();
  });

  it("does not substitute a cached account while the redirect account is unavailable", async () => {
    runtime.accounts = [a]; runtime.handleRedirectPromise.mockResolvedValue({ account: b });
    await bootstrap();
    expect(runtime.setActiveAccount).toHaveBeenCalledExactlyOnceWith(b);
    expect(navigation()).toBeNull();
  });
});
