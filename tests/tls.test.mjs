import { test } from "node:test";
import assert from "node:assert/strict";
import { generate } from "selfsigned";
import https from "node:https";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startReceiver } from "../dist-electron/server.js";
test("HTTPS verifies the supplied certificate and serves the same pairing flow", async () => {
  const certificate = await generate(
    [{ name: "commonName", value: "127.0.0.1" }],
    {
      algorithm: "sha256",
      keyType: "ec",
      curve: "P-256",
      extensions: [
        { name: "basicConstraints", cA: true },
        { name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] },
      ],
    },
  );
  const directory = await mkdtemp(path.join(tmpdir(), "tuda-tls-"));
  const server = await startReceiver({
    directory,
    phoneHTML: "secure phone",
    tls: {
      cert: Buffer.from(certificate.cert),
      key: Buffer.from(certificate.private),
    },
    onTransfer() {},
    onConnect() {},
    onComplete: async () => {},
  });
  try {
    const response = await new Promise((resolve, reject) => {
      https
        .get(
          {
            hostname: "127.0.0.1",
            port: server.port,
            path: "/",
            ca: certificate.cert,
            agent: false,
          },
          (res) => {
            const authorized = res.socket.authorized;
            let body = "";
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () =>
              resolve({ status: res.statusCode, body, authorized }),
            );
          },
        )
        .on("error", reject);
    });
    assert.equal(response.status, 200);
    assert.equal(response.body, "secure phone");
    assert.equal(response.authorized, true);
    assert.equal(server.scheme, "https");
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
test("receiver can rebind without opening all interfaces and invalidates old sessions", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "tuda-bind-"));
  const server = await startReceiver({
    directory,
    phoneHTML: "phone",
    onTransfer() {},
    onConnect() {},
    onComplete: async () => {},
  });
  try {
    const before = server.token;
    await server.rebind("127.0.0.1");
    assert.equal(server.host, "127.0.0.1");
    assert.notEqual(server.token, before);
    await assert.rejects(server.rebind("0.0.0.0"));
    assert.equal((await fetch(`http://127.0.0.1:${server.port}`)).status, 200);
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
