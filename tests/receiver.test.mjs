import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { randomBytes, createHash } from "node:crypto";
import {
  startReceiver,
  safeName,
  isLocalAddress,
} from "../dist-electron/server.js";
import { PairingGate } from "../dist-electron/pairing.js";
async function fixture(extra = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "tuda-sec-"));
  const completed = [],
    updates = [];
  const server = await startReceiver({
    directory,
    phoneHTML: "<!doctype html>phone",
    onConnect() {},
    onTransfer: (t) => updates.push(t),
    onComplete: async (t) => completed.push({ ...t }),
    ...extra,
  });
  const base = `http://${server.host}:${server.port}`;
  async function pair(approve = true) {
    const response = await fetch(base + "/connect", {
      method: "POST",
      headers: { Authorization: "Bearer " + server.token },
    });
    assert.equal(response.status, 202);
    const pairing = await response.json();
    if (approve) server.approve(pairing.id, true);
    return {
      pairing,
      headers: {
        Authorization: "Bearer " + pairing.session,
        "X-File-Name": encodeURIComponent("../фото.png"),
      },
    };
  }
  return {
    server,
    directory,
    base,
    pair,
    completed,
    updates,
    async close() {
      await server.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
async function raw(port, request) {
  return new Promise((resolve, reject) => {
    let response = "";
    const socket = net.connect(port, "127.0.0.1", () => socket.end(request));
    socket.on("data", (data) => (response += data));
    socket.on("error", reject);
    socket.on("close", () => resolve(response));
  });
}
test("malformed URLs and parser errors cannot crash or bypass the server", async () => {
  const f = await fixture();
  try {
    for (const target of ["http://[", "//example.org/", "*"]) {
      const result = await raw(
        f.server.port,
        `GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${f.server.port}\r\nConnection: close\r\n\r\n`,
      );
      assert.match(result, /400/);
      assert.equal((await fetch(f.base)).status, 200);
    }
    const invalid = await raw(f.server.port, "INVALID\r\n\r\n");
    assert.match(invalid, /400/);
    assert.equal((await fetch(f.base)).status, 200);
  } finally {
    await f.close();
  }
});
test("requires desktop approval, rejects invitation as upload credential and enforces origin and host", async () => {
  const f = await fixture();
  try {
    assert.equal(
      (
        await fetch(f.base + "/upload", {
          method: "POST",
          headers: { Authorization: "Bearer " + f.server.token },
          body: "x",
        })
      ).status,
      401,
    );
    const { pairing, headers } = await f.pair(false);
    assert.equal(
      (await fetch(f.base + "/upload", { method: "POST", headers, body: "x" }))
        .status,
      403,
    );
    assert.equal((await fetch(f.base + "/pairing", { headers })).status, 200);
    f.server.approve(pairing.id, true);
    assert.equal(
      (
        await fetch(f.base + "/upload", {
          method: "POST",
          headers: { ...headers, Origin: "http://evil.example" },
          body: "x",
        })
      ).status,
      403,
    );
    assert.match(
      await raw(
        f.server.port,
        "GET / HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n",
      ),
      /403/,
    );
    assert.equal(
      (
        await fetch(f.base + "/upload", {
          method: "POST",
          headers: { ...headers, "Sec-Fetch-Site": "cross-site" },
          body: "x",
        })
      ).status,
      403,
    );
    assert.equal(
      (await fetch(f.base + "/upload", { method: "POST", headers, body: "x" }))
        .status,
      201,
    );
  } finally {
    await f.close();
  }
});
test("preserves binary bytes, accepts empty files and sanitizes names", async () => {
  const f = await fixture();
  try {
    const { headers } = await f.pair();
    const bytes = randomBytes(8 * 1024 * 1024);
    const response = await fetch(f.base + "/upload", {
      method: "POST",
      headers,
      body: bytes,
    });
    assert.equal(response.status, 201);
    const transfer = f.completed.at(-1);
    assert.equal(transfer.name, "фото.png");
    assert.equal(
      createHash("sha256")
        .update(await readFile(transfer.tempPath))
        .digest("hex"),
      createHash("sha256").update(bytes).digest("hex"),
    );
    const empty = await fetch(f.base + "/upload", {
      method: "POST",
      headers,
      body: Buffer.alloc(0),
    });
    assert.equal(empty.status, 201);
    assert.equal(
      (
        await fetch(f.base + "/upload", {
          method: "POST",
          headers: { ...headers, "X-File-Name": "%xx" },
          body: "x",
        })
      ).status,
      400,
    );
    assert.equal(safeName("C:\\private\\a.txt"), "a.txt");
    assert.equal(safeName("CON.txt"), "file-CON.txt");
    assert.equal(safeName("a?.jpg"), "a_.jpg");
  } finally {
    await f.close();
  }
});
test("rotation invalidates both approved sessions and invitations", async () => {
  const f = await fixture();
  try {
    const invitation = f.server.token;
    const { headers } = await f.pair();
    f.server.rotate();
    assert.equal(
      (await fetch(f.base + "/preferences", { headers })).status,
      401,
    );
    assert.equal(
      (
        await fetch(f.base + "/connect", {
          method: "POST",
          headers: { Authorization: "Bearer " + invitation },
        })
      ).status,
      401,
    );
  } finally {
    await f.close();
  }
});
test("enforces per-file, cache, disk and rate limits without writing rejected bodies", async () => {
  for (const mode of ["file", "cache", "disk"]) {
    const f = await fixture(
      mode === "file"
        ? { limits: { fileBytes: 3 } }
        : mode === "cache"
          ? { limits: { cacheBytes: 3 } }
          : {
              checkSpace: async () => {
                throw Error("diskFull");
              },
            },
    );
    try {
      const { headers } = await f.pair();
      const result = await fetch(f.base + "/upload", {
        method: "POST",
        headers,
        body: "1234",
      });
      assert.equal(result.status, mode === "disk" ? 507 : 413);
      assert.equal((await readdir(f.directory)).length, 0);
      assert.equal((await fetch(f.base)).status, 200);
    } finally {
      await f.close();
    }
  }
  const f = await fixture();
  try {
    for (let i = 0; i < 10; i++)
      await fetch(f.base + "/connect", {
        method: "POST",
        headers: { Authorization: "Bearer wrong" },
      });
    assert.equal(
      (
        await fetch(f.base + "/connect", {
          method: "POST",
          headers: { Authorization: "Bearer wrong" },
        })
      ).status,
      429,
    );
  } finally {
    await f.close();
  }
});
test("rejects forged, oversized and another session thumbnail", async () => {
  const f = await fixture();
  try {
    const a = await f.pair(),
      b = await f.pair();
    const response = await fetch(f.base + "/upload", {
      method: "POST",
      headers: a.headers,
      body: "photo",
    });
    const uploaded = await response.json();
    assert.equal(
      (
        await fetch(f.base + "/thumbnail?id=" + uploaded.id, {
          method: "POST",
          headers: b.headers,
          body: "not an image",
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(f.base + "/thumbnail?id=" + uploaded.id, {
          method: "POST",
          headers: a.headers,
          body: "<svg onload=alert(1)>",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(f.base + "/thumbnail?id=" + uploaded.id, {
          method: "POST",
          headers: a.headers,
          body: Buffer.alloc(100000),
        })
      ).status,
      400,
    );
    assert.equal((await fetch(f.base)).status, 200);
  } finally {
    await f.close();
  }
});
test("cleans interrupted and failed writes", async () => {
  let fail = false;
  const f = await fixture({
    onComplete: async () => {
      if (fail) throw Error("disk error");
    },
  });
  try {
    const { headers } = await f.pair();
    fail = true;
    assert.equal(
      (
        await fetch(f.base + "/upload", {
          method: "POST",
          headers,
          body: "test",
        })
      ).status,
      507,
    );
    assert.equal((await readdir(f.directory)).length, 0);
    fail = false;
    await new Promise((resolve) => {
      const socket = net.connect(f.server.port, "127.0.0.1", () => {
        socket.write(
          `POST /upload HTTP/1.1\r\nHost: 127.0.0.1:${f.server.port}\r\nAuthorization: ${headers.Authorization}\r\nContent-Length: 10000\r\n\r\npartial`,
        );
        setTimeout(() => {
          socket.destroy();
          resolve();
        }, 100);
      });
      socket.on("error", resolve);
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal((await readdir(f.directory)).length, 0);
  } finally {
    await f.close();
  }
});
test("pairing secrets are IP-bound, expire and can be rejected", () => {
  let time = 1000;
  const gate = new PairingGate(() => time);
  const root = gate.token;
  const pending = gate.request(root, "a");
  assert.ok(pending);
  assert.equal(gate.authenticate(pending.session, "b"), undefined);
  assert.equal(gate.approve(pending.id, false), true);
  assert.equal(gate.authenticate(pending.session, "a").status, "rejected");
  time += 31000;
  assert.equal(gate.authenticate(pending.session, "a"), undefined);
  const approved = gate.request(root, "a");
  gate.approve(approved.id, true);
  time += 28800001;
  assert.equal(gate.authenticate(approved.session, "a"), undefined);
  assert.notEqual(gate.token, root);
});
test("static phone resources use restrictive CSP without inline scripts", async () => {
  const f = await fixture({
    phoneScript: "console.log(1)",
    phoneStyle: "body{}",
  });
  try {
    const page = await fetch(f.base);
    assert.ok(
      !page.headers.get("Content-Security-Policy").includes("unsafe-inline"),
    );
    assert.equal(
      (await fetch(f.base + "/phone.js")).headers.get("Content-Type"),
      "text/javascript; charset=utf-8",
    );
    assert.equal(
      (await fetch(f.base + "/phone.css")).headers.get("Content-Type"),
      "text/css; charset=utf-8",
    );
  } finally {
    await f.close();
  }
});

test("only private, link-local and loopback IPv4 addresses can be exposed", () => {
  for (const ip of [
    "10.0.0.1",
    "172.16.0.2",
    "192.168.1.51",
    "169.254.1.2",
    "127.0.0.1",
  ])
    assert.equal(isLocalAddress(ip), true);
  for (const ip of ["0.0.0.0", "8.8.8.8", "172.32.0.1", "192.0.2.1", "::1"])
    assert.equal(isLocalAddress(ip), false);
});

test("shutdown waits for a completed upload callback before releasing the receiver", async () => {
  let release;
  let entered;
  const inside = new Promise((resolve) => (entered = resolve));
  const finished = new Promise((resolve) => (release = resolve));
  const f = await fixture({
    onComplete: async () => {
      entered();
      await finished;
    },
  });
  let close;
  try {
    const { headers } = await f.pair();
    const upload = fetch(f.base + "/upload", {
      method: "POST",
      headers,
      body: "finishing",
    }).catch(() => undefined);
    await inside;
    let closed = false;
    close = f.server.close().then(() => (closed = true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(closed, false);
    release();
    await close;
    await upload;
    assert.equal(closed, true);
  } finally {
    release();
    if (close) await close;
    else await f.server.close();
    await rm(f.directory, { recursive: true, force: true });
  }
});
