import React from "react";
import { createRoot } from "react-dom/client";
import type { IPublicClientApplication } from "@azure/msal-browser";
import "../../../src/styles.css";
import "../../../src/academy-brand-theme.css";
import { AccountPages } from "../../../src/AccountPages";
import { accounts, serviceSnapshot } from "./profile-api";

declare const PORTAL_PROFILE_BROWSER_ONLY: boolean;
if (typeof PORTAL_PROFILE_BROWSER_ONLY === "undefined" || !PORTAL_PROFILE_BROWSER_ONLY || window.location.origin !== "http://127.0.0.1:4179") {
  throw new Error("PORTAL_SYNTHETIC_PROFILE_ACCEPTANCE is available only through the loopback test server.");
}

let selected: "A" | "B" = "A";
let instance = {} as IPublicClientApplication;
let holdNextRead = false;
let heldRead: { text: Promise<string>; resolve: (value: string) => void; reject: (reason: Error) => void } | null = null;
const originalText = File.prototype.text;
File.prototype.text = function (this: File) {
  const text = originalText.call(this);
  if (!holdNextRead) return text;
  holdNextRead = false;
  return new Promise<string>((resolve, reject) => { heldRead = { text, resolve, reject }; });
};
const root = createRoot(document.getElementById("root")!);

function render() {
  const account = accounts[selected];
  root.render(<>
    <aside aria-label="Synthetic acceptance controls" style={{ padding: 12, borderBottom: "1px solid var(--academy-line)", overflowWrap: "anywhere" }}>
      <strong>Synthetic browser acceptance · no Microsoft sign-in</strong>
      <p style={{ margin: "8px 0" }}>Fixture tenant <span data-testid="fixture-tenant">{selected}</span>. Profile saves use memory only.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="button" onClick={() => { selected = "A"; render(); }}>Use tenant A</button>
        <button type="button" onClick={() => { selected = "B"; render(); }}>Use tenant B</button>
        <button type="button" onClick={() => { instance = {} as IPublicClientApplication; render(); }}>Replace account client</button>
      </div>
    </aside>
    <AccountPages page="profile" auth={{ instance, account }} profile={{ name: account.name!, username: account.username, tenantId: account.tenantId, roles: [], isAdmin: false, portalRole: "Student" }} activeRole="Student" />
  </>);
}

const control = {
  snapshot: serviceSnapshot,
  delayNextFileRead() { holdNextRead = true; },
  hasHeldFileRead() { return heldRead !== null; },
  async finishFileRead(outcome: "resolve" | "reject") {
    const pending = heldRead;
    if (!pending) throw new Error("No file read is pending");
    heldRead = null;
    if (outcome === "reject") pending.reject(new Error("Synthetic delayed read failure"));
    else pending.resolve(await pending.text);
  }
};
declare global { interface Window { __profileAcceptance: typeof control; __profilePayloadRan?: boolean } }
window.__profileAcceptance = control;
render();
