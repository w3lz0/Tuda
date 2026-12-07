import { test } from "node:test";
import assert from "node:assert/strict";
import { BackgroundController } from "../dist-electron/background.js";
import { startReceiver } from "../dist-electron/server.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
function fixture() {
  let visible = true,
    minimized = false,
    enabled = true,
    tray = true;
  const calls = [];
  const window = {
    isDestroyed: () => false,
    isVisible: () => visible,
    isMinimized: () => minimized,
    hide() {
      visible = false;
      calls.push("hide");
    },
    show() {
      visible = true;
      calls.push("show");
    },
    restore() {
      minimized = false;
      calls.push("restore");
    },
    focus() {
      calls.push("focus");
    },
  };
  const controller = new BackgroundController({
    window,
    enabled: () => enabled,
    trayAvailable: () => tray,
    notify: () => calls.push("notify"),
    quit: () => calls.push("quit"),
  });
  return {
    controller,
    calls,
    get visible() {
      return visible;
    },
    set enabled(value) {
      enabled = value;
    },
    set tray(value) {
      tray = value;
    },
    set minimized(value) {
      minimized = value;
    },
    event: {
      preventDefault() {
        calls.push("prevent");
      },
    },
  };
}
test("close hides to tray, notifies once and can reopen the same window", () => {
  const f = fixture();
  f.controller.close(f.event);
  assert.deepEqual(f.calls, ["prevent", "hide", "notify"]);
  assert.equal(f.visible, false);
  f.controller.close(f.event);
  assert.equal(f.calls.filter((c) => c === "notify").length, 1);
  f.minimized = true;
  f.controller.show();
  assert.equal(f.visible, true);
  assert.ok(f.calls.includes("restore"));
  f.controller.close(f.event);
  assert.equal(f.calls.filter((c) => c === "notify").length, 2);
});
test("disabled background mode, missing tray and explicit Quit really exit", () => {
  for (const condition of ["enabled", "tray"]) {
    const f = fixture();
    f[condition] = false;
    f.controller.close(f.event);
    assert.deepEqual(f.calls, ["prevent", "quit"]);
    f.controller.close(f.event);
    assert.deepEqual(f.calls, ["prevent", "quit"]);
  }
  const f = fixture();
  f.controller.quit();
  f.controller.quit();
  f.controller.close(f.event);
  assert.deepEqual(f.calls, ["quit"]);
  const external = fixture();
  external.controller.beginQuit();
  external.controller.close(external.event);
  assert.deepEqual(external.calls, []);
});
test("real receiver continues accepting files after the window closes to tray", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "tuda-background-"));
  const f = fixture();
  let completed;
  const server = await startReceiver({
    directory,
    phoneHTML: "phone",
    onConnect() {},
    onTransfer() {},
    onComplete: async (t) => {
      completed = t;
    },
  });
  try {
    f.controller.close(f.event);
    assert.equal(f.visible, false);
    const invitation = await fetch(`http://127.0.0.1:${server.port}/connect`, {
      method: "POST",
      headers: { Authorization: "Bearer " + server.token },
    });
    const pairing = await invitation.json();
    server.approve(pairing.id, true);
    const response = await fetch(`http://127.0.0.1:${server.port}/upload`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pairing.session}`,
        "X-File-Name": "background.txt",
      },
      body: "received while hidden",
    });
    assert.equal(response.status, 201);
    assert.equal(
      await readFile(completed.tempPath, "utf8"),
      "received while hidden",
    );
    assert.ok(!f.calls.includes("quit"));
    f.controller.show();
    assert.equal(f.visible, true);
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
