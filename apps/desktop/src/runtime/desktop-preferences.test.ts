import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  defaultDesktopLocalPort,
  readDesktopPreferences,
  resolvePreferredDesktopPort,
  updateDesktopPreferences,
} from "./desktop-preferences.js";

test("reads legacy preferences without localPort and preserves dataRoot when saving localPort", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-prefs-"));
  const path = join(dir, "desktop-preferences.json");
  try {
    writeFileSync(
      path,
      JSON.stringify({ schemaVersion: 1, dataRoot: "/tmp/existing-data" }),
      "utf8",
    );
    const initial = await readDesktopPreferences(path);
    assert.deepEqual(initial, {
      schemaVersion: 1,
      dataRoot: "/tmp/existing-data",
    });

    const updated = await updateDesktopPreferences(path, { localPort: 44555 });
    assert.equal(updated.dataRoot, "/tmp/existing-data");
    assert.equal(updated.localPort, 44555);

    const reset = await updateDesktopPreferences(path, { localPort: null });
    assert.equal(reset.dataRoot, "/tmp/existing-data");
    assert.equal(reset.localPort, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("quarantines corrupt JSON preferences and falls back to defaults without crashing startup (P1-3)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-prefs-corrupt-"));
  const path = join(dir, "desktop-preferences.json");
  try {
    writeFileSync(path, "{corrupt json", "utf8");
    const recovered = await readDesktopPreferences(path);
    assert.deepEqual(recovered, { schemaVersion: 1 });
    const files = readdirSync(dir);
    assert.ok(
      files.some((name) => name.startsWith("desktop-preferences.json.corrupt.")),
      "corrupt preferences file is quarantined",
    );

    const saved = await updateDesktopPreferences(path, { localPort: 44123 });
    assert.deepEqual(saved, { schemaVersion: 1, localPort: 44123 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("serializes concurrent preference updates atomically with no lost fields or leftover temp files (P1-3)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-prefs-concurrent-"));
  const path = join(dir, "desktop-preferences.json");
  try {
    await Promise.all([
      updateDesktopPreferences(path, { dataRoot: join(dir, "data-a") }),
      updateDesktopPreferences(path, { localPort: 44321 }),
    ]);
    const finalPrefs = await readDesktopPreferences(path);
    assert.equal(finalPrefs.dataRoot, join(dir, "data-a"));
    assert.equal(finalPrefs.localPort, 44321);
    const files = readdirSync(dir);
    assert.equal(
      files.some((name) => name.includes(".tmp.")),
      false,
      "no leftover temp files remain after atomic rename",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects out-of-range ports when updating preferences", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-desktop-prefs-invalid-"));
  const path = join(dir, "desktop-preferences.json");
  try {
    await assert.rejects(
      () => updateDesktopPreferences(path, { localPort: 80 }),
      /1024 and 65535/,
    );
    await assert.rejects(
      () => updateDesktopPreferences(path, { localPort: 70000 }),
      /1024 and 65535/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resolves release 43211, dev 43212, saved custom port, and TRAININGLOADAI_DESKTOP_PORT=0 random override", () => {
  assert.equal(defaultDesktopLocalPort(true), 43211);
  assert.equal(defaultDesktopLocalPort(false), 43212);

  assert.deepEqual(resolvePreferredDesktopPort({ packaged: true }), {
    mode: "fixed",
    port: 43211,
    defaultPort: 43211,
  });
  assert.deepEqual(resolvePreferredDesktopPort({ packaged: false }), {
    mode: "fixed",
    port: 43212,
    defaultPort: 43212,
  });
  assert.deepEqual(
    resolvePreferredDesktopPort({ packaged: true, savedPort: 45123 }),
    { mode: "fixed", port: 45123, defaultPort: 43211 },
  );
  assert.deepEqual(
    resolvePreferredDesktopPort({
      packaged: true,
      savedPort: 45123,
      envPort: "0",
    }),
    { mode: "random", defaultPort: 43211 },
  );
  assert.deepEqual(
    resolvePreferredDesktopPort({
      packaged: false,
      savedPort: 45123,
      envPort: "46111",
    }),
    { mode: "fixed", port: 46111, defaultPort: 43212 },
  );
});
