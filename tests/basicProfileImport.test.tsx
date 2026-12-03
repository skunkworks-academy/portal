// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";
import { AccountPages } from "../src/AccountPages";
import { profileDraftKey } from "../src/account-profile";
import { portalAccountKey } from "../src/jobs/account";
import type { PortalProfile, PortalProfileInput } from "../src/types";

const api = vi.hoisted(() => ({ myProfile: vi.fn(), updateProfile: vi.fn() }));
vi.mock("../src/api", () => ({ portalApi: api }));

const home: AccountInfo = {
  homeAccountId: "synthetic-home-account", localAccountId: "synthetic-home-object",
  tenantId: "synthetic-home-tenant", environment: "login.windows.net", username: "learner@example.test"
};
// A tenant switch can retain the homeAccountId and username.
const guest: AccountInfo = { ...home, localAccountId: "synthetic-guest-object", tenantId: "synthetic-guest-tenant" };
const instance = {} as IPublicClientApplication;
const saved: PortalProfile = {
  id: "synthetic-profile", objectId: "synthetic-subject", displayName: "Existing learner",
  phone: "555-0100", location: "Cape Town", bio: "Existing biography", portalRole: "Staff",
  email: "learner@example.test", cvFileName: "", updatedAt: "2026-12-03"
};
let host: HTMLDivElement, root: Root, mounted: boolean;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function proposal(profile: Record<string, unknown>) {
  return JSON.stringify({ schemaVersion: "1.0.0", kind: "academy_basic_profile_proposal", status: "unverified_draft", profile });
}

function proposalFile(text: string, read?: () => Promise<string>) {
  const file = new File([text], "synthetic-proposal.json", { type: "application/json" });
  const readText = vi.fn(read ?? (() => Promise.resolve(text)));
  // jsdom versions differ in File.text support; make the asynchronous boundary explicit.
  Object.defineProperty(file, "text", { configurable: true, value: readText });
  return { file, readText };
}

async function render(account = home, authInstance = instance) {
  await act(async () => root.render(<AccountPages page="profile" auth={{ instance: authInstance, account }}
    profile={{ name: "Identity learner", username: account.username, tenantId: account.tenantId, roles: [], isAdmin: false, portalRole: "Student" }} activeRole="Student" />));
}

const importer = () => host.querySelector<HTMLElement>(".account-import")!;
const fileInput = () => host.querySelector<HTMLInputElement>('input[type="file"]')!;
const preview = () => host.querySelector(".account-import-preview");
const profileForm = () => host.querySelector<HTMLFormElement>("form")!;
const fields = () => ({
  displayName: host.querySelector<HTMLInputElement>('input[autocomplete="nickname"]')!,
  phone: host.querySelector<HTMLInputElement>('input[type="tel"]')!,
  location: host.querySelector<HTMLInputElement>('input[autocomplete="address-level2"]')!,
  bio: host.querySelector<HTMLTextAreaElement>("textarea")!
});
const values = () => Object.fromEntries(Object.entries(fields()).map(([key, field]) => [key, field.value]));
const draft = (account = home) => sessionStorage.getItem(profileDraftKey(portalAccountKey(account)));
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.trim() === label)!;

async function choose(file: File) {
  const input = fileInput();
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
}

async function click(label: string) {
  const target = button(label);
  expect(target, `Expected button: ${label}`).toBeTruthy();
  await act(async () => { target.click(); });
}

function edit(field: HTMLInputElement | HTMLTextAreaElement, text: string) {
  act(() => {
    const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit() {
  await act(async () => { profileForm().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}

async function finishRead(pending: ReturnType<typeof deferred<string>>, outcome: "resolve" | "reject") {
  await act(async () => {
    if (outcome === "resolve") pending.resolve(proposal({ bio: "Obsolete proposal from a cancelled read" }));
    else pending.reject(new Error("Obsolete read failure"));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear(); localStorage.clear();
  api.myProfile.mockReset().mockResolvedValue(saved);
  api.updateProfile.mockReset().mockImplementation(async (input: PortalProfileInput) => ({ ...saved, ...input }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host); mounted = true;
});

afterEach(() => {
  if (mounted) act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("basic profile proposal in the real account page", () => {
  it("previews plain text in the selected account context without editing, storing or saving", async () => {
    await render();
    const before = values();
    const text = '<img src="invalid" onerror="alert(1)"> & <script>synthetic()</script>';
    const input = proposalFile(proposal({ bio: text }));
    await choose(input.file);

    expect(input.readText).toHaveBeenCalledTimes(1);
    expect(preview()?.textContent).toContain(text);
    expect(importer().querySelector("img, script, iframe")).toBeNull();
    expect(importer().textContent).toContain(`Selected Microsoft account: ${home.username}`);
    expect(importer().textContent).toContain("Unverified draft · pending your review");
    expect([...importer().querySelectorAll('[role="status"]')].some(element => element.textContent === "Proposal ready to review. Your form is unchanged.")).toBe(true);
    expect(values()).toEqual(before);
    expect(draft()).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(api.myProfile).toHaveBeenCalledTimes(1);
    expect(api.updateProfile).not.toHaveBeenCalled();
    expect(button("Save profile").disabled).toBe(true);
    expect(fileInput().value).toBe("");
  });

  it("applies only supplied fields, preserving current phone and omitted edits until the existing Save action", async () => {
    await render();
    edit(fields().phone, "555-0199");
    await choose(proposalFile(proposal({ displayName: "Proposed learner", bio: "Proposed biography" })).file);
    edit(fields().location, "Durban");
    await click("Apply to form");

    const expected = { displayName: "Proposed learner", phone: "555-0199", location: "Durban", bio: "Proposed biography" };
    expect(values()).toEqual(expected);
    expect(preview()).toBeNull();
    expect(document.activeElement).toBe(fileInput());
    expect(JSON.parse(draft()!).fields).toEqual(expected);
    expect(host.textContent).toContain("Proposal applied to your form");
    expect(host.textContent).not.toContain("Your profile was saved");
    expect(api.updateProfile).not.toHaveBeenCalled();
    expect(api.myProfile).toHaveBeenCalledTimes(1);

    await submit();
    expect(api.updateProfile).toHaveBeenCalledTimes(1);
    expect(api.updateProfile.mock.calls[0][0]).toEqual({ ...expected, portalRole: "Staff" });
    expect(api.updateProfile.mock.calls[0][1]).toEqual({ instance, account: home });
    expect(api.myProfile).toHaveBeenCalledTimes(1);
    expect(draft()).toBeNull();
    expect(host.textContent).toContain("Your profile was saved to your Academy account.");
  });

  it("does not create edits for a proposal already matching the current form", async () => {
    await render();
    await choose(proposalFile(proposal({ displayName: saved.displayName, location: saved.location, bio: saved.bio })).file);
    expect(button("Apply to form").disabled).toBe(true);
    expect(importer().textContent).toContain("All proposed values already match your form.");
    await click("Apply to form");
    expect(draft()).toBeNull();
    expect(button("Save profile").disabled).toBe(true);
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it("discards a completed preview without changing the form and restores keyboard focus", async () => {
    await render();
    const before = values();
    await choose(proposalFile(proposal({ bio: "Discard this proposal" })).file);
    await click("Discard proposal");
    expect(preview()).toBeNull();
    expect(values()).toEqual(before);
    expect(importer().textContent).toContain("Proposal discarded. Your form is unchanged.");
    expect(document.activeElement).toBe(fileInput());
    expect(draft()).toBeNull();
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it("rejects a second file and removes the earlier valid preview so it cannot be applied", async () => {
    await render();
    await choose(proposalFile(proposal({ bio: "First valid proposal" })).file);
    expect(preview()).not.toBeNull();
    await choose(proposalFile(proposal({ bio: "Second proposal", phone: null })).file);
    expect(importer().querySelector('[role="alert"]')?.textContent).toContain("only displayName, location and bio");
    expect(preview()).toBeNull();
    expect(button("Apply to form")).toBeUndefined();
    expect(fields().bio.value).toBe(saved.bio);
    expect(draft()).toBeNull();
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it("blocks file reads while the initial profile is loading, including a dispatched change event", async () => {
    const load = deferred<PortalProfile | null>();
    api.myProfile.mockReturnValue(load.promise);
    await render();
    expect(fileInput().disabled).toBe(true);
    const input = proposalFile(proposal({ bio: "Must wait for load" }));
    await choose(input.file);
    expect(input.readText).not.toHaveBeenCalled();
    expect(preview()).toBeNull();
    await act(async () => { load.resolve(saved); });
    expect(fileInput().disabled).toBe(false);
    expect(fields().bio.value).toBe(saved.bio);
    expect(draft()).toBeNull();
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it("keeps import unavailable after a failed load and enables it only after a successful retry", async () => {
    api.myProfile.mockRejectedValueOnce(new Error("Synthetic load failure"));
    await render();
    expect(fileInput().disabled).toBe(true);
    const input = proposalFile(proposal({ bio: "Not ready" }));
    await choose(input.file);
    expect(input.readText).not.toHaveBeenCalled();
    expect(preview()).toBeNull();
    await click("Retry loading profile");
    expect(fileInput().disabled).toBe(false);
    expect(input.readText).not.toHaveBeenCalled();
    expect(draft()).toBeNull();
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it("blocks Apply and new reads during saving, then applies to the form without starting another save", async () => {
    const save = deferred<PortalProfile>();
    api.updateProfile.mockReturnValue(save.promise);
    await render();
    await choose(proposalFile(proposal({ displayName: "Name from proposal" })).file);
    edit(fields().bio, "Earlier manual edit");
    await submit();
    expect(button("Apply to form").disabled).toBe(true);
    expect(fileInput().disabled).toBe(true);
    const second = proposalFile(proposal({ bio: "Should not be read during save" }));
    await choose(second.file);
    await click("Apply to form");
    expect(second.readText).not.toHaveBeenCalled();
    expect(fields().displayName.value).toBe(saved.displayName);
    expect(api.updateProfile).toHaveBeenCalledTimes(1);

    await act(async () => { save.resolve({ ...saved, bio: "Earlier manual edit" }); });
    expect(button("Apply to form").disabled).toBe(false);
    await click("Apply to form");
    expect(fields().displayName.value).toBe("Name from proposal");
    expect(fields().bio.value).toBe("Earlier manual edit");
    expect(api.updateProfile).toHaveBeenCalledTimes(1);
    expect(JSON.parse(draft()!).fields.displayName).toBe("Name from proposal");
  });

  it("keeps a read completing during save unapplied and restores focus to the heading when discarded", async () => {
    const read = deferred<string>();
    const save = deferred<PortalProfile>();
    api.updateProfile.mockReturnValue(save.promise);
    await render();
    await choose(proposalFile(proposal({ bio: "Pending proposal" }), () => read.promise).file);
    edit(fields().phone, "555-0111");
    await submit();
    await act(async () => { read.resolve(proposal({ bio: "Pending proposal" })); });
    expect(preview()).not.toBeNull();
    expect(button("Apply to form").disabled).toBe(true);
    expect(fields().bio.value).toBe(saved.bio);
    await click("Discard proposal");
    expect(document.activeElement).toBe(importer().querySelector("h3"));
    expect(preview()).toBeNull();
    expect(api.updateProfile).toHaveBeenCalledTimes(1);
    await act(async () => { save.resolve({ ...saved, phone: "555-0111" }); });
    expect(fields().bio.value).toBe(saved.bio);
    expect(draft()).toBeNull();
  });

  it.each(["resolve", "reject"] as const)("ignores a pending read that later %ss after Discard", async outcome => {
    const read = deferred<string>();
    await render();
    await choose(proposalFile(proposal({ bio: "Pending" }), () => read.promise).file);
    expect(importer().textContent).toContain("Reading proposal…");
    await click("Discard proposal");
    expect(document.activeElement).toBe(fileInput());
    await finishRead(read, outcome);
    expect(preview()).toBeNull();
    expect(importer().querySelector('[role="alert"]')).toBeNull();
    expect(fields().bio.value).toBe(saved.bio);
    expect(importer().textContent).toContain("Proposal discarded. Your form is unchanged.");
    expect(draft()).toBeNull();
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)("ignores a pending read that later %ss after switching tenant profiles", async outcome => {
    const read = deferred<string>();
    await render(home);
    await choose(proposalFile(proposal({ bio: "Home tenant proposal" }), () => read.promise).file);
    await render(guest);
    await finishRead(read, outcome);
    expect(api.myProfile).toHaveBeenCalledTimes(2);
    expect(api.myProfile.mock.calls[1][0].account).toBe(guest);
    expect(preview()).toBeNull();
    expect(importer().querySelector('[role="alert"]')).toBeNull();
    expect(importer().textContent).not.toContain("Reading proposal…");
    expect(fields().bio.value).toBe(saved.bio);
    expect(draft(home)).toBeNull();
    expect(draft(guest)).toBeNull();
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)("ignores a pending read that later %ss after same-account controller replacement", async outcome => {
    const read = deferred<string>();
    const replacementInstance = {} as IPublicClientApplication;
    await render(home, instance);
    await choose(proposalFile(proposal({ bio: "Previous controller proposal" }), () => read.promise).file);
    await render(home, replacementInstance);
    await finishRead(read, outcome);
    expect(api.myProfile).toHaveBeenCalledTimes(2);
    expect(api.myProfile.mock.calls[1][0]).toEqual({ instance: replacementInstance, account: home });
    expect(preview()).toBeNull();
    expect(importer().querySelector('[role="alert"]')).toBeNull();
    expect(importer().textContent).not.toContain("Reading proposal…");
    expect(fields().bio.value).toBe(saved.bio);
    expect(draft()).toBeNull();
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)("ignores a pending read that later %ss after the account page unmounts", async outcome => {
    const read = deferred<string>();
    await render();
    await choose(proposalFile(proposal({ bio: "Unmounted proposal" }), () => read.promise).file);
    act(() => root.unmount()); mounted = false;
    await finishRead(read, outcome);
    expect(host.childElementCount).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
    expect(api.myProfile).toHaveBeenCalledTimes(1);
    expect(api.updateProfile).not.toHaveBeenCalled();
  });
});
