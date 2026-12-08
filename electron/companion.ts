import { randomBytes, randomUUID, createHash } from "node:crypto";
import { readFile, writeFile, rename, mkdir, stat } from "node:fs/promises";
import path from "node:path";
export type Device = {
  id: string;
  name: string;
  customName?: boolean;
  agent: string;
  createdAt: number;
  lastSeen: number;
  connections: number;
  hash: string;
};
export type Note = {
  id: string;
  deviceId: string;
  text: string;
  from: "phone" | "computer";
  createdAt: number;
};
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function deviceLabel(agent: string) {
  const ios = agent.match(/(?:CPU (?:iPhone )?OS|iPhone OS) ([\d_]+)/);
  if (ios) return /iPad/.test(agent) ? "iPad" : "iPhone";
  if (/Android 10; K[;)]/.test(agent)) return "Android browser";
  const android = agent.match(/Android ([\d.]+)/),
    model = agent.match(/; ([^;()]{2,60}) Build\//);
  if (android) return `Android ${android[1]}${model ? " · " + model[1] : ""}`;
  return /Windows/.test(agent)
    ? "Windows browser"
    : /Macintosh/.test(agent)
      ? "Mac browser"
      : "Phone browser";
}
export class CompanionStore {
  private devices: Device[] = [];
  private notes: Note[] = [];
  private queue = Promise.resolve();
  private enrolled = new Map<string, Promise<{ id: string; secret: string }>>();
  constructor(private file: string) {}
  async load() {
    try {
      if ((await stat(this.file)).size > 1024 * 1024)
        throw Error("Companion state too large");
      const value = JSON.parse(await readFile(this.file, "utf8"));
      if (!Array.isArray(value.devices) || !Array.isArray(value.notes))
        throw Error("Invalid companion state");
      this.devices = value.devices
        .filter(
          (d: Device) =>
            d &&
            typeof d.id === "string" &&
            typeof d.name === "string" &&
            typeof d.agent === "string" &&
            /^[a-f0-9]{64}$/.test(d.hash),
        )
        .slice(0, 8)
        .map((d: Device) => {
          const ios = d.agent.match(
            /(?:CPU (?:iPhone )?OS|iPhone OS) ([\d_]+)/,
          );
          const oldName = ios
            ? `${/iPad/.test(d.agent) ? "iPad" : "iPhone"} · iOS ${ios[1].replaceAll("_", ".")}`
            : "";
          return !d.customName && d.name === oldName
            ? { ...d, name: deviceLabel(d.agent) }
            : d;
        });
      this.notes = value.notes
        .filter(
          (n: Note) =>
            n &&
            typeof n.text === "string" &&
            n.text.length <= 16000 &&
            ["phone", "computer"].includes(n.from),
        )
        .slice(-100);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  private save() {
    const snapshot = JSON.stringify({
      devices: this.devices,
      notes: this.notes,
    });
    this.queue = this.queue
      .catch(() => {})
      .then(async () => {
        await mkdir(path.dirname(this.file), { recursive: true });
        await writeFile(this.file + ".tmp", snapshot, { mode: 0o600 });
        await rename(this.file + ".tmp", this.file);
      });
    return this.queue;
  }
  list() {
    return this.devices.map(({ hash, ...device }) => device);
  }
  enroll(sessionId: string, agent: string, name?: string) {
    let pending = this.enrolled.get(sessionId);
    if (!pending) {
      pending = (async () => {
        if (this.devices.length >= 8) throw Error("trustedLimit");
        const secret = randomBytes(32).toString("hex"),
          id = randomUUID(),
          now = Date.now();
        this.devices.push({
          id,
          name: name || deviceLabel(agent),
          agent: agent.slice(0, 256),
          createdAt: now,
          lastSeen: now,
          connections: 1,
          hash: digest(secret),
        });
        try {
          await this.save();
        } catch (error) {
          this.devices = this.devices.filter((d) => d.id !== id);
          throw error;
        }
        return { id, secret };
      })();
      this.enrolled.set(sessionId, pending);
      void pending.catch(() => this.enrolled.delete(sessionId));
    }
    return pending;
  }
  async restore(secret: string) {
    if (!/^[a-f0-9]{64}$/.test(secret)) return undefined;
    const device = this.devices.find((d) => d.hash === digest(secret));
    if (!device) return undefined;
    device.lastSeen = Date.now();
    device.connections++;
    await this.save();
    return device.id;
  }
  async rename(id: string, name: string) {
    const device = this.devices.find((d) => d.id === id);
    if (!device || !name.trim() || name.length > 80 || /[\x00-\x1f]/.test(name))
      throw Error("Invalid device");
    device.name = name.trim();
    device.customName = true;
    await this.save();
  }
  async forget(id: string) {
    this.devices = this.devices.filter((d) => d.id !== id);
    this.notes = this.notes.filter((n) => n.deviceId !== id);
    await this.save();
  }
  messages(deviceId?: string) {
    return this.notes.filter((n) => !deviceId || n.deviceId === deviceId);
  }
  async send(deviceId: string, text: string, from: "phone" | "computer") {
    if (
      !this.devices.some((d) => d.id === deviceId) ||
      !text.trim() ||
      text.length > 16000
    )
      throw Error("Invalid message");
    const note: Note = {
      id: randomUUID(),
      deviceId,
      text: text.trim(),
      from,
      createdAt: Date.now(),
    };
    this.notes = [...this.notes, note].slice(-100);
    while (Buffer.byteLength(JSON.stringify(this.notes)) > 512 * 1024)
      this.notes.shift();
    await this.save();
    return note;
  }
  async clearNotes() {
    this.notes = [];
    await this.save();
  }
  flush() {
    return this.queue;
  }
}
