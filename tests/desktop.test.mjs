import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shortcutDetails,
  applicationId,
  ensureShortcut,
  taskbarDetails,
  APP_ID,
  GITHUB_URL,
} from "../dist-electron/desktop.js";
test("Windows shortcut points to Tuda, keeps its AppUserModelID and uses the embedded executable icon", () => {
  const exe = "C:\\Apps\\Tuda\\Tuda.exe",
    icon = "C:\\Apps\\Tuda\\resources\\tuda.ico";
  const packaged = shortcutDetails(
    exe,
    "C:\\Apps\\Tuda\\resources\\app.asar",
    icon,
    true,
  );
  assert.equal(packaged.target, exe);
  assert.equal(packaged.args, "");
  assert.equal(packaged.icon, exe);
  assert.equal(packaged.iconIndex, 0);
  assert.equal(packaged.appUserModelId, APP_ID);
  assert.equal(packaged.cwd, "C:\\Apps\\Tuda");
  const dev = shortcutDetails(
    "C:\\Dev\\electron.exe",
    "C:\\My Projects\\Tuda",
    "C:\\My Projects\\Tuda\\assets\\tuda.ico",
    false,
  );
  assert.equal(dev.args, '"C:\\My Projects\\Tuda"');
  assert.notEqual(dev.appUserModelId, packaged.appUserModelId);
  assert.equal(dev.appUserModelId, applicationId(false));
  assert.equal(dev.icon, "C:\\My Projects\\Tuda\\assets\\tuda.ico");
  assert.equal(GITHUB_URL, "https://github.com/w3lz0/Tuda");
});

test("taskbar uses the embedded executable icon, stable identity and correct relaunch command", () => {
  const icon = "C:\\Apps\\Tuda\\resources\\tuda.ico";
  const details = taskbarDetails(
    "C:\\Apps\\Tuda\\Tuda.exe",
    "unused",
    icon,
    true,
  );
  assert.equal(details.appId, APP_ID);
  assert.equal(details.appIconPath, "C:\\Apps\\Tuda\\Tuda.exe");
  assert.equal(details.appIconIndex, 0);
  assert.equal(details.relaunchDisplayName, "Tuda");
  assert.equal(details.relaunchCommand, '"C:\\Apps\\Tuda\\Tuda.exe"');
  const dev = taskbarDetails(
    "C:\\Dev\\electron.exe",
    "C:\\My Projects\\Tuda",
    icon,
    false,
  );
  assert.equal(dev.appId, applicationId(false));
  assert.notEqual(dev.appId, details.appId);
  assert.equal(dev.appIconPath, icon);
  assert.equal(
    dev.relaunchCommand,
    '"C:\\Dev\\electron.exe" "C:\\My Projects\\Tuda"',
  );
});

test("repairs an obsolete registered shortcut without rewriting a valid one", () => {
  const executable = "C:\\Apps\\Tuda Windows App\\Tuda.exe";
  const details = shortcutDetails(executable, "unused", executable, true);
  const destination = "C:\\Start Menu\\Programs\\Tuda.lnk";
  let current = { ...details, target: "C:\\Removed\\Tuda.exe", icon: "" };
  const writes = [];
  const shell = {
    readShortcutLink: () => current,
    writeShortcutLink: (file, operation, value) => {
      writes.push({ file, operation, value });
      current = { ...value };
      return true;
    },
  };
  assert.equal(ensureShortcut(shell, destination, details), true);
  assert.deepEqual(writes, [
    { file: destination, operation: "create", value: details },
  ]);
  assert.equal(ensureShortcut(shell, destination, details), true);
  assert.equal(writes.length, 1);
  const moved = shortcutDetails(
    "C:\\Moved\\Tuda.exe",
    "unused",
    "unused",
    true,
  );
  assert.equal(ensureShortcut(shell, destination, moved), true);
  assert.equal(current.target, moved.target);
  assert.equal(current.icon, moved.target);
  assert.equal(writes.length, 2);
});
test("creates a missing registration and reports write failure", () => {
  const details = shortcutDetails(
    "C:\\Apps\\Tuda.exe",
    "unused",
    "unused",
    true,
  );
  const shell = {
    readShortcutLink: () => {
      throw Error("Missing");
    },
    writeShortcutLink: () => false,
  };
  assert.equal(ensureShortcut(shell, "Tuda.lnk", details), false);
});

test("migrates the legacy taskbar identity even when executable and icon are already correct", () => {
  const executable = "C:\\Apps\\Tuda Windows App\\Tuda.exe";
  const details = shortcutDetails(executable, "unused", executable, true);
  let current = { ...details, appUserModelId: "app.tuda.desktop" };
  assert.notEqual(current.appUserModelId, details.appUserModelId);
  const shell = {
    readShortcutLink: () => current,
    writeShortcutLink: (_, operation, updated) => {
      assert.equal(operation, "create");
      current = { ...updated };
      return true;
    },
  };
  assert.equal(ensureShortcut(shell, "Tuda.lnk", details), true);
  assert.equal(current.appUserModelId, APP_ID);
  assert.equal(current.target, executable);
});
