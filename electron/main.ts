import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  clipboard,
  Notification,
  nativeImage,
  Tray,
  Menu,
} from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, readFile, copyFile, unlink, readdir } from "node:fs/promises";
import QRCode from "qrcode";
import { startReceiver, addresses, type Transfer } from "./server.js";
import {
  StateStore,
  defaults,
  chooseAddress,
  copyUnique,
  validScale,
} from "./storage.js";
import {
  applicationId,
  ensureShortcut,
  GITHUB_URL,
  shortcutDetails,
  taskbarDetails,
} from "./desktop.js";
import { CompanionStore } from "./companion.js";
import { freeBytes } from "./limits.js";
import http from "node:http";
import https from "node:https";
import { requireSpace } from "./limits.js";
import { BackgroundController } from "./background.js";
const dirname = path.dirname(fileURLToPath(import.meta.url));
let window: BrowserWindow;
let tray: Tray | undefined;
let lifecycle: BackgroundController;
let appIcon: Electron.NativeImage;
let icoPath = "";
let shuttingDown = false,
  canExit = false;
let receiver: Awaited<ReturnType<typeof startReceiver>> | undefined;
let store: StateStore;
let companion: CompanionStore;
let qr = "",
  connected = false,
  error = "",
  starting = true,
  selectedAddress = "";
let settings = defaults("");
let transfers: Transfer[] = [];
const tr = (en: string, ru: string) => (settings.language === "ru" ? ru : en);
const state = () => ({
  starting,
  error,
  connected,
  qr,
  addresses: addresses(),
  address: selectedAddress,
  port: receiver?.port,
  url:
    receiver && selectedAddress
      ? `${receiver.scheme}://${selectedAddress}:${receiver.port}/#${receiver.token}`
      : "",
  settings,
  devices: companion?.list() || [],
  notes: companion?.messages() || [],
  pairings: receiver?.pending() || [],
  transfers: transfers.slice(0, 1000).map(({ tempPath, ...t }) => t),
});
const publish = () => {
  if (window && !window.isDestroyed())
    window.webContents.send("state", state());
};
const persist = () => store.save(settings, transfers);
async function updateQR() {
  if (!receiver) return;
  const next = chooseAddress(settings.address, addresses());
  if (next && next !== receiver.host) await receiver.rebind(next);
  selectedAddress = next ? receiver.host : "";
  qr = selectedAddress
    ? await QRCode.toDataURL(
        `${receiver.scheme}://${selectedAddress}:${receiver.port}/#${receiver.token}`,
        { width: 400, margin: 2, errorCorrectionLevel: "M" },
      )
    : "";
  publish();
}
const saving = new Set<string>();
async function saveTransfer(t: Transfer, folder?: string) {
  if (saving.has(t.id)) return false;
  saving.add(t.id);
  try {
    if (t.status === "saved") return true;
    if (t.status !== "ready" || !t.tempPath) return false;
    let destination: string;
    if (folder) destination = await copyUnique(t.tempPath, folder, t.name);
    else {
      const result = await dialog.showSaveDialog(window, {
        defaultPath: path.join(
          settings.folder || app.getPath("downloads"),
          t.name,
        ),
        buttonLabel: tr("Save", "Сохранить"),
      });
      if (result.canceled || !result.filePath) return false;
      destination = result.filePath;
      await requireSpace(path.dirname(destination), t.size);
      await copyFile(t.tempPath, destination);
    }
    t.savedPath = destination;
    t.status = "saved";
    await unlink(t.tempPath).catch(() => {});
    delete t.tempPath;
    await persist();
    publish();
    return true;
  } finally {
    saving.delete(t.id);
  }
}

function syncTray() {
  if (!settings.backgroundMode) {
    if (tray) {
      lifecycle.show();
      tray.destroy();
      tray = undefined;
    }
    return;
  }
  try {
    if (!tray) {
      tray = new Tray(appIcon.resize({ width: 32, height: 32 }));
      tray.setToolTip("Tuda");
      tray.on("click", () => lifecycle.show());
      tray.on("double-click", () => lifecycle.show());
      tray.on("balloon-click", () => lifecycle.show());
    }
    if (error === "trayFailed") error = "";
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: tr("Open Tuda", "Открыть Tuda"),
          click: () => lifecycle.show(),
        },
        { type: "separator" },
        {
          label: tr("Quit Tuda", "Выйти из Tuda"),
          click: () => lifecycle.quit(),
        },
      ]),
    );
  } catch {
    tray?.destroy();
    tray = undefined;
    error = "trayFailed";
    publish();
  }
}
function notifyBackground() {
  const body = tr(
    "Tuda is running in the background. File reception is still active.",
    "Tuda работает в фоне. Приём файлов остаётся активным.",
  );
  try {
    if (process.platform === "win32" && tray) {
      tray.displayBalloon({
        title: "Tuda",
        content: body,
        icon: appIcon,
        iconType: "custom",
        respectQuietTime: true,
      });
    } else if (Notification.isSupported())
      new Notification({ title: "Tuda", body, icon: appIcon }).show();
  } catch {}
}
if (process.platform === "win32")
  app.setAppUserModelId(applicationId(app.isPackaged));
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (lifecycle) lifecycle.show();
  });
  app.whenReady().then(async () => {
    if (process.platform === "win32" && app.isPackaged) {
      try {
        const programs = path.join(
          app.getPath("appData"),
          "Microsoft",
          "Windows",
          "Start Menu",
          "Programs",
        );
        await mkdir(programs, { recursive: true });
        ensureShortcut(
          shell,
          path.join(programs, "Tuda.lnk"),
          shortcutDetails(
            process.execPath,
            app.getAppPath(),
            process.execPath,
            true,
          ),
        );
      } catch {}
    }
    store = new StateStore(path.join(app.getPath("userData"), "state.json"));
    try {
      const saved = await store.load(app.getPath("downloads"));
      settings = saved.settings;
      transfers = saved.transfers;
    } catch {
      settings = defaults(app.getPath("downloads"));
      error = "settingsLoad";
    }
    companion = new CompanionStore(
      path.join(app.getPath("userData"), "companions.json"),
    );
    try {
      await companion.load();
    } catch {
      error = "trustLoad";
    }
    const incoming = path.join(app.getPath("userData"), "incoming");
    await mkdir(incoming, { recursive: true });
    const known = new Set(transfers.map((t) => t.tempPath).filter(Boolean));
    for (const entry of await readdir(incoming)) {
      const file = path.join(incoming, entry);
      if (
        !known.has(file) &&
        !/^[a-f0-9-]{36}\.resume$/.test(entry) &&
        entry !== "uploads.json"
      )
        await unlink(file).catch(() => {});
    }
    const pngPath = app.isPackaged
      ? path.join(process.resourcesPath, "tuda.png")
      : path.join(app.getAppPath(), "assets/tuda.png");
    icoPath = app.isPackaged
      ? path.join(process.resourcesPath, "tuda.ico")
      : path.join(app.getAppPath(), "assets/tuda.ico");
    appIcon = nativeImage.createFromBuffer(await readFile(pngPath));
    if (appIcon.isEmpty()) throw new Error("Tuda icon could not be decoded");
    const windowIcon = process.platform === "win32" ? icoPath : appIcon;
    window = new BrowserWindow({
      show: false,
      width: 1180,
      height: 820,
      minWidth: 860,
      minHeight: 650,
      backgroundColor: "#171717",
      title: "Tuda",
      icon: windowIcon,
      autoHideMenuBar: true,
      titleBarStyle: "hidden",
      titleBarOverlay: { color: "#171717", symbolColor: "#b9b9b9", height: 50 },
      webPreferences: {
        preload: path.join(dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    window.setIcon(windowIcon);
    if (process.platform === "win32")
      window.setAppDetails(
        taskbarDetails(
          process.execPath,
          app.getAppPath(),
          icoPath,
          app.isPackaged,
        ),
      );
    lifecycle = new BackgroundController({
      window,
      enabled: () => settings.backgroundMode,
      trayAvailable: () => !!tray && !tray.isDestroyed(),
      notify: notifyBackground,
      quit: () => app.quit(),
    });
    window.on("close", (event) => lifecycle.close(event));
    window.on("session-end", () => lifecycle.beginQuit());
    syncTray();
    window.webContents.session.setPermissionRequestHandler((_, __, callback) =>
      callback(false),
    );
    window.webContents.session.setPermissionCheckHandler(() => false);
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    const handle = (
      channel: string,
      handler: Parameters<typeof ipcMain.handle>[1],
    ) =>
      ipcMain.handle(channel, (event, ...args) => {
        if (
          event.sender !== window.webContents ||
          event.senderFrame !== window.webContents.mainFrame
        )
          throw Error("Untrusted IPC sender");
        return handler(event, ...args);
      });
    handle("state", () => state());
    handle("approvePairing", (_, id: unknown, allow: unknown) => {
      if (typeof id !== "string" || typeof allow !== "boolean") return false;
      return receiver?.approve(id, allow) || false;
    });
    handle("openGitHub", async () => {
      await shell.openExternal(GITHUB_URL);
    });
    handle("createShortcut", async () => {
      if (process.platform !== "win32")
        return { ok: false, error: "shortcutFailed" };
      try {
        const icon = app.isPackaged
          ? path.join(process.resourcesPath, "tuda.ico")
          : path.join(app.getAppPath(), "assets/tuda.ico");
        const details = shortcutDetails(
          process.execPath,
          app.getAppPath(),
          icon,
          app.isPackaged,
        );
        const destination = path.join(
          app.getPath("desktop"),
          app.isPackaged ? "Tuda.lnk" : "Tuda Development.lnk",
        );
        const ok = shell.writeShortcutLink(destination, "create", details);
        if (!ok) return { ok: false, error: "shortcutFailed" };
        const actual = shell.readShortcutLink(destination);
        return {
          ok:
            path.resolve(actual.target).toLowerCase() ===
            path.resolve(details.target).toLowerCase(),
        };
      } catch {
        return { ok: false, error: "shortcutFailed" };
      }
    });
    handle("save", async (_, id: string) => {
      try {
        const t = transfers.find((t) => t.id === id);
        return t ? { ok: await saveTransfer(t) } : { ok: false };
      } catch {
        return { ok: false, error: "saveFailed" };
      }
    });
    handle("saveMany", async (_, ids: unknown) => {
      if (
        !Array.isArray(ids) ||
        ids.length > 1000 ||
        !ids.every((id) => typeof id === "string")
      )
        return { saved: 0, failed: 0 };
      const selected = transfers.filter(
        (t) =>
          ids.includes(t.id) && t.status === "ready" && !t.pendingPresentation,
      );
      if (!selected.length) return { saved: 0, failed: 0 };
      const result = await dialog.showOpenDialog(window, {
        title: tr("Save selected files", "Сохранить выбранные файлы"),
        defaultPath: settings.folder,
        properties: ["openDirectory", "createDirectory"],
      });
      if (result.canceled) return { saved: 0, failed: 0, canceled: true };
      let saved = 0,
        failed = 0;
      for (const t of selected) {
        try {
          if (await saveTransfer(t, result.filePaths[0])) saved++;
        } catch {
          failed++;
        }
      }
      return { saved, failed };
    });
    handle("reveal", (_, id: string) => {
      const t = transfers.find((t) => t.id === id);
      if (t?.savedPath) shell.showItemInFolder(t.savedPath);
    });
    handle("remove", async (_, id: string) => {
      const t = transfers.find((t) => t.id === id);
      if (!t || t.status === "receiving" || saving.has(id)) return;
      saving.add(t.id);
      try {
        await receiver?.removeUpload(t.id);
        if (t.tempPath) await unlink(t.tempPath).catch(() => {});
        transfers = transfers.filter((t) => t.id !== id);
        await persist();
        publish();
      } finally {
        saving.delete(t.id);
      }
    });
    handle("forgetDevice", async (_, id: unknown) => {
      if (typeof id !== "string") return;
      const removed = receiver
        ? await receiver.forgetDevice(id)
        : (await companion.forget(id), []);
      transfers = transfers.filter((t) => !removed?.includes(t.id));
      await persist();
      connected = false;
      publish();
    });
    handle("renameDevice", async (_, id: unknown, name: unknown) => {
      if (typeof id !== "string" || typeof name !== "string")
        throw Error("Invalid device");
      await companion.rename(id, name);
      publish();
    });
    handle("sendText", async (_, id: unknown, text: unknown) => {
      if (typeof id !== "string" || typeof text !== "string")
        throw Error("Invalid text");
      await companion.send(id, text, "computer");
      publish();
    });
    handle("copyText", (_, id: unknown) => {
      const note = companion.messages().find((n) => n.id === id);
      if (note) clipboard.writeText(note.text);
    });
    handle("clearNotes", async () => {
      const result = await dialog.showMessageBox(window, {
        type: "question",
        buttons: [
          tr("Cancel", "Отмена"),
          tr("Clear text history", "Очистить историю текста"),
        ],
        defaultId: 0,
        cancelId: 0,
        message: tr(
          "Remove all exchanged text from this computer?",
          "Удалить весь переданный текст с этого компьютера?",
        ),
      });
      if (result.response === 1) {
        await companion.clearNotes();
        publish();
      }
    });
    handle("cleanup", async (_, days: unknown) => {
      if (typeof days !== "number" || ![0, 7, 30].includes(days))
        throw Error("Invalid age");
      const result = await dialog.showMessageBox(window, {
        type: "question",
        buttons: [tr("Cancel", "Отмена"), tr("Remove", "Удалить")],
        defaultId: 0,
        cancelId: 0,
        message: tr(
          "Remove old received files and history? Saved files on disk are kept.",
          "Удалить старые полученные файлы и записи? Сохранённые файлы на диске останутся.",
        ),
      });
      if (result.response !== 1) return;
      const expired = transfers.filter(
        (t) =>
          t.status !== "receiving" &&
          !saving.has(t.id) &&
          t.createdAt <= Date.now() - days * 86400000,
      );
      const removed = new Set<string>();
      for (const t of expired) {
        if (saving.has(t.id) || t.status === "receiving") continue;
        saving.add(t.id);
        try {
          await receiver?.removeUpload(t.id);
          if (t.tempPath) await unlink(t.tempPath).catch(() => {});
          removed.add(t.id);
        } catch {
        } finally {
          saving.delete(t.id);
        }
      }
      transfers = transfers.filter((t) => !removed.has(t.id));
      await persist();
      publish();
    });
    handle("diagnose", async () => {
      let listener = false;
      if (receiver) {
        const url = `${receiver.scheme}://${receiver.host}:${receiver.port}/`;
        listener = await new Promise<boolean>((resolve) => {
          const req = (receiver!.scheme === "https" ? https : http).get(
            url,
            (res) => {
              res.resume();
              resolve(res.statusCode === 200);
            },
          );
          req.setTimeout(3000, () => {
            req.destroy();
            resolve(false);
          });
          req.on("error", () => resolve(false));
        });
      }
      return {
        listener,
        address: selectedAddress,
        addresses: addresses(),
        port: receiver?.port,
        scheme: receiver?.scheme,
        freeSpace: Number(await freeBytes(app.getPath("userData"))),
      };
    });
    handle("settings", async (_, input: Record<string, unknown>) => {
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw Error("Invalid settings");
      for (const key of [
        "autoSave",
        "onboardingDone",
        "notifications",
        "reducedMotion",
        "backgroundMode",
      ] as const)
        if (typeof input[key] === "boolean") settings[key] = input[key];
      if (validScale(input.scale)) settings.scale = input.scale;
      if (input.language === "en" || input.language === "ru")
        settings.language = input.language;
      if (
        typeof input.address === "string" &&
        addresses().includes(input.address)
      ) {
        if (receiver && receiver.host !== input.address)
          await receiver.rebind(input.address);
        settings.address = input.address;
      }
      await persist();
      syncTray();
      await updateQR();
      publish();
    });
    handle("folder", async () => {
      const result = await dialog.showOpenDialog(window, {
        defaultPath: settings.folder,
        properties: ["openDirectory", "createDirectory"],
      });
      if (!result.canceled) {
        settings.folder = result.filePaths[0];
        await persist();
        publish();
      }
    });
    handle("rotate", async () => {
      if (receiver) {
        receiver.rotate();
        connected = false;
        await updateQR();
      }
    });
    handle("release", async () => {
      for (const t of transfers)
        if (t.status !== "receiving") t.pendingPresentation = false;
      await persist();
      publish();
    });
    handle("copy", () => {
      const url = state().url;
      if (url) clipboard.writeText(url);
    });
    await window.loadFile(path.join(dirname, "../dist/index.html"));
    window.show();
    try {
      const certPath = process.env.TUDA_TLS_CERT,
        keyPath = process.env.TUDA_TLS_KEY;
      if (!!certPath !== !!keyPath)
        throw Error("Both TLS certificate and key are required");
      const tls =
        certPath && keyPath
          ? { cert: await readFile(certPath), key: await readFile(keyPath) }
          : undefined;
      if (error === "trustLoad")
        throw Error("Trusted device store could not be loaded");
      receiver = await startReceiver({
        host: chooseAddress(settings.address, addresses()) || "127.0.0.1",
        tls,
        directory: incoming,
        companion,
        port: 47831,
        phoneScript: await readFile(
          path.join(dirname, "../dist/phone.js"),
          "utf8",
        ),
        phoneStyle: await readFile(
          path.join(dirname, "../dist/phone.css"),
          "utf8",
        ),
        onPairingsChanged: (requests) => {
          publish();
          if (requests.length) lifecycle.show();
        },
        onThumbnail: async (id, preview) => {
          const file = transfers.find((t) => t.id === id);
          if (file) {
            file.preview = preview;
            await persist();
            publish();
          }
        },
        phoneHTML: await readFile(
          path.join(dirname, "../dist/phone.html"),
          "utf8",
        ),
        preferences: () => ({
          language: settings.language,
          reducedMotion: settings.reducedMotion,
        }),
        onConnect: () => {
          connected = true;
          publish();
        },
        onTransfer: (t) => {
          const i = transfers.findIndex((x) => x.id === t.id);
          if (i < 0) {
            transfers.unshift(t);
            if (transfers.length > 1000) {
              const index = transfers.findIndex(
                (file) => file.status === "saved" || file.status === "error",
              );
              if (index >= 0) transfers.splice(index, 1);
            }
          } else transfers[i] = t;
          publish();
          if (t.status === "error" || t.status === "paused")
            void persist().catch(() => {});
        },
        onComplete: async (t) => {
          t.pendingPresentation = false;
          const i = transfers.findIndex((x) => x.id === t.id);
          if (i >= 0) transfers[i] = t;
          if (settings.autoSave) {
            try {
              await saveTransfer(t, settings.folder);
            } catch {
              t.error = "autoSaveFailed";
            }
          }
          await persist();
          if (settings.notifications && Notification.isSupported()) {
            try {
              (() => {
                const notification = new Notification({
                  title: tr("Your file is here", "Файл уже здесь"),
                  body: t.name,
                  icon: appIcon,
                });
                notification.on("click", () => lifecycle.show());
                notification.show();
              })();
            } catch {}
          }
        },
      });
      await updateQR();
    } catch {
      if (error !== "trustLoad") error = "serverFailed";
    }
    starting = false;
    publish();
    const refresh = setInterval(() => {
      if (receiver) void updateQR().catch(() => {});
    }, 5000);
    refresh.unref();
  });
  app.on("window-all-closed", () => {
    if (!shuttingDown) app.quit();
  });
  app.on("before-quit", (event) => {
    if (canExit) return;
    event.preventDefault();
    if (shuttingDown) return;
    shuttingDown = true;
    lifecycle?.beginQuit();
    void Promise.resolve()
      .then(() => receiver?.close())
      .catch(() => {})
      .then(() => store?.flush())
      .catch(() => {})
      .then(() => {
        tray?.destroy();
        tray = undefined;
        canExit = true;
        app.quit();
      });
  });
}
