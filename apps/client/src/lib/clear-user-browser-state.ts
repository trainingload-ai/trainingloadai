export const USER_LOCAL_STORAGE_KEYS = [
  "ai_coach_sid",
  "app-shell:last-product-route:v1",
  "trainingload-coach-side-panel-open-v1",
  "recent-import-batch-ids",
] as const;

export const USER_LOCAL_STORAGE_PREFIXES = [] as const;

export const USER_SESSION_STORAGE_KEYS = [
  "ai-coach-v2-session-intent",
] as const;

export const USER_SESSION_STORAGE_PREFIXES = [
  "trainingload:ai-operation:v1",
  "tl:web:template-import-attempt:v1:",
  "trainingload-coach-side-panel-session-v1:",
] as const;

export type UserBrowserCleanupRegistration = {
  localStorageKeys?: readonly string[];
  localStoragePrefixes?: readonly string[];
  sessionStorageKeys?: readonly string[];
  sessionStoragePrefixes?: readonly string[];
};

export type ClearUserBrowserStateOptions = {
  extraLocalStorageKeys?: readonly string[];
  extraLocalStoragePrefixes?: readonly string[];
  extraSessionStorageKeys?: readonly string[];
  extraSessionStoragePrefixes?: readonly string[];
};

const userStateResetters = new Set<() => void>();
const registeredCleanupEntries = new Set<UserBrowserCleanupRegistration>();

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

/**
 * Registers deployment-specific user storage keys/prefixes (e.g. Managed billing
 * or checkout keys) so every core sign-out, expiry, and account-switch entry
 * clears them without leaking private key names into the open-source core.
 */
export function registerUserBrowserCleanupKeys(
  registration: UserBrowserCleanupRegistration,
): () => void {
  registeredCleanupEntries.add(registration);
  return () => {
    registeredCleanupEntries.delete(registration);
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
    const localKeys = new Set<string>(USER_LOCAL_STORAGE_KEYS);
    const localPrefixes = new Set<string>(USER_LOCAL_STORAGE_PREFIXES);
    const sessionKeys = new Set<string>(USER_SESSION_STORAGE_KEYS);
    const sessionPrefixes = new Set<string>(USER_SESSION_STORAGE_PREFIXES);

    for (const entry of registeredCleanupEntries) {
      for (const key of entry.localStorageKeys ?? []) localKeys.add(key);
      for (const prefix of entry.localStoragePrefixes ?? []) {
        localPrefixes.add(prefix);
      }
      for (const key of entry.sessionStorageKeys ?? []) sessionKeys.add(key);
      for (const prefix of entry.sessionStoragePrefixes ?? []) {
        sessionPrefixes.add(prefix);
      }
    }

    for (const key of options?.extraLocalStorageKeys ?? []) localKeys.add(key);
    for (const prefix of options?.extraLocalStoragePrefixes ?? []) {
      localPrefixes.add(prefix);
    }
    for (const key of options?.extraSessionStorageKeys ?? []) {
      sessionKeys.add(key);
    }
    for (const prefix of options?.extraSessionStoragePrefixes ?? []) {
      sessionPrefixes.add(prefix);
    }

    clearStorageEntries(
      () => window.localStorage,
      [...localKeys],
      [...localPrefixes],
    );
    clearStorageEntries(
      () => window.sessionStorage,
      [...sessionKeys],
      [...sessionPrefixes],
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
