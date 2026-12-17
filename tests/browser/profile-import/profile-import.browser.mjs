import { test as base, expect } from "playwright/test";

const origin = "http://127.0.0.1:4179";
const test = base.extend({
  page: async ({ page, context }, use) => {
    const unexpectedRequests = [], pageErrors = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api")) return route.continue();
      unexpectedRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort("blockedbyclient");
    });
    await context.routeWebSocket("**/*", socket => {
      const url = new URL(socket.url());
      if (url.origin === "ws://127.0.0.1:4179") socket.connectToServer();
      else { unexpectedRequests.push(`WebSocket ${url.origin}${url.pathname}`); socket.close(); }
    });
    page.on("pageerror", error => pageErrors.push(error.message));
    await use(page);
    expect(unexpectedRequests, "Browser must use only fixture assets; no API or external requests").toEqual([]);
    expect(pageErrors, "The real component must not raise browser page errors").toEqual([]);
  }
});

const fileInput = page => page.getByLabel("Choose proposal file", { exact: true });
// Match Chromium's computed accessible name; nested textarea text also appears in label.textContent.
const bioField = page => page.getByRole("textbox", { name: "Bio", exact: true });
const importer = page => page.getByRole("region", { name: "Review a profile proposal", exact: true });
const preview = page => page.locator(".account-import-preview");
const proposal = profile => ({ schemaVersion: "1.0.0", kind: "academy_basic_profile_proposal", status: "unverified_draft", profile });
const choose = (page, profile) => fileInput(page).setInputFiles({ name: "synthetic-proposal.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(proposal(profile))) });
const saveCount = page => page.evaluate(() => window.__profileAcceptance.snapshot().calls.filter(call => call.action === "save").length);

async function ready(page, label = "A") {
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue(`Existing learner ${label}`);
  await expect(fileInput(page)).toBeEnabled();
}
async function screenshot(page, info, name) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: "image/png" });
}
async function assertLayout(page, info) {
  const metrics = await page.evaluate(() => {
    const comparison = document.querySelector(".account-import-field dl");
    return {
      viewport: innerWidth, width: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      columns: getComputedStyle(comparison).gridTemplateColumns.split(" ").length,
      background: getComputedStyle(document.documentElement).getPropertyValue("--academy-bg").trim(),
      controls: [...document.querySelectorAll(".account-import input, .account-import button")].map(node => {
        const box = node.getBoundingClientRect(); return { left: box.left, right: box.right, height: box.height };
      })
    };
  });
  expect(metrics.width).toBeLessThanOrEqual(metrics.viewport + 1);
  expect(metrics.columns).toBe(metrics.viewport <= 560 ? 1 : 2);
  expect(metrics.background.toLowerCase()).toBe(info.project.use.colorScheme === "dark" ? "#111111" : "#ffffff");
  for (const control of metrics.controls) {
    expect(control.left).toBeGreaterThanOrEqual(-1);
    expect(control.right).toBeLessThanOrEqual(metrics.viewport + 1);
    expect(control.height).toBeGreaterThanOrEqual(44);
  }
}

test.beforeEach(async ({ page }) => { await page.goto("/"); await ready(page); });

test("@layout preview, keyboard Apply and explicit Save preserve existing and omitted values", async ({ page }, info) => {
  await page.getByLabel("Phone", { exact: true }).fill("Manually edited phone");
  await page.getByLabel("Location", { exact: true }).fill("Manually edited location");
  await choose(page, { displayName: "Proposed learner", bio: "A synthetic proposal for participant review." });
  await expect(preview(page)).toBeVisible();
  await expect(importer(page).getByRole("status")).toHaveText("Proposal ready to review. Your form is unchanged.");
  await expect(importer(page)).toContainText("Selected Microsoft account: learner@example.test");
  await expect(importer(page)).toContainText("Unverified draft · pending your review");
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("Existing learner A");
  await expect(bioField(page)).toHaveValue("Existing biography A");
  expect(await saveCount(page)).toBe(0);
  await assertLayout(page, info);
  await screenshot(page, info, "unverified-preview");

  await fileInput(page).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Apply to form", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(preview(page)).toHaveCount(0);
  await expect(fileInput(page)).toBeFocused();
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("Proposed learner");
  await expect(page.getByLabel("Phone", { exact: true })).toHaveValue("Manually edited phone");
  await expect(page.getByLabel("Location", { exact: true })).toHaveValue("Manually edited location");
  await expect(bioField(page)).toHaveValue("A synthetic proposal for participant review.");
  expect(await saveCount(page)).toBe(0);
  await expect(page.getByText("Only Save profile sends these details to your Academy account.", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Unsaved draft retained for this account/)).toBeVisible();
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(page.getByText("Your profile was saved to your Academy account.", { exact: true })).toBeVisible();
  const service = await page.evaluate(() => window.__profileAcceptance.snapshot());
  const writes = service.calls.filter(call => call.action === "save");
  expect(writes).toHaveLength(1);
  expect(writes[0].accountKey).toBe(service.keys.A);
  expect(writes[0].input).toEqual({ displayName: "Proposed learner", phone: "Manually edited phone", location: "Manually edited location", bio: "A synthetic proposal for participant review.", portalRole: "Instructor" });
  expect(service.records[service.keys.B].bio).toBe("Existing biography B");
});

test("@layout hostile and long text remain inert; keyboard Discard and invalid replacement do not edit", async ({ page }, info) => {
  const hostile = '<img src="https://example.invalid/proposal" onerror="window.__profilePayloadRan=true"><script>window.__profilePayloadRan=true</script>' + "x".repeat(3600);
  await choose(page, { displayName: "N".repeat(200), bio: hostile });
  await expect(preview(page)).toBeVisible();
  await expect(preview(page)).toContainText(hostile);
  await expect(preview(page).locator("img, script, iframe")).toHaveCount(0);
  expect(await page.evaluate(() => Boolean(window.__profilePayloadRan))).toBe(false);
  await assertLayout(page, info);
  await screenshot(page, info, "inert-text-and-responsive-comparison");
  await fileInput(page).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Discard proposal", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(fileInput(page)).toBeFocused();
  await expect(preview(page)).toHaveCount(0);
  await expect(bioField(page)).toHaveValue("Existing biography A");
  expect(await saveCount(page)).toBe(0);

  await choose(page, { bio: "A valid preview to replace" });
  await expect(preview(page)).toBeVisible();
  await choose(page, { bio: "Rejected proposal", portalRole: "Staff" });
  await expect(importer(page).getByRole("alert")).toContainText("only displayName, location and bio");
  await expect(preview(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Apply to form", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save profile", exact: true })).toBeDisabled();
  expect(await saveCount(page)).toBe(0);
});

for (const transition of ["Use tenant B", "Replace account client"]) {
  for (const outcome of ["resolve", "reject"]) {
    test(`delayed file ${outcome} is ignored after ${transition}`, async ({ page }) => {
      await page.evaluate(() => window.__profileAcceptance.delayNextFileRead());
      await choose(page, { bio: "Obsolete source proposal" });
      await expect(importer(page).getByText("Reading proposal…", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.__profileAcceptance.hasHeldFileRead())).toBe(true);
      await page.getByRole("button", { name: transition, exact: true }).click();
      await ready(page, transition === "Use tenant B" ? "B" : "A");
      await page.evaluate(async result => {
        await window.__profileAcceptance.finishFileRead(result);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, outcome);
      await expect(preview(page)).toHaveCount(0);
      await expect(importer(page).getByRole("alert")).toHaveCount(0);
      await expect(importer(page).getByText("Reading proposal…", { exact: true })).toHaveCount(0);
      await expect(bioField(page)).toHaveValue(transition === "Use tenant B" ? "Existing biography B" : "Existing biography A");
      const service = await page.evaluate(() => window.__profileAcceptance.snapshot());
      expect(service.calls.filter(call => call.action === "load")).toHaveLength(2);
      expect(service.keys.A).not.toBe(service.keys.B);
      expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
      expect(await saveCount(page)).toBe(0);
    });
  }
}

test("blocked tab storage keeps Apply as an unsaved page edit until explicit Save", async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(window, "sessionStorage", { configurable: true, get() { throw new DOMException("Synthetic blocked storage", "SecurityError"); } }));
  await page.reload(); await ready(page);
  await choose(page, { bio: "Synthetic proposal with blocked draft storage" });
  await expect(preview(page)).toBeVisible();
  await page.getByRole("button", { name: "Apply to form", exact: true }).click();
  await expect(bioField(page)).toHaveValue("Synthetic proposal with blocked draft storage");
  await expect(page.getByText(/Browser draft storage is unavailable/)).toBeVisible();
  expect(await saveCount(page)).toBe(0);
  await screenshot(page, info, "blocked-storage-unsaved-draft");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(page.getByText("Your profile was saved to your Academy account.", { exact: true })).toBeVisible();
  expect(await saveCount(page)).toBe(1);
});
