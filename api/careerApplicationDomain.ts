import { randomInt, randomUUID } from "node:crypto";
import { HttpError } from "./http.js";

export const careerStatuses = ["Saved", "Applied", "Interview", "Offer", "Rejected", "Withdrawn"] as const;
export type CareerStatus = typeof careerStatuses[number];
export type CareerApplication = {
  id: string;
  title: string;
  employer: string;
  url: string;
  status: CareerStatus;
  createdAt: string;
  updatedAt: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function limitedText(value: unknown, label: string, maximum: number) {
  if (typeof value !== "string") throw new HttpError(400, label + " is required.");
  const result = value.trim();
  if (result.length < 2 || result.length > maximum || /[\x00-\x1f\x7f]/.test(result)) {
    throw new HttpError(400, label + " must contain 2–" + maximum + " printable characters.");
  }
  return result;
}

function httpsUrl(value: unknown) {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || value.length > 2000) throw new HttpError(400, "Invalid job URL.");
  let url: URL;
  try { url = new URL(value); }
  catch { throw new HttpError(400, "Enter a valid HTTPS job URL."); }
  if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) {
    throw new HttpError(400, "A public HTTPS job URL is required.");
  }
  return url.toString();
}

export function validateCareerCreate(value: unknown) {
  if (!isObject(value) || Object.keys(value).some(key => !["title", "employer", "url"].includes(key))) {
    throw new HttpError(400, "Invalid career application.");
  }
  return {
    title: limitedText(value.title, "Position", 140),
    employer: limitedText(value.employer, "Employer", 120),
    url: httpsUrl(value.url)
  };
}

export function validateCareerStatus(value: unknown): CareerStatus {
  if (!isObject(value) || Object.keys(value).length !== 1 || !careerStatuses.includes(value.status as CareerStatus)) {
    throw new HttpError(400, "Invalid career application status.");
  }
  return value.status as CareerStatus;
}


export const MAX_CAREER_APPLICATIONS = 100;
/** Externally visible identifiers have a fixed allocation slot and a random generation ID.
 * Stale browser tabs cannot mutate a later record reusing the slot. */
export function careerSlotFromId(id: string): string {
  const match = /^(slot-(?:00[1-9]|0[1-9][0-9]|100))-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.exec(id);
  if (!match) throw new HttpError(400, "Invalid career application identifier.");
  return match[1].toLowerCase();
}
export function validateCareerId(id: string) {
  careerSlotFromId(id);
  return id.toLowerCase();
}
type ReservationStore = {
  list<T>(collection: string, prefix: string): Promise<T[]>;
  put<T>(collection: string, key: string, value: T, options?: { ifAbsent?: boolean }): Promise<void>;
};
/** Create-only writes into 100 possible keys atomically enforce a per-subject quota,
 * including simultaneous requests from multiple devices or Function instances. */
export async function reserveCareerApplication(
  store: ReservationStore, collection: string, ownerPrefix: string, input: ReturnType<typeof validateCareerCreate>
): Promise<CareerApplication> {
  const existing = await store.list<CareerApplication>(collection, ownerPrefix);
  const used = new Set<string>();
  for (const record of existing) {
    try { used.add(careerSlotFromId(record.id)); }
    catch { throw new HttpError(409, "Legacy career records require migration before new submissions."); }
  }
  if (used.size >= MAX_CAREER_APPLICATIONS) throw new HttpError(409, "The 100-application tracker limit has been reached.");
  const offset = randomInt(MAX_CAREER_APPLICATIONS);
  for (let i = 0; i < MAX_CAREER_APPLICATIONS; i++) {
    const slot = "slot-" + String((offset + i) % MAX_CAREER_APPLICATIONS + 1).padStart(3, "0");
    if (used.has(slot)) continue;
    const now = new Date().toISOString();
    const record: CareerApplication = { id: slot + "-" + randomUUID(), ...input, status: "Saved", createdAt: now, updatedAt: now };
    try {
      await store.put(collection, ownerPrefix + slot, record, { ifAbsent: true });
      return record;
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) continue;
      throw error;
    }
  }
  throw new HttpError(409, "The 100-application tracker limit has been reached.");
}
