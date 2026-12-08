import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  StateStore,
  defaults,
  chooseAddress,
  copyUnique,
  validScale,
} from "../dist-electron/storage.js";
test("settings survive a new process/store, including preferred address and language", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "tuda-settings-"));
  const file = path.join(directory, "state.json");
  try {
    const first = new StateStore(file);
    const initial = await first.load(directory);
    assert.equal(initial.settings.scale, 100);
    assert.equal(initial.settings.backgroundMode, true);
    assert.equal(initial.settings.language, "en");
    assert.equal(initial.settings.address, "192.168.1.51");
    const settings = {
      ...initial.settings,
      language: "ru",
      address: "192.168.1.52",
      folder: path.join(directory, "photos"),
      autoSave: true,
      notifications: false,
      reducedMotion: true,
      backgroundMode: false,
      scale: 137,
    };
    await first.save(settings, [
      {
        id: "one",
        name: "photo.jpg",
        status: "ready",
        size: 3,
        received: 3,
        createdAt: 1,
        pendingPresentation: true,
        preview: "data:image/png;base64,test",
      },
    ]);
    const second = await new StateStore(file).load("other-default");
    assert.deepEqual(second.settings, settings);
    assert.equal(second.transfers[0].pendingPresentation, false);
    assert.equal(second.transfers[0].preview, "data:image/png;base64,test");
    await Promise.all(
      ["en", "ru", "en"].map((language) =>
        first.save({ ...settings, language }, []),
      ),
    );
    await first.flush();
    assert.equal(
      (await new StateStore(file).load(directory)).settings.language,
      "en",
    );
    assert.equal(
      chooseAddress("192.168.1.51", ["10.0.0.1", "192.168.1.51"]),
      "192.168.1.51",
    );
    assert.equal(chooseAddress("192.168.1.51", ["10.0.0.1"]), "10.0.0.1");
    assert.equal(chooseAddress("192.168.1.51", []), "");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test("migrates 0.1 settings and preserves originals when saving a batch with duplicate names", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "tuda-batch-"));
  try {
    const file = path.join(directory, "state.json");
    await writeFile(
      file,
      JSON.stringify({
        settings: { autoSave: true, folder: directory },
        transfers: [],
      }),
    );
    const loaded = await new StateStore(file).load(directory);
    assert.equal(loaded.settings.scale, 100);
    assert.equal(loaded.settings.autoSave, true);
    assert.equal(loaded.settings.language, "en");
    assert.equal(loaded.settings.address, "192.168.1.51");
    const source = path.join(directory, "source");
    await writeFile(source, "original");
    const target = path.join(directory, "received");
    const a = await copyUnique(source, target, "photo.jpg");
    const b = await copyUnique(source, target, "photo.jpg");
    assert.notEqual(a, b);
    assert.equal(path.basename(b), "photo (1).jpg");
    assert.equal(await readFile(a, "utf8"), "original");
    assert.equal(await readFile(b, "utf8"), "original");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("scale rejects invalid persisted values and accepts the full range", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "tuda-scale-"));
  const file = path.join(directory, "state.json");
  try {
    for (const scale of [null, "150", 49, 201, 100.5, 50, 100, 137, 150, 200]) {
      await writeFile(file, JSON.stringify({ settings: { scale } }));
      const restored = await new StateStore(file).load(directory);
      assert.equal(restored.settings.scale, validScale(scale) ? scale : 100);
    }
    assert.equal(validScale(NaN), false);
    assert.equal(validScale(Infinity), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
