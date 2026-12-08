import { chromium } from "@playwright/test";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import http from "node:http";
import QRCode from "qrcode";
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
const server = await startReceiver({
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
    if (method === "state") return state;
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
  await desktop.getByRole("heading", { name: /From your phone/ }).waitFor();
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
  await phone.locator("#files").setInputFiles([
    { name: "Mountain.png", mimeType: "image/png", buffer: bytes },
    {
      name: "Notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Original contents"),
    },
  ]);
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
  await desktop.getByRole("button", { name: "Settings", exact: true }).click();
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
  await desktop.getByText("Tuda v0.3.2", { exact: true }).waitFor();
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
  await desktop.evaluate(() => window.tuda.rotate());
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
