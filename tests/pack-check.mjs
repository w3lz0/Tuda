import asar from "@electron/asar";
import { APP_ID } from "../dist-electron/desktop.js";
import { NtExecutable, NtExecutableResource, Data, Resource } from "resedit";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const project = JSON.parse(readFileSync("package.json", "utf8"));
const archive =
  project.build.directories.output + "/win-unpacked/resources/app.asar";
for (const name of [
  "dist-electron/main.js",
  "dist-electron/companion.js",
  "dist-electron/resumable.js",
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
assert.equal(pkg.version, project.version);
assert.equal(project.build.appId, APP_ID);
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
const expectedIcons = Data.IconFile.from(readFileSync("assets/tuda.ico"));
assert.deepEqual(ico, readFileSync("assets/tuda.ico"));
const executable = NtExecutable.from(
  readFileSync(project.build.directories.output + "/win-unpacked/Tuda.exe"),
);
const resources = NtExecutableResource.from(executable);
const groups = Resource.IconGroupEntry.fromEntries(resources.entries);
assert.ok(groups.length > 0, "Executable has no icon group");
const embeddedIcons = groups[0].getIconItemsFromEntries(resources.entries);
assert.equal(embeddedIcons.length, expectedIcons.icons.length);
for (const [index, expected] of expectedIcons.icons.entries()) {
  const actual = embeddedIcons[index];
  assert.equal(actual.width || 256, expected.data.width || 256);
  assert.equal(actual.height || 256, expected.data.height || 256);
  assert.deepEqual(
    Buffer.from(actual.isRaw() ? actual.bin : actual.generate()),
    Buffer.from(
      expected.data.isRaw() ? expected.data.bin : expected.data.generate(),
    ),
  );
}
console.log(
  "PASS: packaged entry point, receiver, preload bridge, embedded executable icon frames, desktop and phone assets.",
);

const png = readFileSync(
  project.build.directories.output + "/win-unpacked/resources/tuda.png",
);
assert.equal(png.subarray(1, 4).toString(), "PNG");

await api.approvePairing("device", true);
assert.deepEqual(calls.at(-1), ["approvePairing", "device", true]);
