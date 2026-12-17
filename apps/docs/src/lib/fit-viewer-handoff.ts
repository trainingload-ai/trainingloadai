const DB_NAME = "trainingload-docs-fit-handoff";
const DB_VERSION = 1;
const STORE_NAME = "fitFiles";
const SESSION_PREFIX = "tl:fit-handoff:";
const MAX_SESSION_BYTES = 2 * 1024 * 1024; // 2 MB base64 fallback limit
const HANDOFF_TTL_MS = 30 * 60 * 1000; // 30 minutes

export const FIT_VIEWER_HANDOFF_PARAM = "handoff";

export interface FitHandoffPayload {
  name: string;
  bytes: Uint8Array;
}

interface StoredHandoffRecord {
  id: string;
  name: string;
  buffer: ArrayBuffer;
  createdAt: number;
}

interface SessionHandoffRecord {
  name: string;
  base64: string;
  createdAt: number;
}

function generateHandoffId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openHandoffDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function saveToSessionStorage(
  id: string,
  payload: FitHandoffPayload,
  nowMs: number,
): boolean {
  if (
    typeof sessionStorage === "undefined" ||
    payload.bytes.byteLength > MAX_SESSION_BYTES
  ) {
    return false;
  }
  try {
    sweepExpiredSessionStorage(nowMs);
    const record: SessionHandoffRecord = {
      name: payload.name,
      base64: bytesToBase64(payload.bytes),
      createdAt: nowMs,
    };
    sessionStorage.setItem(`${SESSION_PREFIX}${id}`, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

function consumeFromSessionStorage(id: string, nowMs: number): File | null {
  if (typeof sessionStorage === "undefined") return null;
  const key = `${SESSION_PREFIX}${id}`;
  try {
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    sweepExpiredSessionStorage(nowMs);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionHandoffRecord>;
    if (
      typeof parsed.name !== "string" ||
      typeof parsed.base64 !== "string" ||
      typeof parsed.createdAt !== "number"
    ) {
      return null;
    }
    if (nowMs - parsed.createdAt > HANDOFF_TTL_MS) {
      return null;
    }
    const bytes = base64ToBytes(parsed.base64);
    return new File([toArrayBuffer(bytes)], parsed.name, {
      type: "application/octet-stream",
    });
  } catch {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // ignore storage cleanup errors
    }
    return null;
  }
}

function sweepExpiredSessionStorage(nowMs: number): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (!key || !key.startsWith(SESSION_PREFIX)) continue;
      const raw = sessionStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Partial<SessionHandoffRecord>;
        if (
          typeof parsed.createdAt !== "number" ||
          nowMs - parsed.createdAt > HANDOFF_TTL_MS
        ) {
          toRemove.push(key);
        }
      } catch {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      sessionStorage.removeItem(key);
    }
  } catch {
    // ignore storage sweep errors
  }
}

/**
 * Stores a generated `.fit` binary in client-side IndexedDB (falling back to
 * `sessionStorage` for smaller files) so `/fit-file-viewer?handoff=<id>` can
 * open and render the 3D route automatically without re-uploading.
 */
export async function storeFitViewerHandoff(
  payload: FitHandoffPayload,
  nowMs: number = Date.now(),
): Promise<string | null> {
  if (payload.bytes.byteLength === 0 || !payload.name.trim()) {
    return null;
  }
  const id = generateHandoffId();
  const db = await openHandoffDb();

  if (db) {
    const stored = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const record: StoredHandoffRecord = {
          id,
          name: payload.name,
          buffer: toArrayBuffer(payload.bytes),
          createdAt: nowMs,
        };
        store.put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    db.close();
    if (stored) {
      return id;
    }
  }

  return saveToSessionStorage(id, payload, nowMs) ? id : null;
}

/**
 * Reads and immediately deletes a one-time `.fit` handoff entry by ID,
 * opportunistically pruning expired entries so client storage stays clean.
 */
export async function consumeFitViewerHandoff(
  id: string,
  nowMs: number = Date.now(),
): Promise<File | null> {
  const trimmed = id.trim();
  if (!trimmed) return null;

  const db = await openHandoffDb();
  if (db) {
    const file = await new Promise<File | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(trimmed);
        let resultFile: File | null = null;

        getReq.onsuccess = () => {
          const record = getReq.result as StoredHandoffRecord | undefined;
          if (record) {
            store.delete(trimmed);
            if (
              typeof record.createdAt === "number" &&
              nowMs - record.createdAt <= HANDOFF_TTL_MS &&
              record.buffer instanceof ArrayBuffer
            ) {
              resultFile = new File([record.buffer], record.name, {
                type: "application/octet-stream",
              });
            }
          }

          // Opportunistically sweep expired records
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) return;
            const value = cursor.value as Partial<StoredHandoffRecord>;
            if (
              typeof value.createdAt !== "number" ||
              nowMs - value.createdAt > HANDOFF_TTL_MS
            ) {
              cursor.delete();
            }
            cursor.continue();
          };
        };

        tx.oncomplete = () => resolve(resultFile);
        tx.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    db.close();
    if (file) {
      return file;
    }
  }

  return consumeFromSessionStorage(trimmed, nowMs);
}
