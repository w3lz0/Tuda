import path from "node:path";
export const APP_ID = "app.tuda.desktop";
export const GITHUB_URL = "https://github.com/w3lz0/Tuda";
export function shortcutDetails(
  executable: string,
  appPath: string,
  icon: string,
  packaged: boolean,
): Electron.ShortcutDetails {
  return {
    target: executable,
    cwd: path.dirname(executable),
    args: packaged ? "" : `"${appPath}"`,
    icon,
    iconIndex: 0,
    appUserModelId: APP_ID,
    description: "Tuda — From your phone. Right here.",
  };
}

export function taskbarDetails(
  executable: string,
  appPath: string,
  icon: string,
  packaged: boolean,
): Electron.AppDetailsOptions {
  const shortcut = shortcutDetails(executable, appPath, icon, packaged);
  return {
    appId: APP_ID,
    appIconPath: icon,
    appIconIndex: 0,
    relaunchCommand: packaged
      ? `"${executable}"`
      : `"${executable}" ${shortcut.args}`,
    relaunchDisplayName: "Tuda",
  };
}
