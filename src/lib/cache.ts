/**
 * Cache persistente com validade (TTL) em chrome.storage.local.
 * Fora da extensão (testes, demo) usa um Map em memória.
 */

interface Entry<T> {
  v: T;
  exp: number;
}

const memory = new Map<string, Entry<unknown>>();
const hasStorage = () => typeof chrome !== "undefined" && !!chrome.storage?.local;

export async function cacheGet<T>(key: string): Promise<T | undefined> {
  let entry: Entry<T> | undefined;
  if (hasStorage()) {
    try {
      entry = (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
    } catch {
      entry = undefined;
    }
  } else {
    entry = memory.get(key) as Entry<T> | undefined;
  }
  if (!entry) return undefined;
  if (entry.exp < Date.now()) {
    void cacheDelete(key);
    return undefined;
  }
  return entry.v;
}

export async function cacheSet<T>(key: string, value: T, ttlMs: number): Promise<void> {
  const entry: Entry<T> = { v: value, exp: Date.now() + ttlMs };
  if (hasStorage()) {
    try {
      await chrome.storage.local.set({ [key]: entry });
    } catch {
      /* quota cheia etc.: cache é opcional */
    }
  } else {
    memory.set(key, entry);
  }
}

async function cacheDelete(key: string) {
  if (hasStorage()) await chrome.storage.local.remove(key).catch(() => undefined);
  else memory.delete(key);
}

export const HOUR = 3_600_000;
export const DAY_MS = 24 * HOUR;
