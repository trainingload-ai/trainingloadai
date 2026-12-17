import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  consumeFitViewerHandoff,
  storeFitViewerHandoff,
} from "./fit-viewer-handoff";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("FIT Viewer client-side handoff store", () => {
  const originalSessionStorage = globalThis.sessionStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, "sessionStorage", {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "sessionStorage", {
      value: originalSessionStorage,
      configurable: true,
      writable: true,
    });
  });

  it("stores and consumes a FIT binary once, preserving filename and exact bytes", async () => {
    const payloadBytes = new Uint8Array([14, 0x20, 0x94, 0x52, 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0]);
    const id = await storeFitViewerHandoff({
      name: "morning-run.fit",
      bytes: payloadBytes,
    });

    expect(id).toBeTruthy();

    const file = await consumeFitViewerHandoff(id!);
    expect(file).not.toBeNull();
    expect(file!.name).toBe("morning-run.fit");
    expect(file!.type).toBe("application/octet-stream");
    const roundTripped = new Uint8Array(await file!.arrayBuffer());
    expect(Array.from(roundTripped)).toEqual(Array.from(payloadBytes));

    // One-time consume: second read must return null and storage must be clean
    const secondRead = await consumeFitViewerHandoff(id!);
    expect(secondRead).toBeNull();
    expect(globalThis.sessionStorage.length).toBe(0);
  });

  it("rejects and sweeps expired handoff records past TTL", async () => {
    const createdAt = 1_700_000_000_000;
    const id = await storeFitViewerHandoff(
      {
        name: "stale.fit",
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
      createdAt,
    );
    expect(id).toBeTruthy();

    // 31 minutes later -> expired
    const consumed = await consumeFitViewerHandoff(
      id!,
      createdAt + 31 * 60 * 1000,
    );
    expect(consumed).toBeNull();
    expect(globalThis.sessionStorage.length).toBe(0);
  });

  it("gracefully returns null for empty payloads or unknown IDs", async () => {
    expect(
      await storeFitViewerHandoff({ name: "empty.fit", bytes: new Uint8Array(0) }),
    ).toBeNull();
    expect(await consumeFitViewerHandoff("non-existent-id")).toBeNull();
    expect(await consumeFitViewerHandoff("   ")).toBeNull();
  });
});
