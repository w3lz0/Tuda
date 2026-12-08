import { chromium } from "@playwright/test";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import http from "node:http";
import QRCode from "qrcode";
import { CompanionStore } from "../dist-electron/companion.js";
import { startReceiver } from "../dist-electron/server.js";
import { StateStore, defaults, copyUnique } from "../dist-electron/storage.js";
const root = process.cwd(),
  profile = await mkdtemp(path.join(tmpdir(), "tuda-web-")),
  out = path.join(root, "work/screenshots");
await mkdir(out, { recursive: true });
const store = new StateStore(path.join(profile, "state.json"));
let state = {
  starting: false,
  error: "",
  connected: false,
  qr: "",
  addresses: ["127.0.0.1", "192.168.1.51"],
  address: "192.168.1.51",
  port: 0,
  url: "",
  settings: defaults(profile),
  pairings: [],
  transfers: [],
  deliveries: [],
};
let dispatchedAt = 0;
let shortcuts = 0,
  githubOpens = 0;
const companion = new CompanionStore(path.join(profile, "companions.json"));
await companion.load();
const server = await startReceiver({
  companion,
  directory: profile,
  phoneHTML: await readFile("dist/phone.html", "utf8"),
  phoneScript: await readFile("dist/phone.js", "utf8"),
  phoneStyle: await readFile("dist/phone.css", "utf8"),
  onPairingsChanged: (requests) => (state.pairings = requests),
  onThumbnail: async (id, preview) => {
    const file = state.transfers.find((t) => t.id === id);
    if (file) file.preview = preview;
  },
  preferences: () => state.settings,
  onConnect: () => (state.connected = true),
  onTransfer: (t) => {
    const index = state.transfers.findIndex((x) => x.id === t.id);
    if (index < 0) state.transfers.unshift(t);
    else state.transfers[index] = t;
  },
  onComplete: async (t) => {
    t.pendingPresentation = false;
  },
});
state.port = server.port;
state.url = `http://127.0.0.1:${server.port}/#${server.token}`;
state.qr = await QRCode.toDataURL(state.url, { width: 400, margin: 2 });
const staticServer = http.createServer(async (req, res) => {
  try {
    const file = new URL(req.url, "http://localhost").pathname;
    const resolved = path.resolve(
      "dist",
      "." + (file === "/" ? "/index.html" : file),
    );
    if (!resolved.startsWith(path.resolve("dist") + path.sep)) throw Error();
    res.setHeader(
      "Content-Type",
      resolved.endsWith(".js")
        ? "text/javascript"
        : resolved.endsWith(".css")
          ? "text/css"
          : resolved.endsWith(".svg")
            ? "image/svg+xml"
            : "text/html",
    );
    res.end(await readFile(resolved));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => staticServer.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
try {
  const desktop = await browser.newPage({
    viewport: { width: 1180, height: 900 },
  });
  const errors = [];
  desktop.on("pageerror", (e) => errors.push(e.message));
  async function save(id) {
    const t = state.transfers.find((t) => t.id === id);
    t.savedPath = await copyUnique(
      t.tempPath,
      path.join(profile, "saved"),
      t.name,
    );
    t.status = "saved";
    await store.save(state.settings, state.transfers);
    return { ok: true };
  }
  await desktop.exposeFunction("testBridge", async (method, arg) => {
    if (method === "approvePairing") return server.approve(arg.id, arg.allow);
    if (method === "createShortcut") {
      shortcuts++;
      return { ok: true };
    }
    if (method === "openGitHub") {
      githubOpens++;
      return true;
    }
    if (method === "state")
      return {
        ...state,
        devices: companion.list(),
        notes: companion.messages(),
      };
    if (method === "sendText") {
      await companion.send(arg.id, arg.text, "computer");
      return;
    }
    if (method === "copyText") return;
    if (method === "clearNotes") {
      await companion.clearNotes();
      return;
    }
    if (method === "renameDevice") {
      await companion.rename(arg.id, arg.name);
      return;
    }
    if (method === "forgetDevice") {
      await server.forgetDevice(arg);
      return;
    }
    if (method === "diagnose")
      return {
        listener: true,
        address: state.address,
        addresses: state.addresses,
        port: server.port,
        scheme: "http",
        freeSpace: 1024 ** 3,
      };
    if (method === "save") return save(arg);
    if (method === "saveMany") {
      for (const id of arg) await save(id);
      return { saved: arg.length, failed: 0 };
    }
    if (method === "settings") {
      Object.assign(state.settings, arg);
      if (arg.address) state.address = arg.address;
      await store.save(state.settings, state.transfers);
    }
    if (method === "rotate") {
      server.rotate();
      state.url = `http://127.0.0.1:${server.port}/#${server.token}`;
      state.qr = await QRCode.toDataURL(state.url);
      state.connected = false;
    }
    if (method === "release") {
      state.transfers.forEach((t) => (t.pendingPresentation = false));
      state.deliveries = [];
    }
    return true;
  });
  await desktop.addInitScript(() => {
    window.tuda = {
      approvePairing: (id, allow) =>
        window.testBridge("approvePairing", { id, allow }),
      state: () => window.testBridge("state"),
      sendText: (id, text) => window.testBridge("sendText", { id, text }),
      copyText: (id) => window.testBridge("copyText", id),
      clearNotes: () => window.testBridge("clearNotes"),
      renameDevice: (id, name) =>
        window.testBridge("renameDevice", { id, name }),
      forgetDevice: (id) => window.testBridge("forgetDevice", id),
      diagnose: () => window.testBridge("diagnose"),
      createShortcut: () => window.testBridge("createShortcut"),
      openGitHub: () => window.testBridge("openGitHub"),
      save: (id) => window.testBridge("save", id),
      saveMany: (ids) => window.testBridge("saveMany", ids),
      release: () => window.testBridge("release"),
      reveal: async () => {},
      remove: async () => {},
      settings: (s) => window.testBridge("settings", s),
      folder: async () => {},
      rotate: () => window.testBridge("rotate"),
      copy: async () => {},
      onState: (fn) => {
        const timer = setInterval(
          () => window.testBridge("state").then(fn),
          70,
        );
        return () => clearInterval(timer);
      },
    };
  });
  const url = `http://127.0.0.1:${staticServer.address().port}`;
  await desktop.goto(url);
  await desktop
    .getByRole("heading", { name: /From your phone/, level: 1 })
    .waitFor();
  const welcome = desktop.getByRole("button", {
    name: "Continue to Tuda",
    exact: true,
  });
  if (await welcome.isVisible()) await welcome.click();
  await desktop
    .locator(".receive-page")
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  assert.equal(await desktop.locator(".local-card,.sidebar-footer").count(), 0);
  await desktop.screenshot({ path: path.join(out, "desktop-en.png") });
  assert.equal(await desktop.locator(".beta").count(), 0);
  const image = await desktop.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 320;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 480, 320);
    gradient.addColorStop(0, "#e3ac80");
    gradient.addColorStop(1, "#6e82a1");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 480, 320);
    ctx.fillStyle = "#eee4c6";
    ctx.beginPath();
    ctx.arc(340, 85, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#384c54";
    ctx.beginPath();
    ctx.moveTo(0, 320);
    ctx.lineTo(160, 115);
    ctx.lineTo(320, 320);
    ctx.fill();
    ctx.fillStyle = "#536c70";
    ctx.beginPath();
    ctx.moveTo(180, 320);
    ctx.lineTo(365, 150);
    ctx.lineTo(480, 290);
    ctx.lineTo(480, 320);
    ctx.fill();
    return canvas.toDataURL();
  });
  const bytes = Buffer.from(image.split(",")[1], "base64");
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1",
    isMobile: true,
    hasTouch: true,
  });
  phone.on("pageerror", (e) => errors.push(e.message));
  await phone.goto(state.url);
  await phone
    .locator("#pairing-code")
    .filter({ hasText: /[0-9]{6}/ })
    .waitFor();
  await desktop
    .getByRole("button", { name: "Allow phone", exact: true })
    .click();
  await phone.getByText("Computer connected", { exact: true }).waitFor();
  assert.equal(
    await phone.locator("#text-panel,#text-input,#send-text,#notes").count(),
    0,
  );
  assert.equal(
    await phone.getByText("Text and links", { exact: true }).count(),
    0,
  );

  const installTransferRegression = () => {
    const original = window.fetch.bind(window);
    window.transferRegression = {
      types: [],
      chunkLost: false,
      finishLost: false,
    };
    window.fetch = async (url, options = {}) => {
      const target = String(url),
        regression = window.transferRegression;
      if (target.startsWith("/chunks?")) {
        regression.types.push(Object.prototype.toString.call(options.body));
        if (options.body instanceof Blob)
          return new Promise((_, reject) =>
            options.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            ),
          );
        const response = await original(url, options);
        if (!regression.chunkLost) {
          regression.chunkLost = true;
          throw TypeError("Simulated lost chunk reply");
        }
        return response;
      }
      if (target.startsWith("/finish?")) {
        const response = await original(url, options);
        if (!regression.finishLost) {
          regression.finishLost = true;
          throw TypeError("Simulated lost finish reply");
        }
        return response;
      }
      return original(url, options);
    };
  };
  await phone.addInitScript(installTransferRegression);
  await phone.evaluate(installTransferRegression);
  await phone.locator("#files").setInputFiles([
    { name: "Mountain.png", mimeType: "image/png", buffer: bytes },
    {
      name: "Notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Original contents"),
    },
  ]);
  assert.equal(
    await phone.locator("#files").evaluate((el) => el.files.length),
    2,
  );
  await phone.locator(".thumb").waitFor();
  await phone.screenshot({ path: path.join(out, "phone-previews.png") });
  await phone.locator("#send").click();
  await phone
    .getByText("All done! Your files are on the computer.", { exact: true })
    .waitFor();
  await desktop.locator(".file-card").first().waitFor();
  assert.equal(state.transfers.length, 2);
  assert.equal(dispatchedAt, 0);
  assert.equal(await phone.locator(".orb,.vortex,.stage").count(), 0);
  assert.equal(
    await desktop
      .locator(".desktop-orb,.delivery-overlay,.startup-orb")
      .count(),
    0,
  );
  assert.ok(state.transfers.every((file) => !file.pendingPresentation));
  await desktop.getByRole("button", { name: "Preview Mountain.png" }).waitFor();
  await desktop
    .locator(".file-card")
    .evaluateAll((elements) =>
      Promise.all(
        elements
          .flatMap((el) => el.getAnimations())
          .map((animation) => animation.finished),
      ),
    );
  await desktop.screenshot({ path: path.join(out, "desktop-previews.png") });
  await desktop.getByRole("button", { name: "Preview Mountain.png" }).click();
  await desktop.getByRole("dialog", { name: "Mountain.png" }).waitFor();
  await desktop.getByRole("button", { name: "Close", exact: true }).click();
  await desktop
    .getByRole("checkbox", { name: "Select Mountain.png", exact: true })
    .check();
  await desktop
    .getByRole("button", { name: "Save selected", exact: true })
    .click();
  await desktop.getByText("Saved: 1", { exact: true }).waitFor();
  const photo = state.transfers.find((t) => t.name === "Mountain.png");
  assert.deepEqual(await readFile(photo.savedPath), bytes);
  assert.equal(
    state.transfers.find((t) => t.name === "Notes.txt").status,
    "ready",
  );
  await desktop
    .locator("nav")
    .getByRole("button", { name: /^All transfers/ })
    .click();
  await desktop.getByLabel("Search files").fill("Mountain");
  assert.equal(await desktop.locator(".file-card").count(), 1);
  await desktop.getByLabel("Search files").fill("");
  await desktop.getByLabel("File filter").selectOption("photos");
  assert.equal(await desktop.locator(".file-card").count(), 1);
  await desktop
    .getByRole("button", { name: "Photo grid", exact: true })
    .click();
  assert.equal(await desktop.locator(".photo-grid .file-card").count(), 1);
  await desktop.screenshot({ path: path.join(out, "history-grid-033.png") });
  assert.equal(
    await desktop
      .getByRole("button", { name: "Text and links", exact: true })
      .count(),
    0,
  );
  await phone.evaluate(() => sessionStorage.removeItem("tuda-session"));
  await phone.reload();
  await phone.getByText("Computer connected", { exact: true }).waitFor();
  assert.equal(
    await phone.locator("#text-panel,#text-input,#send-text,#notes").count(),
    0,
  );
  assert.equal(
    await phone.getByText("Text and links", { exact: true }).count(),
    0,
  );

  assert.equal(await phone.locator("#pairing").isVisible(), false);
  await desktop.getByRole("button", { name: "Settings", exact: true }).click();
  await desktop
    .getByRole("button", { name: "Run connection check", exact: true })
    .click();
  await desktop.getByText("Receiver response: OK", { exact: false }).waitFor();
  await desktop.getByRole("button", { name: "Rename", exact: true }).click();
  const nameInput = desktop.getByLabel("Device name");
  const nameSave = desktop.getByRole("button", {
    name: "Save name",
    exact: true,
  });
  assert.equal(await nameInput.inputValue(), "iPhone");
  await nameInput.scrollIntoViewIfNeeded();
  const inputBox = await nameInput.boundingBox(),
    saveBox = await nameSave.boundingBox();
  assert.ok(inputBox && saveBox);
  assert.ok(
    saveBox.x >= inputBox.x + inputBox.width + 8 ||
      saveBox.y >= inputBox.y + inputBox.height + 8,
  );
  await desktop.screenshot({ path: path.join(out, "device-edit-fixed.png") });
  await nameInput.fill("My test phone");
  await desktop.getByRole("button", { name: "Save name", exact: true }).click();
  await desktop.getByText("My test phone", { exact: true }).waitFor();

  const cleanupSelect = desktop.getByLabel("Cleanup age");
  await cleanupSelect.scrollIntoViewIfNeeded();
  const ageBox = await cleanupSelect.boundingBox(),
    cleanupBox = await desktop
      .getByRole("button", { name: "Review cleanup…", exact: true })
      .boundingBox();
  assert.ok(ageBox && cleanupBox);
  assert.ok(
    cleanupBox.x >= ageBox.x + ageBox.width + 8 ||
      cleanupBox.y >= ageBox.y + ageBox.height + 8,
  );
  await desktop.screenshot({ path: path.join(out, "storage-fixed.png") });
  await desktop.locator(".toast").waitFor({ state: "hidden" });
  const slider = desktop.getByRole("slider", { name: "Interface scale" });
  assert.equal(await slider.inputValue(), "100");
  for (const scale of [50, 100, 150, 200]) {
    await desktop
      .getByRole("button", { name: `Set scale to ${scale}%`, exact: true })
      .click();
    await desktop.waitForFunction(
      (value) =>
        document.querySelector("#interface-scale").value === String(value),
      scale,
    );
    assert.equal(
      await desktop.evaluate(
        () => getComputedStyle(document.documentElement).zoom,
      ),
      String(scale / 100),
    );
    await desktop
      .locator(".scale-row")
      .evaluate((row) => row.scrollIntoView({ block: "center" }));
    await desktop.screenshot({ path: path.join(out, `scale-${scale}.png`) });
  }
  await desktop.setViewportSize({ width: 860, height: 650 });
  await desktop
    .locator(".scale-row")
    .evaluate((row) => row.scrollIntoView({ block: "center" }));
  const bounds = await slider.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 860);
  await desktop.screenshot({ path: path.join(out, "scale-200-small.png") });
  await desktop.getByRole("button", { name: "Rename", exact: true }).click();
  const narrowInput = desktop.getByLabel("Device name"),
    narrowSave = desktop.getByRole("button", {
      name: "Save name",
      exact: true,
    });
  await narrowInput.scrollIntoViewIfNeeded();
  const narrowInputBox = await narrowInput.boundingBox(),
    narrowSaveBox = await narrowSave.boundingBox();
  assert.ok(narrowInputBox && narrowSaveBox);
  assert.ok(
    narrowSaveBox.x >= narrowInputBox.x + narrowInputBox.width + 8 ||
      narrowSaveBox.y >= narrowInputBox.y + narrowInputBox.height + 8,
  );
  assert.ok(
    narrowInputBox.x >= 0 && narrowInputBox.x + narrowInputBox.width <= 860,
  );
  await desktop.screenshot({
    path: path.join(out, "device-edit-fixed-200.png"),
  });
  await narrowSave.click();
  await desktop
    .locator(".storage-panel")
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  const narrowAge = await desktop.getByLabel("Cleanup age").boundingBox(),
    narrowClean = await desktop
      .getByRole("button", { name: "Review cleanup…", exact: true })
      .boundingBox();
  assert.ok(narrowAge && narrowClean);
  assert.ok(
    narrowClean.x >= narrowAge.x + narrowAge.width + 8 ||
      narrowClean.y >= narrowAge.y + narrowAge.height + 8,
  );
  assert.ok(narrowAge.x >= 0 && narrowAge.x + narrowAge.width <= 860);
  await desktop.screenshot({ path: path.join(out, "storage-fixed-200.png") });
  await desktop.getByRole("button", { name: "Forget", exact: true }).click();
  const narrowConfirm = desktop.locator(".feature-confirm");
  const narrowCancel = await narrowConfirm
    .getByRole("button", { name: "Cancel", exact: true })
    .boundingBox();
  const narrowForget = await narrowConfirm
    .getByRole("button", { name: "Forget device", exact: true })
    .boundingBox();
  assert.ok(narrowCancel && narrowForget);
  assert.ok(
    narrowForget.x >= narrowCancel.x + narrowCancel.width + 8 ||
      narrowForget.y >= narrowCancel.y + narrowCancel.height + 8,
  );
  assert.ok(narrowForget.x >= 0 && narrowForget.x + narrowForget.width <= 860);
  await narrowConfirm.screenshot({
    path: path.join(out, "device-forget-fixed-200.png"),
  });
  await narrowConfirm
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  assert.equal(await desktop.locator(".feature-confirm").count(), 0);
  await desktop.setViewportSize({ width: 1180, height: 900 });
  await slider.focus();
  await slider.press("Home");
  await desktop.waitForFunction(
    () => document.querySelector("#interface-scale").value === "50",
  );
  await slider.press("ArrowRight");
  await desktop.waitForFunction(
    () => document.querySelector("#interface-scale").value === "51",
  );
  await desktop
    .getByRole("button", { name: "Set scale to 150%", exact: true })
    .click();
  await desktop.waitForFunction(
    () => document.querySelector("#interface-scale").value === "150",
  );
  await desktop.getByLabel("Display language").selectOption("ru");
  await desktop
    .getByRole("heading", { name: "Всё как удобно тебе." })
    .waitFor();
  await phone
    .getByRole("heading", { name: "Передай момент." })
    .waitFor({ timeout: 10000 });
  await desktop
    .getByRole("switch", { name: "Продолжать работу в трее" })
    .click();
  await desktop.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="Продолжать работу в трее"]')
        .getAttribute("aria-checked") === "false",
  );
  await desktop
    .getByRole("button", { name: "Переименовать", exact: true })
    .click();
  await desktop
    .locator(".device-row")
    .screenshot({ path: path.join(out, "device-edit-fixed-ru.png") });
  await desktop
    .getByRole("button", { name: "Сохранить имя", exact: true })
    .click();
  await desktop
    .locator(".storage-panel")
    .screenshot({ path: path.join(out, "storage-fixed-ru.png") });
  await desktop.getByRole("button", { name: "Удалить", exact: true }).click();
  const ruConfirm = desktop.locator(".feature-confirm");
  await ruConfirm.screenshot({
    path: path.join(out, "device-forget-fixed-ru.png"),
  });
  const cancelBox = await ruConfirm
    .getByRole("button", { name: "Отмена", exact: true })
    .boundingBox();
  const forgetBox = await ruConfirm
    .getByRole("button", { name: "Удалить устройство", exact: true })
    .boundingBox();
  assert.ok(
    cancelBox && forgetBox && forgetBox.x >= cancelBox.x + cancelBox.width + 8,
  );
  await ruConfirm.getByRole("button", { name: "Отмена", exact: true }).click();
  assert.equal(companion.list().length, 1);
  await desktop
    .getByRole("button", { name: "Установить масштаб 200%", exact: true })
    .click();
  await desktop.waitForFunction(
    () => document.querySelector("#interface-scale").value === "200",
  );
  await desktop.setViewportSize({ width: 860, height: 650 });
  await desktop.getByRole("button", { name: "Удалить", exact: true }).click();
  const ruNarrow = desktop.locator(".feature-confirm");
  const ruNarrowBox = await ruNarrow.boundingBox(),
    ruDeleteBox = await ruNarrow
      .getByRole("button", { name: "Удалить устройство", exact: true })
      .boundingBox();
  assert.ok(
    ruNarrowBox &&
      ruDeleteBox &&
      ruDeleteBox.x >= ruNarrowBox.x &&
      ruDeleteBox.x + ruDeleteBox.width <=
        ruNarrowBox.x + ruNarrowBox.width + 1,
  );
  await ruNarrow.screenshot({
    path: path.join(out, "device-forget-fixed-ru-200.png"),
  });
  await ruNarrow.getByRole("button", { name: "Отмена", exact: true }).click();
  await desktop.setViewportSize({ width: 1180, height: 900 });
  await desktop
    .getByRole("button", { name: "Установить масштаб 150%", exact: true })
    .click();
  await desktop.waitForFunction(
    () => document.querySelector("#interface-scale").value === "150",
  );
  assert.equal(
    await phone.locator("#text-panel,#text-input,#send-text,#notes").count(),
    0,
  );
  await phone.screenshot({
    path: path.join(out, "phone-files-only-ru.png"),
    fullPage: true,
  });
  await desktop.getByRole("switch", { name: "Уменьшить анимации" }).click();
  await desktop.waitForFunction(() => document.querySelector(".reduce-motion"));
  await desktop
    .getByRole("switch", { name: "Сохранять автоматически" })
    .click();
  await desktop.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="Сохранять автоматически"]')
        .getAttribute("aria-checked") === "true",
  );
  await store.flush();
  const restored = await new StateStore(path.join(profile, "state.json")).load(
    "other",
  );
  assert.equal(restored.settings.scale, 150);
  assert.equal(restored.settings.backgroundMode, false);
  assert.equal(restored.settings.language, "ru");
  assert.equal(restored.settings.address, "192.168.1.51");
  assert.equal(restored.settings.reducedMotion, true);
  assert.equal(restored.settings.autoSave, true);
  await desktop.reload();
  await desktop.getByRole("button", { name: "Настройки", exact: true }).click();
  await desktop.getByLabel("Язык интерфейса").waitFor();
  assert.equal(
    await desktop
      .getByRole("slider", { name: "Масштаб интерфейса" })
      .inputValue(),
    "150",
  );
  await desktop
    .getByRole("button", { name: "Установить масштаб 100%", exact: true })
    .click();
  await desktop
    .getByRole("button", { name: "Создать ярлык", exact: true })
    .click();
  await desktop
    .getByText("Ярлык создан на рабочем столе", { exact: true })
    .waitFor();
  assert.equal(shortcuts, 1);
  const github = desktop.getByRole("link", { name: "GitHub" });
  assert.equal(
    await github.getAttribute("href"),
    "https://github.com/w3lz0/Tuda",
  );
  await github.click();
  assert.equal(githubOpens, 1);
  await desktop.getByText("Tuda v0.3.3", { exact: true }).waitFor();
  await desktop.locator(".titlebar img").evaluate((image) => {
    if (!image.complete || !image.naturalWidth) throw Error("Missing app mark");
  });
  await desktop.locator(".settings-about").scrollIntoViewIfNeeded();
  await desktop.screenshot({ path: path.join(out, "settings-ru.png") });
  await phone.locator("#language").selectOption("en");
  await phone.getByRole("heading", { name: "Send a moment." }).waitFor();
  await phone.reload();
  await phone.getByRole("heading", { name: "Send a moment." }).waitFor();
  await phone.locator("#language").selectOption("auto");
  await phone.getByRole("heading", { name: "Передай момент." }).waitFor();
  await desktop.getByLabel("Язык интерфейса").selectOption("en");
  await phone
    .getByRole("heading", { name: "Send a moment." })
    .waitFor({ timeout: 10000 });
  const largeImage = await desktop.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext("2d"),
      pixels = ctx.createImageData(1024, 1024);
    let seed = 123456;
    for (let i = 0; i < pixels.data.length; i += 4) {
      for (let j = 0; j < 3; j++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        pixels.data[i + j] = seed >>> 24;
      }
      pixels.data[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png");
  });
  const largeBytes = Buffer.from(largeImage.split(",")[1], "base64");
  assert.ok(largeBytes.length > 2 * 1024 ** 2);
  await phone.evaluate(() => {
    Image.prototype.decode = () => new Promise(() => {});
  });
  await phone.locator("#files").setInputFiles([
    {
      name: "Discord screenshot.png",
      mimeType: "image/png",
      buffer: largeBytes,
    },
    {
      name: "Fortnite screenshot.png",
      mimeType: "image/png",
      buffer: largeBytes,
    },
  ]);
  await phone.locator("#send").click();
  await phone
    .getByText("All done! Your files are on the computer.", { exact: true })
    .waitFor();
  for (const name of ["Discord screenshot.png", "Fortnite screenshot.png"]) {
    const received = state.transfers.find((t) => t.name === name);
    assert.ok(received);
    assert.equal(received.status, "ready");
    assert.deepEqual(await readFile(received.tempPath), largeBytes);
  }
  const transport = await phone.evaluate(() => window.transferRegression);
  assert.ok(
    transport.chunkLost && transport.finishLost && transport.types.length > 6,
  );
  assert.ok(transport.types.every((type) => type === "[object Uint8Array]"));
  await desktop.evaluate(() => window.tuda.rotate());
  await phone.reload();
  await phone.getByText("Computer connected", { exact: true }).waitFor();
  assert.equal(
    await phone.locator("#text-panel,#text-input,#send-text,#notes").count(),
    0,
  );
  assert.equal(
    await phone.getByText("Text and links", { exact: true }).count(),
    0,
  );

  await desktop.getByRole("button", { name: "Forget", exact: true }).click();
  await desktop
    .locator(".feature-confirm")
    .getByRole("button", { name: "Forget device", exact: true })
    .click();
  await desktop.locator(".feature-confirm").waitFor({ state: "hidden" });
  assert.equal(companion.list().length, 0);
  await phone.reload();
  await phone
    .getByText("This link has expired. Scan the QR code again.")
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: EN default; RU/EN desktop + phone; image previews; selective batch save; bytes unchanged; no orb overlays or presentation dispatch; settings restore; token rotation. Desktop IPC is adapted.",
  );
} finally {
  await browser.close();
  await server.close();
  staticServer.close();
}
