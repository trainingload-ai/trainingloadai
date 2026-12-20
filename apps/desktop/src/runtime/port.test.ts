import assert from "node:assert/strict";
import { createServer } from "node:net";
import test from "node:test";

import {
  desktopLoopbackOrigin,
  getAvailableLoopbackPort,
  isValidDesktopLocalPort,
  reservePreferredLoopbackPort,
} from "./port.js";

test("allocates a usable random loopback port", async () => {
  const port = await getAvailableLoopbackPort();
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  assert.equal((server.address() as { port: number }).port, port);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("reserves the preferred fixed loopback port when available", async () => {
  const preferred = await getAvailableLoopbackPort();
  const reserved = await reservePreferredLoopbackPort(preferred);
  assert.equal(reserved.port, preferred);
  assert.equal(reserved.configuredPort, preferred);
  assert.equal(reserved.isFallback, false);
  assert.equal(reserved.conflictReason, null);
});

test("falls back to an available loopback port when preferred port is already in use", async () => {
  const blocker = createServer();
  await new Promise<void>((resolve, reject) => {
    blocker.once("error", reject);
    blocker.listen(0, "127.0.0.1", resolve);
  });
  const occupiedPort = (blocker.address() as { port: number }).port;
  try {
    const reserved = await reservePreferredLoopbackPort(occupiedPort);
    assert.notEqual(reserved.port, occupiedPort);
    assert.equal(reserved.configuredPort, occupiedPort);
    assert.equal(reserved.isFallback, true);
    assert.equal(reserved.conflictReason, "EADDRINUSE");
  } finally {
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
  }
});

test("validates desktop local port boundaries", async () => {
  assert.equal(isValidDesktopLocalPort(43211), true);
  assert.equal(isValidDesktopLocalPort(1024), true);
  assert.equal(isValidDesktopLocalPort(65535), true);
  assert.equal(isValidDesktopLocalPort(1023), false);
  assert.equal(isValidDesktopLocalPort(65536), false);
  assert.equal(isValidDesktopLocalPort(43211.5), false);
  assert.equal(isValidDesktopLocalPort("43211"), false);
  await assert.rejects(
    () => reservePreferredLoopbackPort(80),
    /INVALID_DESKTOP_LOCAL_PORT|between 1024 and 65535/,
  );
  assert.equal(desktopLoopbackOrigin(43211), "http://127.0.0.1:43211");
  assert.equal(desktopLoopbackOrigin(43212), "http://127.0.0.1:43212");
});
