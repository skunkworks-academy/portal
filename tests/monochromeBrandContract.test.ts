import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
const read = (file: string) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
describe("commit-pinned Group monochrome-first contract", () => {
  const source = read("src/assets/group-tokens-d38846f13d57.css");
  it("preserves the canonical blob and limits adaptation to theme selectors", () => {
    expect(createHash("sha1").update("blob " + Buffer.byteLength(source) + "\0").update(source).digest("hex")).toBe("30d32113d811cc7ac52312518290a800fcb239cc");
    expect(read("src/assets/group-token-adapter.css")).toBe("/* Academy Portal adapter for d38846f13d5759efa0a51406208cb8aabc1aa842; explicit data-theme wins, then data-swa-theme, then OS. */\n" + source.replace(":root[data-theme='dark']", ":root[data-theme='dark'], :root:not([data-theme='light']):not([data-theme='dark'])[data-swa-theme='dark']").replace(":root:not([data-theme])", ":root:not([data-theme='light']):not([data-theme='dark']):not([data-swa-theme='light'])"));
  });
  it("uses neutral structural defaults and a paired foreground", () => {
    for (const [file, pattern] of [
      ["src/academy-brand-theme.css", /--academy-accent: var\(--sk-action\)/],
      ["src/academy-brand-theme.css", /--academy-on-action: var\(--sk-on-action\)/],
      ["src/portal-entry-theme.css", /--entry-on-action: var\(--sw-on-action\)/],
      ["src/academy-workspace.css", /\.aw-welcome\{[^}]*background:var\(--sk-group-carbon\)/],
      ["src/student-experience.css", /\.student-hero-card\{background:var\(--sk-group-carbon\)/],
      ["src/jobs/workspace.css", /\.jw-coach\s*\{[^}]*background:var\(--sk-group-carbon\)/],
    ] as const) expect(read(file)).toMatch(pattern);
  });
  it("retains distinct learner-selected palettes", () => {
    const css = read("src/learner-discovery.css");
    for (const [palette, value] of [["teal","#0f766e"],["amber","#92400e"],["contrast","#1d4ed8"]]) {
      expect(css).toContain(`data-learner-palette="${palette}"] { --student-accent: ${value}; --student-on-accent: #fff;`);
    }
  });
});
