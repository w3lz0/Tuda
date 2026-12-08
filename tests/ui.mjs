import { _electron as electron } from "@playwright/test";
import { mkdtemp, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const root = process.cwd();
const profile = await mkdtemp(path.join(tmpdir(), "tuda-ui-"));
const out = path.join(root, "work", "screenshots");
await mkdir(out, { recursive: true });
const app = await electron.launch({
  args: [root, `--user-data-dir=${profile}`],
});
try {
  const desktop = await app.firstWindow();
  const errors = [];
  desktop.on("pageerror", (e) => errors.push(e.message));
  await desktop
    .getByRole("heading", { name: /From your phone/, level: 1 })
    .waitFor();
  const welcome = desktop.getByRole("button", {
    name: "Continue to Tuda",
    exact: true,
  });
  if (await welcome.isVisible()) await welcome.click();
  await desktop.screenshot({ path: path.join(out, "desktop.png") });
  const state = await desktop.evaluate(() => window.tuda.state());
  assert.ok(state.url);
  const phonePromise = app.waitForEvent("window");
  await app.evaluate(({ BrowserWindow }, url) => {
    const phone = new BrowserWindow({
      width: 410,
      height: 860,
      show: false,
      webPreferences: { sandbox: true },
    });
    void phone.loadURL(url);
  }, state.url);
  const phone = await phonePromise;
  phone.on("pageerror", (e) => errors.push(e.message));
  await phone.setViewportSize({ width: 390, height: 844 });
  if (await phone.locator("#pairing").isVisible())
    await desktop
      .getByRole("button", { name: "Allow phone", exact: true })
      .click();
  await phone.getByText("Computer connected", { exact: true }).waitFor();
  await phone.screenshot({ path: path.join(out, "phone.png") });
  await phone.locator("#files").setInputFiles([
    {
      name: "Мой документ.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Привет из телефона!"),
    },
    {
      name: "empty.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(0),
    },
  ]);
  await phone.locator("#send").click();
  await phone
    .getByText("All done! Your files are on the computer.", { exact: true })
    .waitFor({ timeout: 20000 });
  let received = await desktop.evaluate(() => window.tuda.state());
  assert.equal(received.transfers.length, 2);
  assert.ok(received.transfers.every((t) => t.status === "ready"));
  const destination = path.join(profile, "saved.txt");
  await app.evaluate(({ dialog }, destination) => {
    dialog.showSaveDialog = async () => ({
      canceled: false,
      filePath: destination,
    });
  }, destination);
  const doc = received.transfers.find((t) => t.name === "Мой документ.txt");
  assert.equal(
    (await desktop.evaluate((id) => window.tuda.save(id), doc.id)).ok,
    true,
  );
  assert.equal(await readFile(destination, "utf8"), "Привет из телефона!");
  await desktop.screenshot({ path: path.join(out, "received.png") });
  await desktop.getByRole("button", { name: "Settings", exact: true }).click();
  const scaleSlider = desktop.getByRole("slider", { name: "Interface scale" });
  assert.equal(await scaleSlider.inputValue(), "100");
  await desktop
    .getByRole("button", { name: "Set scale to 200%", exact: true })
    .click();
  await desktop.waitForFunction(
    () => getComputedStyle(document.documentElement).zoom === "2",
  );
  assert.equal(
    (await desktop.evaluate(() => window.tuda.state())).settings.scale,
    200,
  );
  await scaleSlider.scrollIntoViewIfNeeded();
  await desktop.screenshot({ path: path.join(out, "electron-scale-200.png") });
  await desktop
    .getByRole("button", { name: "Set scale to 100%", exact: true })
    .click();
  await desktop.waitForFunction(
    () => getComputedStyle(document.documentElement).zoom === "1",
  );
  await desktop
    .getByRole("heading", { name: "Just the way you like it." })
    .waitFor();
  await desktop.getByRole("switch", { name: "Reduce motion" }).click();
  assert.equal(
    (await desktop.evaluate(() => window.tuda.state())).settings.reducedMotion,
    true,
  );
  await desktop.screenshot({ path: path.join(out, "settings.png") });
  await phone.reload();
  await phone.getByText("Computer connected", { exact: true }).waitFor();
  await desktop.evaluate(() => window.tuda.rotate());
  await phone.reload();
  await phone.getByText("Computer connected", { exact: true }).waitFor();
  await desktop.evaluate(async () => {
    const state = await window.tuda.state();
    await window.tuda.forgetDevice(state.devices[0].id);
  });
  await phone.reload();
  await phone
    .getByText("This link has expired. Scan the QR code again.")
    .waitFor();
  const mainWindow = await app.browserWindow(desktop);
  await mainWindow.evaluate((win) => win.close());
  assert.equal(await mainWindow.evaluate((win) => win.isVisible()), false);
  assert.equal(await mainWindow.evaluate((win) => win.isDestroyed()), false);
  await mainWindow.evaluate((win) => {
    win.show();
    win.focus();
  });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: Electron startup, phone pairing, multi-file upload, byte-exact save, settings, reload, token rotation, no renderer errors.",
  );
} finally {
  await app.close();
}
