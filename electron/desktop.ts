import path from "node:path";
export const APP_ID = "app.tuda.windows";
export function applicationId(packaged: boolean) {
  return packaged ? APP_ID : `${APP_ID}.development`;
}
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
    icon: packaged ? executable : icon,
    iconIndex: 0,
    appUserModelId: applicationId(packaged),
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
    appId: applicationId(packaged),
    appIconPath: shortcut.icon,
    appIconIndex: 0,
    relaunchCommand: packaged
      ? `"${executable}"`
      : `"${executable}" ${shortcut.args}`,
    relaunchDisplayName: "Tuda",
  };
}

export function ensureShortcut(
  shell: Pick<Electron.Shell, "readShortcutLink" | "writeShortcutLink">,
  destination: string,
  details: Electron.ShortcutDetails,
) {
  try {
    const current = shell.readShortcutLink(destination);
    if (
      current.target.toLowerCase() === details.target.toLowerCase() &&
      current.icon?.toLowerCase() === details.icon?.toLowerCase() &&
      current.iconIndex === details.iconIndex &&
      current.appUserModelId === details.appUserModelId &&
      (current.args || "") === (details.args || "") &&
      current.cwd?.toLowerCase() === details.cwd?.toLowerCase()
    )
      return true;
  } catch {}
  return shell.writeShortcutLink(destination, "create", details);
}
