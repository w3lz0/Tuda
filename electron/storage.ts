import { readFile, writeFile, rename, mkdir, copyFile } from "node:fs/promises";
import { requireSpace } from "./limits.js";
import { stat } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import type { Transfer } from "./server.js";
export type Settings = {
  autoSave: boolean;
  folder: string;
  notifications: boolean;
  reducedMotion: boolean;
  scale: number;
  onboardingDone: boolean;
  backgroundMode: boolean;
  language: "en" | "ru";
  address: string;
};
export function defaults(folder: string): Settings {
  return {
    autoSave: false,
    folder,
    notifications: true,
    reducedMotion: false,
    scale: 100,
    onboardingDone: false,
    backgroundMode: true,
    language: "en",
    address: "192.168.1.51",
  };
}
export function validScale(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 50 &&
    value <= 200
  );
}
export function chooseAddress(preferred: string, available: string[]) {
  return available.includes(preferred) ? preferred : available[0] || "";
}
export class StateStore {
  private queue = Promise.resolve();
  constructor(private file: string) {}
  async load(folder: string) {
    const settings = defaults(folder);
    let transfers: Transfer[] = [];
    try {
      const saved = JSON.parse(await readFile(this.file, "utf8"));
      const value = saved.settings || {};
      settings.onboardingDone = value.onboardingDone !== false;
      for (const key of [
        "autoSave",
        "onboardingDone",
        "notifications",
        "reducedMotion",
        "backgroundMode",
      ] as const)
        if (typeof value[key] === "boolean") settings[key] = value[key];
      if (typeof value.folder === "string" && value.folder)
        settings.folder = value.folder;
      if (validScale(value.scale)) settings.scale = value.scale;
      if (value.language === "en" || value.language === "ru")
        settings.language = value.language;
      if (
        typeof value.address === "string" &&
        /^\d{1,3}(\.\d{1,3}){3}$/.test(value.address)
      )
        settings.address = value.address;
      if (Array.isArray(saved.transfers))
        transfers = saved.transfers
          .filter(
            (t: Transfer) =>
              t &&
              typeof t.id === "string" &&
              typeof t.name === "string" &&
              (t.status === "saved" ||
                t.status === "ready" ||
                t.status === "paused"),
          )
          .map((t: Transfer) => ({ ...t, pendingPresentation: false }));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return { settings, transfers };
  }
  save(settings: Settings, transfers: Transfer[]) {
    const snapshot = JSON.stringify({ settings, transfers });
    this.queue = this.queue
      .catch(() => {})
      .then(async () => {
        await mkdir(path.dirname(this.file), { recursive: true });
        await writeFile(this.file + ".tmp", snapshot, "utf8");
        await rename(this.file + ".tmp", this.file);
      });
    return this.queue;
  }
  flush() {
    return this.queue;
  }
}
export async function copyUnique(source: string, folder: string, name: string) {
  await requireSpace(folder, (await stat(source)).size);
  await mkdir(folder, { recursive: true });
  const extension = path.extname(name),
    base = path.basename(name, extension);
  for (let n = 0; ; n++) {
    const destination = path.join(
      folder,
      `${base}${n ? ` (${n})` : ""}${extension}`,
    );
    try {
      await copyFile(source, destination, constants.COPYFILE_EXCL);
      return destination;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}
