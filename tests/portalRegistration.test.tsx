// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PortalLanding } from "../src/landing-page";

describe("Microsoft learner registration entry", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function button(label: string) {
    const element = [...host.querySelectorAll("button")].find(item => item.textContent?.trim() === label);
    if (!element) throw new Error(`Missing button: ${label}`);
    return element;
  }

  it("uses the registration callback once and locks both actions during the same Microsoft redirect", () => {
    const signIn = vi.fn();
    const register = vi.fn(() => new Promise<void>(() => {}));
    act(() => root.render(<PortalLanding onSignIn={signIn} onRegister={register} />));

    const registration = button("Create learner profile");
    const signInButton = button("Sign in with Microsoft");
    act(() => { registration.click(); signInButton.click(); registration.click(); });

    expect(register).toHaveBeenCalledOnce();
    expect(signIn).not.toHaveBeenCalled();
    expect(registration.disabled).toBe(true);
    expect(signInButton.disabled).toBe(true);
    expect(host.querySelector('input[type="password"]')).toBeNull();
    expect(host.textContent).toContain("Learning access is assigned by the Academy or your organisation");
    expect(host.textContent).toContain("saving your profile requires your consent");
    const signup = host.querySelector<HTMLAnchorElement>('a[href="https://signup.live.com/"]');
    expect(signup?.rel).toContain("noopener");
    expect(signup?.rel).toContain("noreferrer");
  });

  it("announces a failed registration redirect and permits a sign-in retry", async () => {
    const register = vi.fn().mockRejectedValue(new Error("Microsoft redirect unavailable"));
    const signIn = vi.fn(() => new Promise<void>(() => {}));
    vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => root.render(<PortalLanding onSignIn={signIn} onRegister={register} />));

    await act(async () => button("Create learner profile").click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Microsoft sign-in could not start");
    expect(button("Create learner profile").disabled).toBe(false);
    expect(button("Sign in with Microsoft").disabled).toBe(false);

    act(() => button("Sign in with Microsoft").click());
    expect(signIn).toHaveBeenCalledOnce();
    expect(register).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("uses the existing Microsoft callback when no separate registration callback is supplied", () => {
    const signIn = vi.fn(() => new Promise<void>(() => {}));
    act(() => root.render(<PortalLanding onSignIn={signIn} />));
    act(() => button("Create learner profile").click());
    expect(signIn).toHaveBeenCalledOnce();
  });

  it("retains Jobs sign-in and candidate consent without exposing learner registration", () => {
    const signIn = vi.fn();
    const register = vi.fn();
    act(() => root.render(<PortalLanding jobs onSignIn={signIn} onRegister={register} />));

    expect(host.querySelector("h1")?.textContent).toBe("Academy Jobs");
    expect(host.textContent).toContain("You choose which details to save in your jobs profile");
    expect(host.textContent).not.toContain("Create learner profile");
    expect(host.querySelectorAll("button")).toHaveLength(1);
    act(() => button("Sign in with Microsoft").click());
    expect(signIn).toHaveBeenCalledOnce();
    expect(register).not.toHaveBeenCalled();
  });
});
