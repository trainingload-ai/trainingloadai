export const USER_LOCAL_STORAGE_KEYS = [
  "ai-coach-v2-last-sid",
  "trainingload-coach-side-panel-open-v1",
  "tl:last-product-route",
] as const;

export const USER_LOCAL_STORAGE_PREFIXES = ["trainingload.checkout."] as const;

export const USER_SESSION_STORAGE_KEYS = [
  "ai-coach-v2-session-intent",
] as const;

export const USER_SESSION_STORAGE_PREFIXES = [
  "tl:ai-op:",
  "tl:plan-write-attempt:",
] as const;

export type ClearUserBrowserStateOptions = {
  extraLocalStorageKeys?: readonly string[];
  extraLocalStoragePrefixes?: readonly string[];
  extraSessionStorageKeys?: readonly string[];
  extraSessionStoragePrefixes?: readonly string[];
};

const userStateResetters = new Set<() => void>();

/**
 * Registers an in-memory user-state resetter (such as the shared Zustand store)
 * without introducing a circular module import between auth-failure and API modules.
 */
export function registerUserStateResetter(resetter: () => void): () => void {
  userStateResetters.add(resetter);
  return () => {
    userStateResetters.delete(resetter);
  };
}

function clearStorageEntries(
  getStorage: () => Storage,
  exactKeys: readonly string[],
  prefixes: readonly string[],
): void {
  let storage: Storage;
  try {
    storage = getStorage();
  } catch {
    return;
  }

  for (const key of exactKeys) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore restricted or disabled storage contexts.
    }
  }

  if (prefixes.length === 0) return;

  const matchingKeys: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && prefixes.some((prefix) => key.startsWith(prefix))) {
        matchingKeys.push(key);
      }
    }
  } catch {
    return;
  }

  for (const key of matchingKeys) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore restricted or disabled storage contexts.
    }
  }
}

/**
 * Clears user-scoped browser storage keys/prefixes and resets registered user
 * state slices during sign-out, session expiry, or account switch.
 */
export function clearUserBrowserState(
  options?: ClearUserBrowserStateOptions,
): void {
  if (typeof window !== "undefined") {
    const localKeys = options?.extraLocalStorageKeys?.length
      ? [...USER_LOCAL_STORAGE_KEYS, ...options.extraLocalStorageKeys]
      : USER_LOCAL_STORAGE_KEYS;
    const localPrefixes = options?.extraLocalStoragePrefixes?.length
      ? [...USER_LOCAL_STORAGE_PREFIXES, ...options.extraLocalStoragePrefixes]
      : USER_LOCAL_STORAGE_PREFIXES;
    const sessionKeys = options?.extraSessionStorageKeys?.length
      ? [...USER_SESSION_STORAGE_KEYS, ...options.extraSessionStorageKeys]
      : USER_SESSION_STORAGE_KEYS;
    const sessionPrefixes = options?.extraSessionStoragePrefixes?.length
      ? [...USER_SESSION_STORAGE_PREFIXES, ...options.extraSessionStoragePrefixes]
      : USER_SESSION_STORAGE_PREFIXES;

    clearStorageEntries(() => window.localStorage, localKeys, localPrefixes);
    clearStorageEntries(
      () => window.sessionStorage,
      sessionKeys,
      sessionPrefixes,
    );
  }

  for (const resetter of userStateResetters) {
    try {
      resetter();
    } catch {
      // Store reset must never block logout or redirect flows.
    }
  }
}
