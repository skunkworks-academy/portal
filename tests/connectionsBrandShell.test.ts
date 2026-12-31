// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validatePublicReturnUrl } from "../src/public-return";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = (path: string) => readFileSync(resolve(repo, path), "utf8");
const shell = source("connections/assets/brand-shell.js")
  .replace('import { validatePublicReturnUrl } from "../../src/public-return";', "");
const app = source("connections/assets/app.js").replace(/^import .+;\s*$/gm, "");

function bootShell() {
  // Execute the production entry in the DOM with its real URL validator.
  new Function("validatePublicReturnUrl", shell)(validatePublicReturnUrl);
}

afterEach(() => {
  document.body.innerHTML = "";
  document.body.className = "";
  delete document.body.dataset.swaThemeScope;
  document.head.querySelectorAll("script[data-skunkworks-global-nav]").forEach(script => script.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Connections canonical navigation fallback", () => {
  it("keeps working navigation when the shared script fails and replaces it even after thirty seconds", async () => {
    const html = source("connections/index.html");
    document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)![1];
    const fallback = document.querySelector<HTMLElement>('header[data-fallback-header="true"]')!;
    let preservedAtRequest = false;
    const append = document.head.append.bind(document.head);
    vi.spyOn(document.head, "append").mockImplementation((...nodes) => {
      preservedAtRequest = fallback.hasAttribute("data-sk-preserve-header");
      append(...nodes);
    });
    vi.useFakeTimers();
    bootShell();
    new Function(app)();

    const request = document.querySelector<HTMLScriptElement>("script[data-skunkworks-global-nav]")!;
    expect(preservedAtRequest).toBe(true);
    request.dispatchEvent(new Event("error"));
    expect(fallback.isConnected).toBe(true);
    const toggle = fallback.querySelector<HTMLButtonElement>(".global-menu-toggle")!;
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(fallback.querySelectorAll("nav a[href]").length).toBeGreaterThan(0);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);

    vi.advanceTimersByTime(35_000);
    expect(fallback.isConnected).toBe(true);
    toggle.click();
    const canonical = document.createElement("header");
    canonical.className = "swa-global-nav";
    document.body.prepend(canonical);
    await Promise.resolve();

    expect(fallback.isConnected).toBe(false);
    expect(canonical.isConnected).toBe(true);
    expect(document.body.classList.contains("menu-open")).toBe(false);
    expect(document.querySelectorAll("script[data-skunkworks-global-nav]")).toHaveLength(1);
  });

  it("removes an obsolete fallback immediately when the canonical header already exists", () => {
    document.body.innerHTML = '<header class="swa-global-nav"></header><header data-fallback-header="true"></header><main id="main"></main>';
    bootShell();
    expect(document.querySelector('header[data-fallback-header="true"]')).toBeNull();
    expect(document.querySelectorAll("header.swa-global-nav")).toHaveLength(1);
  });
});
