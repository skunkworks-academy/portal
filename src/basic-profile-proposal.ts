import type { AccountProfileController, EditableProfile } from "./account-profile";

export const BASIC_PROFILE_FIELDS = ["displayName", "location", "bio"] as const;
export type BasicProfileField = typeof BASIC_PROFILE_FIELDS[number];
/** Mirrors the existing form's maxLength values; this is not an API guarantee. */
export const BASIC_PROFILE_LIMITS: Readonly<Record<BasicProfileField, number>> = Object.freeze({ displayName: 200, location: 200, bio: 4000 });
/** Import-only bound, checked before reading and again against the UTF-8 text. */
export const BASIC_PROFILE_FILE_LIMIT = 32 * 1024;

export type BasicProfileProposal = Readonly<{
  schemaVersion: "1.0.0";
  kind: "academy_basic_profile_proposal";
  status: "unverified_draft";
  profile: Readonly<Partial<Pick<EditableProfile, BasicProfileField>>>;
}>;
export type BasicProfilePreviewRow = Readonly<{
  field: BasicProfileField;
  label: string;
  current: string;
  proposed: string;
  changed: boolean;
}>;
export type ProposalFile = Pick<File, "size" | "text">;
type DraftTarget = Pick<AccountProfileController, "getSnapshot" | "edit">;

const labels: Record<BasicProfileField, string> = { displayName: "Display name", location: "Location", bio: "Bio" };
const envelopeKeys = ["schemaVersion", "kind", "status", "profile"];

function record(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  // JSON objects contain enumerable string-keyed data properties, never accessors.
  return Reflect.ownKeys(value).every(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return typeof key === "string" && Boolean(descriptor?.enumerable && Object.hasOwn(descriptor, "value"));
  });
}

/** Validates an input format only. It does not establish authorship or ownership. */
export function validateBasicProfileProposal(value: unknown): BasicProfileProposal {
  if (!record(value) || Object.keys(value).length !== envelopeKeys.length || !envelopeKeys.every(key => Object.hasOwn(value, key))) {
    throw new Error("Use a basic profile proposal with only schemaVersion, kind, status and profile.");
  }
  if (value.schemaVersion !== "1.0.0" || value.kind !== "academy_basic_profile_proposal" || value.status !== "unverified_draft") {
    throw new Error("This file must be a version 1.0.0 unverified basic profile proposal.");
  }
  if (!record(value.profile)) throw new Error("The proposal must contain a profile object.");
  const keys = Object.keys(value.profile);
  if (keys.length === 0 || keys.some(key => !BASIC_PROFILE_FIELDS.includes(key as BasicProfileField))) {
    throw new Error("Propose at least one field, using only displayName, location and bio.");
  }
  const profile: Partial<Pick<EditableProfile, BasicProfileField>> = {};
  for (const field of BASIC_PROFILE_FIELDS) {
    if (!Object.hasOwn(value.profile, field)) continue;
    const raw = value.profile[field];
    if (typeof raw !== "string" || !raw.trim()) throw new Error(`${labels[field]} must be a non-empty string. Omit fields you want to keep.`);
    const proposed = raw.trim();
    if (field !== "bio" && /[\r\n]/.test(proposed)) throw new Error(`${labels[field]} must be a single line.`);
    if (proposed.length > BASIC_PROFILE_LIMITS[field]) throw new Error(`${labels[field]} exceeds the ${BASIC_PROFILE_LIMITS[field]} character import limit.`);
    profile[field] = proposed;
  }
  return Object.freeze({ schemaVersion: "1.0.0", kind: "academy_basic_profile_proposal", status: "unverified_draft", profile: Object.freeze(profile) });
}

export function parseBasicProfileProposal(text: string): BasicProfileProposal {
  if (typeof text !== "string" || new TextEncoder().encode(text).byteLength > BASIC_PROFILE_FILE_LIMIT) {
    throw new Error("Choose a JSON proposal no larger than 32 KiB.");
  }
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { throw new Error("The selected file is not valid JSON."); }
  return validateBasicProfileProposal(value);
}

/** One reader per controller. Cancel on discard, account change and unmount. */
export function createBasicProfileProposalReader() {
  let revision = 0;
  return {
    cancel() { revision++; },
    async read(file: ProposalFile): Promise<BasicProfileProposal | null> {
      const current = ++revision;
      try {
        if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > BASIC_PROFILE_FILE_LIMIT) {
          throw new Error("Choose a JSON proposal no larger than 32 KiB.");
        }
        const text = await file.text();
        if (current !== revision) return null;
        return parseBasicProfileProposal(text);
      } catch (error) {
        if (current !== revision) return null;
        throw error;
      }
    }
  };
}

export function previewBasicProfileProposal(proposal: BasicProfileProposal, current: EditableProfile): BasicProfilePreviewRow[] {
  return BASIC_PROFILE_FIELDS.flatMap(field => {
    const proposed = proposal.profile[field];
    return proposed === undefined ? [] : [{ field, label: labels[field], current: current[field], proposed, changed: current[field] !== proposed }];
  });
}

/** Edits the existing account-scoped draft only. The existing Save action persists. */
export function applyBasicProfileProposalToDraft(target: DraftTarget, proposal: BasicProfileProposal): number {
  const validated = validateBasicProfileProposal(proposal);
  const state = target.getSnapshot();
  if (!state.ready || state.loading || state.saving) throw new Error("Wait until your profile is loaded and any save has finished before applying a proposal.");
  const changed = previewBasicProfileProposal(validated, state.fields).filter(row => row.changed);
  for (const row of changed) target.edit(row.field, row.proposed);
  return changed.length;
}
