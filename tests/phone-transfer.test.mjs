import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
const source = await readFile("public/phone.js", "utf8");
const helpers = source.slice(
  source.indexOf("const CHUNK_BYTES"),
  source.indexOf("async function preferences()"),
);
function fixture(fetcher) {
  let next = 0;
  const timers = new Map(),
    send = {},
    messages = [];
  const mode = { hang: false, failOnce: false };
  class Reader {
    readAsArrayBuffer(blob) {
      if (mode.hang) return;
      if (mode.failOnce) {
        mode.failOnce = false;
        queueMicrotask(() => this.onerror?.());
        return;
      }
      void blob.arrayBuffer().then(
        (value) => {
          if (!this.aborted) {
            this.result = value;
            this.onload?.();
          }
        },
        () => this.onerror?.(),
      );
    }
    abort() {
      this.aborted = true;
      this.onabort?.();
    }
  }
  const context = vm.createContext({
    Blob,
    Uint8Array,
    AbortController,
    FileReader: Reader,
    btoa,
    fetch: fetcher,
    language: "en",
    paired: true,
    busy: false,
    queue: [],
    headers: () => ({ Authorization: "Bearer test" }),
    t: (key) => key,
    render() {},
    message: (...m) => messages.push(m),
    thumbnail: () => new Promise(() => {}),
    $: () => send,
    setTimeout: (fn, delay) => {
      if (delay < 10000) return setTimeout(fn, 0);
      const id = { id: ++next };
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id) => {
      if (timers.has(id)) timers.delete(id);
      else clearTimeout(id);
    },
  });
  vm.runInContext(
    helpers +
      "\nglobalThis.transferTest={api,readFileBytes,sampleFile,upload};",
    context,
  );
  return {
    context,
    send,
    messages,
    mode,
    api: context.transferTest,
    fire: (delay) => {
      for (const { fn, delay: ms } of [...timers.values()])
        if (ms === delay) fn();
    },
  };
}
const reply = (value) => ({ ok: true, status: 200, json: async () => value });
const file = (name, bytes) =>
  Object.assign(new Blob([bytes], { type: "image/png" }), {
    name,
    lastModified: 12,
  });
function receiver({ loseChunk = false, loseFinish = false } = {}) {
  const state = { id: "upload", offset: 0, done: false },
    written = [];
  let finishCalls = 0,
    chunkLost = false,
    finishLost = false;
  const fetcher = async (url, options) => {
    if (url === "/uploads") return reply({ ...state });
    if (url.startsWith("/chunks?")) {
      assert.equal(options.body instanceof Blob, false);
      assert.equal(options.headers["Content-Type"], "application/octet-stream");
      assert.ok(options.body.byteLength <= 1024 ** 2);
      const offset = Number(
        new URL(url, "http://localhost").searchParams.get("offset"),
      );
      assert.equal(offset, state.offset);
      written.push(Buffer.from(options.body));
      state.offset += options.body.byteLength;
      if (loseChunk && !chunkLost) {
        chunkLost = true;
        throw TypeError("Lost acknowledgement");
      }
      return reply({ offset: state.offset });
    }
    if (url.startsWith("/finish?")) {
      finishCalls++;
      state.done = true;
      if (loseFinish && !finishLost) {
        finishLost = true;
        throw TypeError("Lost completion reply");
      }
      return reply({ id: state.id });
    }
    if (url.startsWith("/pause?")) return reply({ ok: true });
    throw Error(url);
  };
  return { fetcher, state, written, finishes: () => finishCalls };
}
test("phone sends bounded memory buffers and reconciles lost chunk and finish replies without duplicate bytes", async () => {
  const server = receiver({ loseChunk: true, loseFinish: true }),
    h = fixture(server.fetcher);
  const bytes = Buffer.alloc(3 * 1024 ** 2 + 37);
  for (let n = 0; n < bytes.length; n++) bytes[n] = n % 251;
  const item = { file: file("Discord screenshot.png", bytes) };
  await h.api.upload(item);
  assert.equal(item.serverId, "upload");
  assert.deepEqual(Buffer.concat(server.written), bytes);
  assert.equal(server.finishes(), 1);
});
test("phone bounds requests that never resolve and aborts their transport", async () => {
  let signal;
  const h = fixture(async (_, options) => {
    signal = options.signal;
    return new Promise(() => {});
  });
  const pending = assert.rejects(
    h.api.api("/chunks"),
    (error) => error.code === "timeout",
  );
  h.fire(30000);
  await pending;
  assert.equal(signal.aborted, true);
});
test("phone also bounds a response whose JSON body never finishes", async () => {
  const h = fixture(async () => ({
    ok: true,
    status: 200,
    json: () => new Promise(() => {}),
  }));
  const pending = assert.rejects(
    h.api.api("/uploads"),
    (error) => error.code === "timeout",
  );
  h.fire(30000);
  await pending;
});
test("unreadable Safari files time out before opening a desktop upload", async () => {
  let calls = 0;
  const h = fixture(async () => {
    calls++;
    return reply({});
  });
  h.mode.hang = true;
  const pending = assert.rejects(
    h.api.upload({ file: file("Fortnite.png", Buffer.from("image")) }),
    (error) => error.code === "unreadable",
  );
  h.fire(30000);
  await pending;
  assert.equal(calls, 0);
});
test("a bad photo and a hanging optional thumbnail do not block later files or the send button", async () => {
  const server = receiver(),
    h = fixture(server.fetcher);
  h.mode.failOnce = true;
  const bad = { file: file("bad.png", Buffer.from("bad")) },
    good = { file: file("good.png", Buffer.from("good")) };
  h.context.queue = [bad, good];
  await h.send.onclick();
  assert.equal(bad.done, undefined);
  assert.equal(bad.error, "unreadable");
  assert.equal(good.done, true);
  assert.equal(h.context.busy, false);
  assert.ok(h.messages.at(-1)[2].includes("bad.png"));
  assert.deepEqual(Buffer.concat(server.written), Buffer.from("good"));
});
test("empty files are finalized without sending a binary block", async () => {
  const server = receiver(),
    h = fixture(server.fetcher),
    item = { file: file("empty.png", Buffer.alloc(0)) };
  await h.api.upload(item);
  assert.equal(server.written.length, 0);
  assert.equal(server.finishes(), 1);
  assert.equal(item.serverId, "upload");
});
