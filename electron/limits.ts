import { statfs, lstat, readdir } from "node:fs/promises";
import path from "node:path";
export const LIMITS = {
  fileBytes: 10 * 1024 ** 3,
  cacheBytes: 20 * 1024 ** 3,
  reserveBytes: 256 * 1024 ** 2,
  records: 1000,
  thumbnailBytes: 96 * 1024,
};
export async function freeBytes(folder: string) {
  let current = path.resolve(folder);
  for (;;) {
    try {
      const result = await statfs(current, { bigint: true });
      return result.bavail * result.bsize;
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== "ENOENT" ||
        path.dirname(current) === current
      )
        throw error;
      current = path.dirname(current);
    }
  }
}
export async function requireSpace(
  folder: string,
  bytes: number,
  reserve = LIMITS.reserveBytes,
) {
  if ((await freeBytes(folder)) < BigInt(bytes) + BigInt(reserve))
    throw Error("diskFull");
}
export async function cacheSize(folder: string, excluded: Set<string>) {
  let bytes = 0,
    count = 0;
  for (const name of await readdir(folder)) {
    if (excluded.has(name)) continue;
    const info = await lstat(path.join(folder, name));
    if (info.isSymbolicLink() || !info.isFile()) continue;
    bytes += info.size;
    count++;
  }
  return { bytes, count };
}
export function validThumbnail(bytes: Buffer) {
  return (
    bytes.length >= 45 &&
    bytes.length <= LIMITS.thumbnailBytes &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.readUInt32BE(8) === 13 &&
    bytes.toString("ascii", 12, 16) === "IHDR" &&
    bytes.readUInt32BE(16) > 0 &&
    bytes.readUInt32BE(16) <= 256 &&
    bytes.readUInt32BE(20) > 0 &&
    bytes.readUInt32BE(20) <= 256 &&
    bytes[24] === 8 &&
    [2, 6].includes(bytes[25]) &&
    bytes[26] === 0 &&
    bytes[27] === 0 &&
    bytes[28] === 0
  );
}
