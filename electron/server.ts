import http from "node:http";
import https from "node:https";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { networkInterfaces } from "node:os";
import { isIP } from "node:net";
import { PairingGate, type PairingRequest } from "./pairing.js";
import { LIMITS, cacheSize, requireSpace, validThumbnail } from "./limits.js";
export type Transfer = {
  id: string;
  name: string;
  size: number;
  received: number;
  status: "receiving" | "ready" | "saved" | "error";
  createdAt: number;
  tempPath?: string;
  savedPath?: string;
  error?: string;
  preview?: string;
  pendingPresentation?: boolean;
};
export function isLocalAddress(address: string) {
  if (isIP(address) !== 4) return false;
  const [a, b] = address.split(".").map(Number);
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}
export function addresses() {
  return [
    ...new Set(
      Object.values(networkInterfaces())
        .flat()
        .filter(
          (a) =>
            a &&
            a.family === "IPv4" &&
            !a.internal &&
            isLocalAddress(a.address),
        )
        .map((a) => a!.address),
    ),
  ];
}
export function safeName(input: string) {
  const name = input
    .split(/[\\/]/)
    .pop()!
    .replace(/[<>:"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 180);
  return !name || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(name)
    ? `file-${name || "upload"}`
    : name;
}
export type ReceiverOptions = {
  directory: string;
  host?: string;
  phoneHTML: string;
  phoneScript?: string;
  phoneStyle?: string;
  tls?: { cert: Buffer; key: Buffer };
  onTransfer: (t: Transfer) => void;
  onConnect: () => void;
  onComplete: (t: Transfer) => Promise<void>;
  preferences?: () => { language: "en" | "ru"; reducedMotion: boolean };
  onPairingsChanged?: (requests: PairingRequest[]) => void;
  onThumbnail?: (id: string, data: string) => Promise<void>;
  limits?: Partial<typeof LIMITS>;
  checkSpace?: (
    folder: string,
    bytes: number,
    reserve: number,
  ) => Promise<void>;
};
export async function startReceiver(options: ReceiverOptions) {
  await mkdir(options.directory, { recursive: true });
  let host = options.host || "127.0.0.1";
  if (!isLocalAddress(host))
    throw Error("A specific IPv4 interface is required");
  const limits = { ...LIMITS, ...options.limits },
    gate = new PairingGate(),
    sockets = new Set<import("node:net").Socket>(),
    active = new Map<string, { size: number; controller: AbortController }>(),
    owners = new Map<string, string>(),
    rates = new Map<string, { at: number; count: number }>();
  const inFlight = new Set<Promise<void>>();
  let closing = false;
  let rebinding: Promise<void> | undefined;
  let port = 0;
  const scheme = options.tls ? "https" : "http";
  const changed = () => options.onPairingsChanged?.(gate.pending());
  const checkSpace = options.checkSpace || requireSpace;
  function rate(key: string, max: number) {
    const now = Date.now();
    if (rates.size > 256) {
      for (const [name, value] of rates)
        if (now - value.at > 60000) rates.delete(name);
      if (rates.size > 256) return false;
    }
    let bucket = rates.get(key);
    if (!bucket || now - bucket.at >= 60000) {
      bucket = { at: now, count: 0 };
      rates.set(key, bucket);
    }
    return ++bucket.count <= max;
  }
  async function body(req: http.IncomingMessage, max: number) {
    const declared = req.headers["content-length"];
    if (declared && (!/^\d+$/.test(declared) || Number(declared) > max))
      throw Error("bodyLimit");
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > max) throw Error("bodyLimit");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, total);
  }
  function reply(
    res: http.ServerResponse,
    status: number,
    value: object | string,
    type = "application/json; charset=utf-8",
  ) {
    if (res.destroyed || res.headersSent) return;
    if (status >= 400) res.setHeader("Connection", "close");
    res.writeHead(status, { "Content-Type": type });
    res.end(typeof value === "string" ? value : JSON.stringify(value));
  }
  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    const address = req.socket.remoteAddress || "";
    const ru = req.headers["x-tuda-language"] === "ru";
    const text = (en: string, translated: string) => (ru ? translated : en);
    const fail = (status: number, en: string, translated: string) =>
      reply(res, status, { error: text(en, translated) });
    if (closing) {
      fail(503, "Receiver is stopping.", "Приём файлов останавливается.");
      return;
    }
    if (!rate(address, 300)) {
      fail(
        429,
        "Too many requests. Try again later.",
        "Слишком много запросов. Попробуйте позже.",
      );
      return;
    }
    const expectedHost = `${host}:${port}`;
    if (req.headers.host !== expectedHost) {
      fail(
        403,
        "Invalid host. Scan the current QR code.",
        "Неверный адрес. Отсканируйте текущий QR-код.",
      );
      return;
    }
    const target = req.url || "/";
    if (
      !target.startsWith("/") ||
      target.startsWith("//") ||
      target.length > 2048
    ) {
      fail(400, "Invalid request URL.", "Некорректный адрес запроса.");
      return;
    }
    let url: URL;
    try {
      url = new URL(target, `${scheme}://${expectedHost}`);
    } catch {
      fail(400, "Invalid request URL.", "Некорректный адрес запроса.");
      return;
    }
    if (
      req.headers.origin &&
      req.headers.origin !== `${scheme}://${expectedHost}`
    ) {
      fail(403, "Invalid request origin.", "Недопустимый источник запроса.");
      return;
    }
    if (req.headers["sec-fetch-site"] === "cross-site") {
      fail(
        403,
        "Cross-site requests are not allowed.",
        "Межсайтовые запросы запрещены.",
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/") {
      reply(res, 200, options.phoneHTML, "text/html; charset=utf-8");
      return;
    }
    if (req.method === "GET" && url.pathname === "/phone.js") {
      reply(
        res,
        200,
        options.phoneScript || "",
        "text/javascript; charset=utf-8",
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/phone.css") {
      reply(res, 200, options.phoneStyle || "", "text/css; charset=utf-8");
      return;
    }
    const auth = req.headers.authorization || "";
    const secret = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (req.method === "POST" && url.pathname === "/connect") {
      if (!rate("pair:" + address, 10)) {
        fail(
          429,
          "Too many pairing attempts. Wait a minute.",
          "Слишком много попыток подключения. Подождите минуту.",
        );
        return;
      }
      let session;
      try {
        session = gate.request(secret, address);
      } catch {
        fail(
          429,
          "Too many pending devices.",
          "Слишком много ожидающих устройств.",
        );
        return;
      }
      if (!session) {
        fail(
          401,
          "This link has expired. Scan the QR code again.",
          "Ссылка устарела. Отсканируйте QR-код заново.",
        );
        return;
      }
      changed();
      reply(res, 202, {
        ...session,
        status: "pending",
        ...(options.preferences?.() || {
          language: "en",
          reducedMotion: false,
        }),
      });
      return;
    }
    const session = gate.authenticate(secret, address);
    if (!session) {
      fail(
        401,
        "This link has expired. Scan the QR code again.",
        "Ссылка устарела. Отсканируйте QR-код заново.",
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/pairing") {
      reply(res, 200, { status: session.status });
      return;
    }
    if (session.status !== "approved") {
      fail(
        403,
        "Confirm this phone in Tuda on your computer.",
        "Подтвердите телефон в Tuda на компьютере.",
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/preferences") {
      reply(
        res,
        200,
        options.preferences?.() || { language: "en", reducedMotion: false },
      );
      return;
    }
    if (req.method === "POST" && url.pathname === "/thumbnail") {
      const id = url.searchParams.get("id") || "";
      if (owners.get(id) !== session.id) {
        fail(404, "File not found.", "Файл не найден.");
        return;
      }
      const bytes = await body(req, limits.thumbnailBytes);
      if (!validThumbnail(bytes)) {
        fail(400, "Unsupported thumbnail.", "Неподдерживаемая миниатюра.");
        return;
      }
      await options.onThumbnail?.(
        id,
        "data:image/png;base64," + bytes.toString("base64"),
      );
      reply(res, 200, { ok: true });
      return;
    }
    if (req.method !== "POST" || url.pathname !== "/upload") {
      fail(404, "Not found.", "Не найдено.");
      return;
    }
    if (active.size >= 3) {
      fail(
        429,
        "Wait for other transfers to finish.",
        "Дождитесь окончания других передач.",
      );
      return;
    }
    let name: string;
    try {
      name = safeName(
        decodeURIComponent(String(req.headers["x-file-name"] || "file")),
      );
    } catch {
      fail(400, "Invalid file name.", "Некорректное имя файла.");
      return;
    }
    const rawSize = req.headers["content-length"];
    const size = rawSize && /^\d+$/.test(rawSize) ? Number(rawSize) : NaN;
    if (!Number.isSafeInteger(size) || size < 0) {
      fail(411, "File size is required.", "Не указан размер файла.");
      return;
    }
    if (size > limits.fileBytes) {
      fail(
        413,
        "File exceeds the 10 GiB safety limit.",
        "Размер файла превышает защитный лимит 10 ГиБ.",
      );
      return;
    }
    if (owners.size >= limits.records) {
      fail(
        429,
        "Session file limit reached. Restart Tuda.",
        "Достигнут лимит файлов сессии. Перезапустите Tuda.",
      );
      return;
    }
    const transfer: Transfer = {
      id: randomUUID(),
      name,
      size,
      received: 0,
      status: "receiving",
      createdAt: Date.now(),
      pendingPresentation: false,
    };
    const filename = transfer.id + ".part";
    transfer.tempPath = path.join(options.directory, filename);
    const controller = new AbortController();
    active.set(filename, { size, controller });
    try {
      const occupied = await cacheSize(
        options.directory,
        new Set(active.keys()),
      );
      const reserved = [...active.values()].reduce(
        (sum, item) => sum + item.size,
        0,
      );
      if (
        occupied.bytes + reserved > limits.cacheBytes ||
        occupied.count + active.size > limits.records
      ) {
        fail(
          413,
          "Temporary storage safety limit reached. Save or remove received files.",
          "Достигнут лимит временного хранилища. Сохраните или удалите полученные файлы.",
        );
        return;
      }
      await checkSpace(options.directory, reserved, limits.reserveBytes);
      options.onTransfer({ ...transfer });
      let last = 0,
        nextDiskCheck = 8 * 1024 ** 2;
      const progress = new Transform({
        transform(chunk, _, callback) {
          transfer.received += chunk.length;
          if (transfer.received > size) {
            callback(Error("sizeMismatch"));
            return;
          }
          if (Date.now() - last > 120) {
            last = Date.now();
            try {
              options.onTransfer({ ...transfer });
            } catch {
              callback(Error("callback"));
              return;
            }
          }
          if (transfer.received >= nextDiskCheck) {
            nextDiskCheck = transfer.received + 8 * 1024 ** 2;
            checkSpace(options.directory, 0, limits.reserveBytes).then(
              () => callback(null, chunk),
              callback,
            );
          } else callback(null, chunk);
        },
      });
      await pipeline(
        req,
        progress,
        createWriteStream(transfer.tempPath, { flags: "wx", mode: 0o600 }),
        { signal: controller.signal },
      );
      if (transfer.received !== size) throw Error("sizeMismatch");
      transfer.status = "ready";
      await options.onComplete(transfer);
      owners.set(transfer.id, session.id);
      options.onTransfer({ ...transfer });
      reply(res, 201, { ok: true, id: transfer.id, name: transfer.name });
    } catch {
      await unlink(transfer.tempPath).catch(() => {});
      transfer.status = "error";
      transfer.error = "receiveFailed";
      try {
        options.onTransfer({ ...transfer });
      } catch {}
      fail(
        507,
        "Could not receive the file. Check free disk space and try again.",
        "Не удалось получить файл. Проверьте свободное место и повторите отправку.",
      );
    } finally {
      active.delete(filename);
    }
  }
  const listener = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const work = handle(req, res).catch(() => {
      reply(res, 400, { error: "Invalid request / Некорректный запрос" });
    });
    inFlight.add(work);
    void work.finally(() => inFlight.delete(work));
  };
  const server = options.tls
    ? https.createServer({ ...options.tls, minVersion: "TLSv1.2" }, listener)
    : http.createServer(listener);
  server.maxHeadersCount = 40;
  server.maxConnections = 32;
  server.headersTimeout = 15000;
  server.requestTimeout = 600000;
  server.keepAliveTimeout = 5000;
  server.setTimeout(30000, (socket) => socket.destroy());
  server.on("clientError", (_, socket) => {
    if (socket.writable)
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
  });
  const listen = (target: string, reusePort = 0) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(reusePort, target, () => {
        server.off("error", reject);
        port = (server.address() as import("node:net").AddressInfo).port;
        resolve();
      });
    });
  await listen(host);
  function rebind(target: string) {
    const operation = async () => {
      if (!isLocalAddress(target)) throw Error("Invalid interface");
      if (active.size) throw Error("Transfers are active");
      const previous = host;
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      try {
        host = target;
        await listen(target, port);
        gate.rotate();
        changed();
      } catch (error) {
        host = previous;
        await listen(previous, port);
        throw error;
      }
    };
    const run = (rebinding || Promise.resolve())
      .catch(() => {})
      .then(operation);
    rebinding = run;
    return run.finally(() => {
      if (rebinding === run) rebinding = undefined;
    });
  }
  return {
    get host() {
      return host;
    },
    get port() {
      return port;
    },
    scheme,
    get token() {
      return gate.token;
    },
    pending: () => gate.pending(),
    approve(id: string, allow: boolean) {
      const result = gate.approve(id, allow);
      changed();
      if (result && allow) options.onConnect();
      return result;
    },
    rotate() {
      gate.rotate();
      for (const item of active.values()) item.controller.abort();
      changed();
    },
    rebind,
    async close() {
      closing = true;
      for (const item of active.values()) item.controller.abort();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await Promise.allSettled([...inFlight]);
    },
  };
}
