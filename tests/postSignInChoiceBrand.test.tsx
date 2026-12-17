// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PostSignInChoice } from "../src/PostSignInChoice";

it("retains the canonical light/dark Academy marks and accessible destination choice after sign-in", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const destination = "https://www.skunkworksacademy.com/courses/?q=cloud#requirements";
  try {
    act(() => root.render(<PostSignInChoice returnTo={destination} expiresAt={Date.now() + 60_000} onReturn={vi.fn()} onPortal={vi.fn()} />));
    const brand = host.querySelector(".post-sign-in__brand")!;
    expect(brand.textContent).toBe("Skunkworks Academy");
    expect(brand.querySelector('img.academy-entry-logo-light[src="/images/academy-mark-black.png"][alt=""]')).not.toBeNull();
    expect(brand.querySelector('img.academy-entry-logo-dark[src="/images/academy-mark-white.png"][alt=""]')).not.toBeNull();
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(document.activeElement).toBe(host.querySelector("h1"));
    expect(host.querySelectorAll("a[href]")).toHaveLength(1);
    expect(host.querySelector<HTMLAnchorElement>("a")?.href).toBe(destination);
    expect(host.querySelector("button")?.textContent).toContain("Open my portal");
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
