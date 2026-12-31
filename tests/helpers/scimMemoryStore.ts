import type { ScimStore } from "../../api/scimDomain.js";

export class MemoryStore implements ScimStore {
  private values = new Map<string, unknown>();
  private versions = new Map<string, number>();
  async get<T>(collection: string, key: string): Promise<T | null> {
    return (this.values.get(collection + ":" + key) as T | undefined) ?? null;
  }
  async put<T>(collection: string, key: string, value: T, options?: { ifAbsent?: boolean }) {
    const k = collection + ":" + key;
    if (options?.ifAbsent && this.values.has(k)) throw Error("conflict");
    this.values.set(k, structuredClone(value));
    this.versions.set(k, (this.versions.get(k) ?? 0) + 1);
  }
  async getWithEtag<T>(collection: string, key: string): Promise<{ value: T; etag: string } | null> {
    const value = await this.get<T>(collection, key);
    return value === null ? null : { value: structuredClone(value), etag: String(this.versions.get(collection + ":" + key)) };
  }
  async putIfMatch<T>(collection: string, key: string, value: T, etag: string): Promise<void> {
    if (String(this.versions.get(collection + ":" + key)) !== etag) throw Error("conflict");
    await this.put(collection, key, value);
  }
  async list<T>(collection: string, prefix: string): Promise<T[]> {
    return [...this.values.entries()].filter(([key]) => key.startsWith(collection + ":" + prefix)).map(([, value]) => value as T);
  }
  async delete(collection: string, key: string): Promise<void> {
    this.values.delete(collection + ":" + key);
    this.versions.delete(collection + ":" + key);
  }
}
