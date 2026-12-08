import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { CompanionStore, deviceLabel } from "../dist-electron/companion.js";
import { ResumableStore } from "../dist-electron/resumable.js";
import { startReceiver } from "../dist-electron/server.js";
const temporary = () => mkdtemp(path.join(tmpdir(), "tuda-033-"));
test("trusted credentials survive restart, remain hashed, and can be renamed and revoked", async () => {
  const dir = await temporary();
  try {
    const store = new CompanionStore(path.join(dir, "trust.json"));
    await store.load();
    const device = await store.enroll(
      "session",
      "Mozilla iPhone CPU iPhone OS 27_3 like Mac OS X",
    );
    assert.equal(store.list()[0].name, "iPhone");
    assert.equal(JSON.stringify(store.list()).includes(device.secret), false);
    assert.equal(
      (await readFile(path.join(dir, "trust.json"), "utf8")).includes(
        device.secret,
      ),
      false,
    );
    assert.deepEqual(await store.enroll("session", "ignored"), device);
    const restored = new CompanionStore(path.join(dir, "trust.json"));
    await restored.load();
    assert.equal(await restored.restore("a".repeat(64)), undefined);
    assert.equal(await restored.restore(device.secret), device.id);
    await restored.rename(device.id, "My iPhone 15 Pro");
    assert.equal(restored.list()[0].name, "My iPhone 15 Pro");
    await restored.forget(device.id);
    assert.equal(await restored.restore(device.secret), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("device labels do not invent hardware and messages stay scoped, bounded and literal", async () => {
  assert.equal(deviceLabel("Android 17; K) Chrome"), "Android 17");
  const dir = await temporary();
  try {
    const store = new CompanionStore(path.join(dir, "trust.json"));
    await store.load();
    const a = await store.enroll("a", ""),
      b = await store.enroll("b", "");
    await store.send(a.id, "<script>alert(1)</script>", "phone");
    await store.send(b.id, "https://example.test/", "computer");
    assert.equal(store.messages(a.id).length, 1);
    assert.equal(store.messages(a.id)[0].text, "<script>alert(1)</script>");
    await assert.rejects(store.send(a.id, "x".repeat(16001), "phone"));
    await assert.rejects(store.send("unknown", "text", "phone"));
    await store.clearNotes();
    assert.equal(store.messages().length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("resumable uploads preserve bytes across restart and reject foreign owners and offsets", async () => {
  const dir = await temporary();
  try {
    const store = new ResumableStore(dir);
    await store.load();
    const file = await store.begin("owner", "photo.bin", 6, 10, "YWJj");
    await store.chunk("owner", file.id, 0, Buffer.from("abc"));
    await assert.rejects(store.chunk("other", file.id, 3, Buffer.from("xyz")));
    await assert.rejects(store.chunk("owner", file.id, 0, Buffer.from("abc")));
    const restored = new ResumableStore(dir);
    await restored.load();
    const resumed = await restored.begin("owner", "photo.bin", 6, 10, "YWJj");
    assert.equal(resumed.id, file.id);
    assert.equal(resumed.received, 3);
    await assert.rejects(restored.finish("owner", file.id, async () => {}));
    await restored.chunk("owner", file.id, 3, Buffer.from("xyz"));
    let completed = 0;
    await restored.finish("owner", file.id, async (t) => {
      completed++;
      assert.deepEqual(await readFile(t.tempPath), Buffer.from("abcxyz"));
    });
    assert.equal(completed, 1);
    assert.equal(restored.completed("owner", file.id), true);
    assert.equal(
      (await restored.begin("owner", "photo.bin", 6, 10, "YWJj")).done,
      true,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("HTTP trust restore, notes and resumable uploads enforce ownership and revocation", async () => {
  const dir = await temporary();
  let server;
  const completed = [];
  try {
    server = await startReceiver({
      directory: dir,
      phoneHTML: "phone",
      onTransfer() {},
      onConnect() {},
      onComplete: async (t) => completed.push(t),
    });
    const base = `http://${server.host}:${server.port}`;
    const call = (route, secret, body) =>
      fetch(base + route, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: "Bearer " + secret },
        ...(body === undefined
          ? {}
          : { body: typeof body === "string" ? body : JSON.stringify(body) }),
      });
    const pairing = await (await call("/connect", server.token, "")).json();
    assert.equal((await call("/notes", pairing.session)).status, 403);
    server.approve(pairing.id, true);
    const accepted = await (await call("/pairing", pairing.session)).json();
    assert.ok(accepted.device.secret);
    const restored = await (
      await call("/restore", accepted.device.secret, "")
    ).json();
    assert.ok(restored.session);
    assert.equal((await call("/restore", "bad", "")).status, 401);
    await call("/notes", restored.session, { text: "hello" });
    assert.equal(
      (await (await call("/notes", restored.session)).json()).notes[0].text,
      "hello",
    );
    const upload = await (
      await call("/uploads", restored.session, {
        name: "test.txt",
        size: 3,
        modified: 1,
        sample: "YWJj",
      })
    ).json();
    assert.equal(
      (await call(`/chunks?id=${upload.id}&offset=0`, restored.session, "abc"))
        .status,
      200,
    );
    assert.equal(
      (await call(`/finish?id=${upload.id}`, restored.session, "")).status,
      201,
    );
    assert.equal(
      (await call(`/finish?id=${upload.id}`, restored.session, "")).status,
      201,
    );
    assert.equal(completed.length, 1);
    assert.equal((await call("/notes", accepted.device.secret)).status, 401);
    await server.forgetDevice(accepted.device.id);
    assert.equal((await call("/notes", restored.session)).status, 401);
    assert.equal(
      (await call("/restore", accepted.device.secret, "")).status,
      401,
    );
  } finally {
    await server?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("trusted HTTP resumes after receiver restart and empty files complete safely", async () => {
  const dir = await temporary();
  let server;
  const completed = [];
  const config = {
    directory: dir,
    phoneHTML: "phone",
    onTransfer() {},
    onConnect() {},
    onComplete: async (t) => {
      completed.push(t);
    },
  };
  try {
    server = await startReceiver(config);
    let base = `http://${server.host}:${server.port}`;
    const call = (route, secret, body) =>
      fetch(base + route, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: "Bearer " + secret },
        ...(body === undefined
          ? {}
          : { body: typeof body === "string" ? body : JSON.stringify(body) }),
      });
    const pairing = await (await call("/connect", server.token, "")).json();
    server.approve(pairing.id, true);
    const accepted = await (await call("/pairing", pairing.session)).json();
    const upload = await (
      await call("/uploads", pairing.session, {
        name: "restart.txt",
        size: 6,
        modified: 10,
        sample: "YWJj",
      })
    ).json();
    await call(`/chunks?id=${upload.id}&offset=0`, pairing.session, "abc");
    await server.close();
    server = await startReceiver(config);
    base = `http://${server.host}:${server.port}`;
    assert.equal((await call("/notes", pairing.session)).status, 401);
    const restored = await (
      await call("/restore", accepted.device.secret, "")
    ).json();
    await call("/pairing", restored.session);
    const resumed = await (
      await call("/uploads", restored.session, {
        name: "restart.txt",
        size: 6,
        modified: 10,
        sample: "YWJj",
      })
    ).json();
    assert.equal(resumed.id, upload.id);
    assert.equal(resumed.offset, 3);
    await call(`/chunks?id=${upload.id}&offset=3`, restored.session, "xyz");
    await call(`/finish?id=${upload.id}`, restored.session, "");
    assert.deepEqual(
      await readFile(completed[0].tempPath),
      Buffer.from("abcxyz"),
    );
    const empty = await (
      await call("/uploads", restored.session, {
        name: "empty",
        size: 0,
        modified: 1,
        sample: "",
      })
    ).json();
    assert.equal(
      (await call(`/finish?id=${empty.id}`, restored.session, "")).status,
      201,
    );
    assert.equal((await readFile(completed[1].tempPath)).length, 0);
    await server.forgetDevice(accepted.device.id);
    assert.equal((await call("/notes", restored.session)).status, 401);
  } finally {
    await server?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
test("parallel reservations respect disk quotas and completed originals never expire", async () => {
  const dir = await temporary();
  try {
    const { LIMITS } = await import("../dist-electron/limits.js");
    const store = new ResumableStore(dir, { ...LIMITS, cacheBytes: 10 });
    await store.load();
    const results = await Promise.allSettled([
      store.begin("a", "one", 6, 1, ""),
      store.begin("b", "two", 6, 1, ""),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const file = results.find((r) => r.status === "fulfilled").value;
    await store.chunk(file.owner, file.id, 0, Buffer.from("abcdef"));
    await store.finish(file.owner, file.id, async () => {});
    const { writeFile } = await import("node:fs/promises");
    const metadata = JSON.parse(
      await readFile(path.join(dir, "uploads.json"), "utf8"),
    );
    metadata[0].updatedAt = 1;
    await writeFile(path.join(dir, "uploads.json"), JSON.stringify(metadata));
    await new ResumableStore(dir).load();
    assert.equal((await readFile(file.tempPath)).toString(), "abcdef");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("revoking a device removes its incomplete upload and credentials, leaving completed files intact", async () => {
  const dir = await temporary();
  try {
    const store = new ResumableStore(dir);
    await store.load();
    const a = await store.begin("a", "partial", 5, 1, "");
    await store.chunk("a", a.id, 0, Buffer.from("abc"));
    const b = await store.begin("b", "complete", 3, 1, "");
    await store.chunk("b", b.id, 0, Buffer.from("xyz"));
    await store.finish("b", b.id, async () => {});
    assert.deepEqual(await store.revoke("a"), [a.id]);
    await assert.rejects(readFile(a.tempPath));
    assert.equal((await readFile(b.tempPath)).toString(), "xyz");
    await store.remove(b.id);
    assert.equal(store.completed("b", b.id), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("legacy automatic iOS names are cleaned without revoking trust or changing custom names", async () => {
  const dir = await temporary();
  try {
    const file = path.join(dir, "trust.json"),
      store = new CompanionStore(file);
    await store.load();
    const a = await store.enroll(
      "auto",
      "iPhone CPU iPhone OS 18_7 like Mac OS X",
    );
    const b = await store.enroll(
      "custom",
      "iPhone CPU iPhone OS 18_7 like Mac OS X",
    );
    await store.rename(b.id, "My iPhone 15 Pro");
    const { writeFile } = await import("node:fs/promises");
    const raw = JSON.parse(await readFile(file, "utf8"));
    raw.devices[0].name = "iPhone · iOS 18.7";
    await writeFile(file, JSON.stringify(raw));
    const restored = new CompanionStore(file);
    await restored.load();
    assert.equal(restored.list().find((d) => d.id === a.id).name, "iPhone");
    assert.equal(
      restored.list().find((d) => d.id === b.id).name,
      "My iPhone 15 Pro",
    );
    assert.equal(await restored.restore(a.secret), a.id);
    assert.equal(await restored.restore(b.secret), b.id);
    assert.equal(deviceLabel("iPad CPU OS 27_3 like Mac OS X"), "iPad");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("resumable status stays active between blocks and pauses only on an explicit pause", async () => {
  const dir = await temporary();
  let server;
  const updates = [];
  try {
    server = await startReceiver({
      directory: dir,
      phoneHTML: "phone",
      onTransfer: (t) => updates.push({ ...t }),
      onConnect() {},
      onComplete: async () => {},
    });
    const base = `http://${server.host}:${server.port}`;
    const call = (route, secret, body) =>
      fetch(base + route, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: "Bearer " + secret },
        ...(body === undefined
          ? {}
          : { body: typeof body === "string" ? body : JSON.stringify(body) }),
      });
    const pairing = await (await call("/connect", server.token, "")).json();
    server.approve(pairing.id, true);
    const metadata = {
      name: "screenshot.png",
      size: 6,
      modified: 1,
      sample: "YWJj",
    };
    const upload = await (
      await call("/uploads", pairing.session, metadata)
    ).json();
    assert.equal(updates.at(-1).status, "receiving");
    await call(`/chunks?id=${upload.id}&offset=0`, pairing.session, "abc");
    assert.equal(updates.at(-1).status, "receiving");
    assert.equal(updates.at(-1).received, 3);
    assert.equal(
      (await call(`/pause?id=${upload.id}`, "invalid", "")).status,
      401,
    );
    await call(`/pause?id=${upload.id}`, pairing.session, "");
    assert.equal(updates.at(-1).status, "paused");
    const resumed = await (
      await call("/uploads", pairing.session, metadata)
    ).json();
    assert.equal(resumed.offset, 3);
    assert.equal(updates.at(-1).status, "receiving");
    await call(`/chunks?id=${upload.id}&offset=3`, pairing.session, "xyz");
    await call(`/finish?id=${upload.id}`, pairing.session, "");
    assert.equal(updates.at(-1).status, "ready");
  } finally {
    await server?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
