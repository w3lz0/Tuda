import { randomUUID, createHash } from "node:crypto";
import {
  readFile,
  writeFile,
  rename,
  stat,
  unlink,
  readdir,
  open,
} from "node:fs/promises";
import path from "node:path";
import type { Transfer } from "./server.js";
import { cacheSize, requireSpace, LIMITS } from "./limits.js";
type Upload = Transfer & {
  owner: string;
  fingerprint: string;
  updatedAt: number;
  done?: boolean;
};
export class ResumableStore {
  private uploads = new Map<string, Upload>();
  private locks = new Set<string>();
  private queue = Promise.resolve();
  constructor(
    private directory: string,
    private limits = LIMITS,
    private checkSpace: (
      folder: string,
      bytes: number,
      reserve: number,
    ) => Promise<void> = requireSpace,
  ) {}
  private filename(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Invalid upload");
    return path.join(this.directory, id + ".resume");
  }
  async load() {
    try {
      const file = path.join(this.directory, "uploads.json");
      if ((await stat(file)).size > 4 * 1024 * 1024)
        throw Error("Upload state too large");
      for (const item of JSON.parse(await readFile(file, "utf8"))) {
        if (
          !item ||
          typeof item.owner !== "string" ||
          typeof item.name !== "string" ||
          !Number.isSafeInteger(item.size) ||
          item.size < 0 ||
          item.size > this.limits.fileBytes ||
          (!item.done && Date.now() - item.updatedAt > 86400000)
        )
          continue;
        try {
          if (item.done) {
            this.filename(item.id);
            this.uploads.set(item.id, item);
            continue;
          }
          const file = this.filename(item.id),
            bytes = (await stat(file)).size;
          if (bytes <= item.size)
            this.uploads.set(item.id, {
              ...item,
              tempPath: file,
              received: bytes,
              status: "paused",
            });
        } catch {}
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    for (const file of await readdir(this.directory))
      if (
        /^[a-f0-9-]{36}\.resume$/.test(file) &&
        !this.uploads.has(file.slice(0, -7))
      )
        await unlink(path.join(this.directory, file));
    return [...this.uploads.values()].filter((u) => !u.done);
  }
  private save() {
    const snapshot = JSON.stringify([...this.uploads.values()]);
    this.queue = this.queue
      .catch(() => {})
      .then(async () => {
        const file = path.join(this.directory, "uploads.json");
        await writeFile(file + ".tmp", snapshot, { mode: 0o600 });
        await rename(file + ".tmp", file);
      });
    return this.queue;
  }
  private creation = Promise.resolve();
  pendingBytes() {
    return [...this.uploads.values()].reduce(
      (s, u) => s + u.size - u.received,
      0,
    );
  }
  has(id: string) {
    return this.uploads.has(id);
  }
  ids() {
    return [...this.uploads.keys()];
  }
  activeCount() {
    return this.locks.size;
  }
  begin(
    owner: string,
    name: string,
    size: number,
    modified: number,
    sample: string,
    extra = 0,
    extraRecords = 0,
  ) {
    const result = this.creation.then(() =>
      this.beginNow(owner, name, size, modified, sample, extra, extraRecords),
    );
    this.creation = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  private async beginNow(
    owner: string,
    name: string,
    size: number,
    modified: number,
    sample: string,
    extra = 0,
    extraRecords = 0,
  ) {
    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      size > this.limits.fileBytes ||
      typeof sample !== "string" ||
      sample.length > 90000 ||
      !/^[A-Za-z0-9+/=]*$/.test(sample)
    )
      throw Error("Invalid upload metadata");
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([name, size, modified, sample]))
      .digest("hex");
    const previous = [...this.uploads.values()].find(
      (u) => u.owner === owner && u.fingerprint === fingerprint,
    );
    if (previous) {
      if (!previous.done)
        previous.received = (await stat(this.filename(previous.id))).size;
      return previous;
    }
    if (
      this.uploads.size + extraRecords >= this.limits.records ||
      this.locks.size >= 3
    )
      throw Error("Upload limit");
    const used = await cacheSize(this.directory, new Set());
    const reserved = [...this.uploads.values()].reduce(
      (s, u) => s + u.size - u.received,
      0,
    );
    if (
      used.bytes + reserved + size + extra > this.limits.cacheBytes ||
      used.count >= this.limits.records
    )
      throw Error("Storage limit");
    await this.checkSpace(
      this.directory,
      reserved + size + extra,
      this.limits.reserveBytes,
    );
    const id = randomUUID(),
      now = Date.now();
    const upload: Upload = {
      id,
      owner,
      fingerprint,
      name,
      size,
      received: 0,
      createdAt: now,
      updatedAt: now,
      status: "paused",
      tempPath: this.filename(id),
    };
    const file = await open(upload.tempPath!, "wx", 0o600);
    await file.close();
    this.uploads.set(id, upload);
    await this.save();
    return upload;
  }
  get(owner: string, id: string) {
    const u = this.uploads.get(id);
    if (!u || u.owner !== owner) throw Error("Upload not found");
    return u;
  }
  async chunk(owner: string, id: string, offset: number, bytes: Buffer) {
    const upload = this.get(owner, id);
    if (this.locks.has(id) || this.locks.size >= 3) throw Error("Upload busy");
    if (
      upload.done ||
      offset !== upload.received ||
      bytes.length > 2 * 1024 ** 2 ||
      offset + bytes.length > upload.size ||
      !bytes.length
    )
      throw Error("Invalid offset or chunk");
    this.locks.add(id);
    try {
      await this.checkSpace(
        this.directory,
        bytes.length,
        this.limits.reserveBytes,
      );
      const file = await open(this.filename(id), "r+");
      try {
        let done = 0;
        while (done < bytes.length) {
          const r = await file.write(
            bytes,
            done,
            bytes.length - done,
            offset + done,
          );
          if (!r.bytesWritten) throw Error("Write failed");
          done += r.bytesWritten;
        }
        await file.sync();
      } finally {
        await file.close();
      }
      upload.received = (await stat(this.filename(id))).size;
      upload.updatedAt = Date.now();
      await this.save();
      return upload;
    } finally {
      this.locks.delete(id);
    }
  }
  async finish(
    owner: string,
    id: string,
    complete: (u: Transfer) => Promise<void>,
  ) {
    const upload = this.get(owner, id);
    if (this.locks.has(id) || upload.received !== upload.size)
      throw Error("Incomplete upload");
    this.locks.add(id);
    try {
      const transfer: Transfer = {
        id: upload.id,
        name: upload.name,
        size: upload.size,
        received: upload.received,
        createdAt: upload.createdAt,
        tempPath: upload.tempPath,
        status: "ready",
      };
      await complete(transfer);
      upload.done = true;
      upload.status = "ready";
      await this.save();
      return transfer;
    } finally {
      this.locks.delete(id);
    }
  }
  async remove(id: string) {
    if (this.locks.has(id)) throw Error("Upload busy");
    const upload = this.uploads.get(id);
    if (upload) {
      await unlink(this.filename(id)).catch(() => {});
      this.uploads.delete(id);
      await this.save();
    }
  }
  completed(owner: string, id: string) {
    const u = this.uploads.get(id);
    return !!u && u.owner === owner && !!u.done;
  }
  async revoke(owner: string) {
    const removed = [...this.uploads.values()]
      .filter((u) => u.owner === owner && !u.done)
      .map((u) => u.id);
    for (const id of removed) await this.remove(id);
    return removed;
  }
  flush() {
    return this.queue;
  }
}
