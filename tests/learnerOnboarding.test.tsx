// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LearnerOnboardingGate, hasSavedLearnerJourney, onboardingDraftKey, confirmsLearnerSubmission, learnerSubjectForAccount } from "../src/LearnerOnboardingGate";
import type { AccountInfo } from "@azure/msal-browser";
import { portalAccountKey } from "../src/jobs/account";
const identity = (id: string) => portalAccountKey({ homeAccountId: id, localAccountId: id } as AccountInfo);
import { createLearnerJourney, journeyQuestions } from "../src/learner-assessment/journey";
import type { SkunkieLearnerProfile, SkunkieLearnerAssessment } from "../src/learner-assessment/model";
const auth = vi.hoisted(() => ({ accounts: [{ homeAccountId: "a", localAccountId: "a" }], instance: { getActiveAccount: vi.fn() } }));
const api = vi.hoisted(() => ({ mySkunkieAssessment: vi.fn(), saveSkunkieAssessment: vi.fn(), deleteSkunkieAssessment: vi.fn() }));
vi.mock("@azure/msal-react", () => ({ useMsal: () => auth }));
vi.mock("../src/api", () => ({ portalApi: api }));
const assessment: SkunkieLearnerAssessment = { schemaVersion: 1, assessmentId: "assessment-test", updatedAt: "2026-11-05", consentToStore: true, studyGoal: "skills", preferredApproaches: ["hands_on"], preferredSessionMinutes: 30, selfRatedConfidence: 3, interests: ["network"], supportNeeds: [] };
const journey = createLearnerJourney({ version: 1, workspaceConfiguration: { sessionMinutes: 30, difficulty: "foundation", helpLevel: "guided", preferredOrder: "concept-first", practiceProportion: 50 }, checkAnswers: journeyQuestions.map(question => ({ questionId: question.id, questionVersion: 1, answerId: "not-sure" })) });
const saved: SkunkieLearnerProfile = { schemaVersion: 1, learnerSubject: "a", updatedAt: "2026-11-05", assessment: { ...assessment, journey }, aptitudeEvidence: [] };
let host: HTMLDivElement; let root: Root;
function Gate({ enabled = true }: { enabled?: boolean }) { return <LearnerOnboardingGate enabled={enabled}>{(profile, edit) => <div><p data-testid="workspace">Workspace {profile?.learnerSubject}</p><button onClick={edit}>Edit setup</button></div>}</LearnerOnboardingGate>; }
async function render(enabled = true) { await act(async () => root.render(<Gate enabled={enabled} />)); }
async function submit() { await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); }
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  auth.accounts = [{ homeAccountId: "a", localAccountId: "a" }]; api.mySkunkieAssessment.mockReset().mockResolvedValue(null); api.saveSkunkieAssessment.mockReset(); sessionStorage.clear(); localStorage.clear();
  auth.instance.getActiveAccount.mockReset().mockReturnValue(auth.accounts[0]);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
describe("durable first-run learner setup", () => {
  it("retains saved answers after failed deletion and clears the shared plan after confirmed deletion", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    api.mySkunkieAssessment.mockResolvedValue(saved);
    api.deleteSkunkieAssessment.mockReset().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
    await render();
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Edit setup")!.click());
    const remove = () => [...host.querySelectorAll("button")].find(button => button.textContent === "Delete saved learner setup")!;
    await act(async () => remove().click());
    expect(host.textContent).toContain("Deletion could not be confirmed");
    expect(host.textContent).toContain("Keep my saved plan");
    await act(async () => remove().click());
    expect(host.textContent).toContain("Your saved learner setup was deleted");
    expect(host.querySelector('[data-testid="workspace"]')).toBeNull();
    expect(host.textContent).not.toContain("Keep my saved plan");
    expect(JSON.parse(sessionStorage.getItem(onboardingDraftKey(identity("a")))!).assessment.interests).toEqual([]);
    confirm.mockRestore();
  });
  it("opens only a confirmed saved journey, never browser-only or old preference records", async () => {
    expect(hasSavedLearnerJourney({} as SkunkieLearnerProfile)).toBe(false);
    expect(hasSavedLearnerJourney({ ...saved, assessment })).toBe(false);
    sessionStorage.setItem(onboardingDraftKey(identity("a")), JSON.stringify({ step: 3, assessment, journey, consent: true }));
    await render(); expect(host.querySelector('[data-testid="workspace"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false);
    expect(host.textContent).toContain("Review and save");
  });
  it("retains draft and gate on failed save, then opens only after server confirms journey", async () => {
    sessionStorage.setItem(onboardingDraftKey(identity("a")), JSON.stringify({ step: 3, assessment, journey, consent: false }));
    api.saveSkunkieAssessment.mockRejectedValueOnce(Error("offline")).mockImplementationOnce(async (input: SkunkieLearnerAssessment) => ({ ...saved, assessment: input }));
    await render(); act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await submit();
    expect(host.querySelector('[data-testid="workspace"]')).toBeNull(); expect(host.textContent).toContain("answers are still here"); expect(sessionStorage.getItem(onboardingDraftKey(identity("a")))).not.toBeNull();
    await submit(); expect(host.querySelector('[data-testid="workspace"]')?.textContent).toContain("Workspace a"); expect(sessionStorage.getItem(onboardingDraftKey(identity("a")))).toBeNull();
  });
  it("rejects a response from an older server that stripped the journey", async () => {
    sessionStorage.setItem(onboardingDraftKey(identity("a")), JSON.stringify({ step: 3, assessment, journey, consent: false }));
    api.saveSkunkieAssessment.mockResolvedValue({ ...saved, assessment }); await render();
    act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await submit();
    expect(host.querySelector('[data-testid="workspace"]')).toBeNull(); expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });
  it("does not save defaults if the existing account profile failed to load", async () => {
    api.mySkunkieAssessment.mockRejectedValue(Error("blocked")); await render();
    expect(host.textContent).toContain("Retry account check"); expect(api.saveSkunkieAssessment).not.toHaveBeenCalled(); expect(host.querySelector('[data-testid="workspace"]')).toBeNull();
    expect(host.querySelector<HTMLFieldSetElement>("form > fieldset")?.disabled).toBe(true);
  });
  it("does not let a late account-A result open the account-B workspace", async () => {
    let resolveA!: (profile: SkunkieLearnerProfile) => void;
    api.mySkunkieAssessment.mockImplementationOnce(() => new Promise(resolve => { resolveA = resolve; })).mockResolvedValueOnce(null);
    await render(); auth.accounts = [{ homeAccountId: "b", localAccountId: "b" }]; auth.instance.getActiveAccount.mockReturnValue(auth.accounts[0]); await render(); await act(async () => resolveA(saved));
    expect(host.querySelector('[data-testid="workspace"]')).toBeNull(); expect(host.textContent).toContain("What would you like");
  });
  it("loads and saves the selected Microsoft account when another account is first in cache", async () => {
    const selected = { homeAccountId: "b", localAccountId: "b" };
    auth.accounts = [auth.accounts[0], selected]; auth.instance.getActiveAccount.mockReturnValue(selected);
    sessionStorage.setItem(onboardingDraftKey(identity("a")), JSON.stringify({ step: 3, assessment: { ...assessment, notes: "Private A draft" }, journey, consent: false }));
    sessionStorage.setItem(onboardingDraftKey(identity("b")), JSON.stringify({ step: 3, assessment, journey, consent: false }));
    api.saveSkunkieAssessment.mockImplementationOnce(async (input: SkunkieLearnerAssessment) => ({ ...saved, learnerSubject: "b", assessment: input }));
    await render();
    expect(api.mySkunkieAssessment.mock.calls[0][0].account).toBe(selected);
    expect(host.textContent).not.toContain("Private A draft");
    act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await submit();
    expect(api.saveSkunkieAssessment.mock.calls[0][1].account).toBe(selected);
    expect(host.querySelector('[data-testid="workspace"]')?.textContent).toContain("Workspace b");
    expect(sessionStorage.getItem(onboardingDraftKey(identity("a")))).toContain("Private A draft");
    expect(sessionStorage.getItem(onboardingDraftKey(identity("b")))).toBeNull();
  });
  it("aborts the old profile request when only active-account selection changes", async () => {
    const a = auth.accounts[0], b = { homeAccountId: "b", localAccountId: "b" };
    auth.accounts = [a, b]; auth.instance.getActiveAccount.mockReturnValue(a);
    let resolveA!: (profile: SkunkieLearnerProfile) => void;
    api.mySkunkieAssessment.mockImplementationOnce(() => new Promise(resolve => { resolveA = resolve; })).mockResolvedValueOnce(null);
    await render();
    const signalA = api.mySkunkieAssessment.mock.calls[0][1] as AbortSignal;
    auth.instance.getActiveAccount.mockReturnValue(b); await render();
    expect(signalA.aborted).toBe(true);
    expect(api.mySkunkieAssessment.mock.calls[1][0].account).toBe(b);
    await act(async () => resolveA(saved));
    expect(host.querySelector('[data-testid="workspace"]')).toBeNull();
    expect(host.textContent).toContain("What would you like");
  });
  it("does not load another profile while an explicitly selected account is absent", async () => {
    auth.instance.getActiveAccount.mockReturnValue({ homeAccountId: "b", localAccountId: "b" });
    await render(); expect(api.mySkunkieAssessment).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Workspace a");
  });
  it("does not gate Staff/Instructor when disabled by authoritative workspace role", async () => {
    await render(false); expect(host.querySelector('[data-testid="workspace"]')).not.toBeNull(); expect(api.mySkunkieAssessment).not.toHaveBeenCalled();
  });
  it("retains chosen approaches and support needs through a failed save and reload", async () => {
    sessionStorage.setItem(onboardingDraftKey(identity("a")), JSON.stringify({ step: 2, assessment, journey, consent: false }));
    api.saveSkunkieAssessment.mockRejectedValue(Error("offline")); await render();
    const choice = (text: string) => [...host.querySelectorAll("label")].find(label => label.textContent?.includes(text))!.querySelector<HTMLInputElement>("input")!;
    act(() => { choice("Hands-on practice").click(); choice("Reading and notes").click(); });
    const support = host.querySelector<HTMLTextAreaElement>('textarea[placeholder^="For example"]')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(support, "captions,keyboard navigation"); support.dispatchEvent(new Event("input", { bubbles: true })); });
    await submit(); act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await submit();
    expect(api.saveSkunkieAssessment.mock.calls[0][0].preferredApproaches).toEqual(["reading"]);
    expect(api.saveSkunkieAssessment.mock.calls[0][0].supportNeeds).toEqual(["captions", "keyboard navigation"]);
    act(() => root.unmount()); root = createRoot(host); await render();
    const restored = JSON.parse(sessionStorage.getItem(onboardingDraftKey(identity("a")))!);
    expect(restored.assessment.preferredApproaches).toEqual(["reading"]); expect(restored.assessment.supportNeeds).toEqual(["captions", "keyboard navigation"]);
    expect(host.querySelector('[data-testid="workspace"]')).toBeNull();
  });
  it("requires this account and the submitted values in the save confirmation", () => {
    const account = { localAccountId: "a" } as AccountInfo;
    expect(confirmsLearnerSubmission(saved, saved.assessment, account)).toBe(true);
    expect(confirmsLearnerSubmission({ ...saved, learnerSubject: "b" }, saved.assessment, account)).toBe(false);
    expect(confirmsLearnerSubmission({ ...saved, assessment: { ...saved.assessment, studyGoal: "career" } }, saved.assessment, account)).toBe(false);
    expect(confirmsLearnerSubmission({} as SkunkieLearnerProfile, saved.assessment, account)).toBe(false);
  });
});

describe("cross-tenant learner onboarding confirmation", () => {
  const tenantId = "972e8de4-e365-43a3-99ec-c86a0cc249e8";
  const oid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const subject = tenantId + ":" + oid;
  const account = { homeAccountId: "africa-account", localAccountId: oid, tenantId, idTokenClaims: { tid: tenantId, oid } } as AccountInfo;
  it("separates drafts and resets onboarding for tenant profiles sharing a home account", async () => {
    const home = { ...account, tenantId: "338a8916-80d9-467c-a94a-7f61d04ef7d5", idTokenClaims: { tid: "338a8916-80d9-467c-a94a-7f61d04ef7d5", oid } };
    auth.accounts = [home, account]; auth.instance.getActiveAccount.mockReturnValue(home);
    const homeDraft = onboardingDraftKey(portalAccountKey(home));
    const africaDraft = onboardingDraftKey(portalAccountKey(account));
    sessionStorage.setItem(homeDraft, JSON.stringify({ step: 0, assessment: { ...assessment, notes: "Private Digital draft" }, journey, consent: false }));
    await render(); expect(host.querySelector("textarea")?.value).toBe("Private Digital draft");
    auth.instance.getActiveAccount.mockReturnValue(account); await render();
    expect(api.mySkunkieAssessment.mock.calls[1][0].account).toBe(account);
    expect(host.querySelector("textarea")?.value).toBe("");
    expect(sessionStorage.getItem(homeDraft)).toContain("Private Digital draft");
    expect(sessionStorage.getItem(africaDraft)).not.toContain("Private Digital draft");
  });
  it("matches the API's tenant-qualified learner subject without accepting a Digital record", () => {
    expect(learnerSubjectForAccount(account)).toBe(subject);
    expect(confirmsLearnerSubmission({ ...saved, learnerSubject: subject }, saved.assessment, account)).toBe(true);
    expect(confirmsLearnerSubmission({ ...saved, learnerSubject: oid }, saved.assessment, account)).toBe(false);
    expect(confirmsLearnerSubmission({ ...saved, learnerSubject: "338a8916-80d9-467c-a94a-7f61d04ef7d5:" + oid }, saved.assessment, account)).toBe(false);
    expect(learnerSubjectForAccount({ ...account, localAccountId: "bad", idTokenClaims: { tid: tenantId } } as AccountInfo)).toBe("");
  });
  it("opens the Africa workspace after the signed-in tenant-qualified server save", async () => {
    auth.accounts = [account]; auth.instance.getActiveAccount.mockReturnValue(account);
    sessionStorage.setItem(onboardingDraftKey(portalAccountKey(account)), JSON.stringify({ step: 3, assessment, journey, consent: false }));
    api.saveSkunkieAssessment.mockImplementationOnce(async (input: SkunkieLearnerAssessment) => ({ ...saved, learnerSubject: subject, assessment: input }));
    await render();
    act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await submit();
    expect(host.querySelector('[data-testid="workspace"]')?.textContent).toContain(subject);
    expect(sessionStorage.getItem(onboardingDraftKey(portalAccountKey(account)))).toBeNull();
  });
});
