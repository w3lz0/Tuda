import asar from "@electron/asar";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const project = JSON.parse(readFileSync("package.json", "utf8"));
const archive =
  project.build.directories.output + "/win-unpacked/resources/app.asar";
for (const name of [
  "dist-electron/main.js",
  "dist-electron/preload.cjs",
  "dist-electron/server.js",
  "dist-electron/storage.js",
  "dist-electron/desktop.js",
  "dist-electron/background.js",
  "dist-electron/pairing.js",
  "dist-electron/limits.js",
  "assets/tuda.ico",
  "assets/tuda.png",
  "dist/index.html",
  "dist/phone.html",
  "dist/phone.js",
  "dist/phone.css",
]) {
  assert.ok(asar.extractFile(archive, name).length, `Missing ${name}`);
}
const pkg = JSON.parse(asar.extractFile(archive, "package.json").toString());
assert.equal(pkg.main, "dist-electron/main.js");
let api;
const calls = [];
vm.runInNewContext(
  asar.extractFile(archive, "dist-electron/preload.cjs").toString(),
  {
    exports: {},
    require(name) {
      assert.equal(name, "electron");
      return {
        contextBridge: {
          exposeInMainWorld(name, value) {
            assert.equal(name, "tuda");
            api = value;
          },
        },
        ipcRenderer: {
          invoke: (...args) => {
            calls.push(args);
            return Promise.resolve();
          },
          on() {},
          removeListener() {},
        },
      };
    },
  },
);
await api.state();
await api.save("test-id");
assert.deepEqual(calls, [["state"], ["save", "test-id"]]);
assert.equal(api.execute, undefined);
await api.saveMany(["a", "b"]);
await api.release();
assert.deepEqual(calls.slice(2), [["saveMany", ["a", "b"]], ["release"]]);
await api.createShortcut();
await api.openGitHub();
assert.deepEqual(calls.slice(4), [["createShortcut"], ["openGitHub"]]);
const ico = readFileSync(
  project.build.directories.output + "/win-unpacked/resources/tuda.ico",
);
assert.equal(ico.readUInt16LE(2), 1);
assert.equal(ico.readUInt16LE(4), 7);
console.log(
  "PASS: packaged entry point, receiver, preload bridge, desktop and phone assets.",
);

const png = readFileSync(
  project.build.directories.output + "/win-unpacked/resources/tuda.png",
);
assert.equal(png.subarray(1, 4).toString(), "PNG");

await api.approvePairing("device", true);
assert.deepEqual(calls.at(-1), ["approvePairing", "device", true]);
