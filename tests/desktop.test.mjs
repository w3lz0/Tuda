import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shortcutDetails,
  taskbarDetails,
  APP_ID,
  GITHUB_URL,
} from "../dist-electron/desktop.js";
test("Windows shortcut points to Tuda, keeps its AppUserModelID and uses an accessible ICO", () => {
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
  assert.equal(packaged.icon, icon);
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
  assert.equal(GITHUB_URL, "https://github.com/w3lz0/Tuda");
});

test("taskbar uses a real external ICO, stable identity and correct relaunch command", () => {
  const icon = "C:\\Apps\\Tuda\\resources\\tuda.ico";
  const details = taskbarDetails(
    "C:\\Apps\\Tuda\\Tuda.exe",
    "unused",
    icon,
    true,
  );
  assert.equal(details.appId, APP_ID);
  assert.equal(details.appIconPath, icon);
  assert.equal(details.appIconIndex, 0);
  assert.equal(details.relaunchDisplayName, "Tuda");
  assert.equal(details.relaunchCommand, '"C:\\Apps\\Tuda\\Tuda.exe"');
  const dev = taskbarDetails(
    "C:\\Dev\\electron.exe",
    "C:\\My Projects\\Tuda",
    icon,
    false,
  );
  assert.equal(
    dev.relaunchCommand,
    '"C:\\Dev\\electron.exe" "C:\\My Projects\\Tuda"',
  );
});
