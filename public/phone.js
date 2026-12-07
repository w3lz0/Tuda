const token =
  location.hash.slice(1) || sessionStorage.getItem("tuda-token") || "";
if (token) sessionStorage.setItem("tuda-token", token);
history.replaceState(null, "", location.pathname);
let session = sessionStorage.getItem("tuda-session") || "";
let pairingCode = "";
const $ = (id) => document.getElementById(id);
let queue = [],
  busy = false,
  paired = false,
  nextId = 0,
  preferred = "en",
  language = "en",
  reduced = false,
  messageKey = "",
  messageKind = "",
  errorMessage = "";
let override = localStorage.getItem("tuda-language") || "auto";
if (!["en", "ru", "auto"].includes(override)) override = "auto";
$("language").value = override;
const strings = {
  eyebrow: ["From your phone — right here", "С телефона — прямо сюда"],
  heading: ["Send a moment.", "Передай момент."],
  intro: [
    "Photos, videos, or any file.\nStraight to your computer.",
    "Фото, видео или любой файл.\nПрямо на твоём компьютере.",
  ],
  choose: ["Choose files", "Выбрать файлы"],
  quality: [
    "No compression. Original quality.",
    "Без сжатия. В исходном качестве.",
  ],
  send: ["Send to computer ↗", "Отправить на компьютер ↗"],
  sending: ["Sending…", "Передаём…"],
  connecting: ["Connecting…", "Подключаемся…"],
  connected: ["Computer connected", "Компьютер подключён"],
  offline: ["Not connected", "Нет подключения"],
  note: [
    "Directly over your network · No cloud or account\nKeep this page open until the transfer is complete.",
    "Напрямую по вашей сети · Без облака и регистрации\nНе закрывай страницу, пока идёт передача.",
  ],
  success: [
    "All done! Your files are on the computer.",
    "Готово! Файлы уже на компьютере.",
  ],
  received: ["Received safely", "Надёжно получен"],
  done: ["On your computer", "Уже на компьютере"],
  remove: ["Remove ", "Убрать "],
  network: [
    "Connection lost. Check Wi-Fi and try again.",
    "Связь потеряна. Проверь Wi-Fi и повтори отправку.",
  ],
  failed: [
    "Could not send this file. Please try again.",
    "Не удалось передать файл. Попробуй ещё раз.",
  ],
  scan: [
    "Open Tuda on your computer and scan the QR code again.",
    "Открой Tuda на ПК и отсканируй QR-код заново.",
  ],
};
const t = (key) => strings[key][language === "ru" ? 1 : 0];
const headers = () => ({
  Authorization: "Bearer " + session,
  "X-Tuda-Language": language,
});
const size = (n) => {
  const units = (language === "ru" ? "Б,КБ,МБ,ГБ" : "B,KB,MB,GB").split(",");
  const i = n ? Math.min(3, Math.floor(Math.log(n) / Math.log(1024))) : 0;
  return (i ? (n / 1024 ** i).toFixed(i === 3 ? 2 : 1) : n) + " " + units[i];
};
function message(key, kind = "", error = "") {
  messageKey = key;
  messageKind = kind;
  errorMessage = error;
  renderMessage();
}
function renderMessage() {
  $("message").textContent = errorMessage || (messageKey ? t(messageKey) : "");
  $("message").className = messageKind;
}
function applyLanguage() {
  language = override === "auto" ? preferred : override;
  document.documentElement.lang = language;
  $("language").querySelector("[value=auto]").textContent =
    language === "ru" ? "Как на ПК" : "Auto";
  $("pairing").hidden = !pairingCode;
  $("pairing-code").textContent = pairingCode;
  $("pairing-title").textContent =
    language === "ru"
      ? "Подтверди этот код на компьютере"
      : "Confirm this code on your computer";
  document.title =
    language === "ru" ? "Tuda · Отправить файлы" : "Tuda · Send files";
  document.body.classList.toggle("reduce-motion", reduced);
  $("eyebrow").textContent = t("eyebrow");
  $("heading").textContent = t("heading");
  $("intro").textContent = t("intro");
  $("intro").style.whiteSpace = "pre-line";
  $("choose-label").textContent = t("choose");
  $("quality").textContent = t("quality");
  $("note").textContent = t("note");
  $("note").style.whiteSpace = "pre-line";
  $("language").setAttribute(
    "aria-label",
    language === "ru" ? "Язык" : "Language",
  );
  $("connection").replaceChildren();
  if (paired) {
    const dot = document.createElement("i");
    dot.className = "connection";
    $("connection").append(dot);
  }
  $("connection").append(
    document.createTextNode(t(paired ? "connected" : "connecting")),
  );
  renderMessage();
  render();
}
$("language").onchange = () => {
  override = $("language").value;
  localStorage.setItem("tuda-language", override);
  applyLanguage();
};
function render() {
  $("list").replaceChildren();
  queue.forEach((item) => {
    const row = document.createElement("div");
    row.className = "file";
    if (item.preview) {
      const image = document.createElement("img");
      image.className = "thumb";
      image.src = item.preview;
      image.alt = item.file.name;
      image.onerror = () => {
        image.replaceWith(symbol());
      };
      row.append(image);
    } else row.append(symbol());
    const info = document.createElement("div");
    info.className = "info";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = item.file.name;
    const detail = document.createElement("div");
    detail.className = "detail";
    detail.textContent =
      size(item.file.size) +
      (item.done
        ? " · " + t("done")
        : item.serverId
          ? " · " + t("received")
          : item.progress != null
            ? " · " + item.progress + "%"
            : "");
    info.append(name, detail);
    if (item.progress != null && !item.serverId) {
      const track = document.createElement("div");
      track.className = "track";
      const fill = document.createElement("div");
      fill.style.width = item.progress + "%";
      track.append(fill);
      info.append(track);
    }
    row.append(info);
    if (!busy) {
      const remove = document.createElement("button");
      remove.className = "remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", t("remove") + item.file.name);
      remove.onclick = () => {
        if (item.preview) URL.revokeObjectURL(item.preview);
        queue = queue.filter((x) => x.id !== item.id);
        render();
      };
      row.append(remove);
    }
    $("list").append(row);
  });
  $("send").disabled = busy || !paired || !queue.some((x) => !x.done);
  $("choose").disabled = busy || !paired;
  $("send").textContent = t(busy ? "sending" : "send");
}
function symbol() {
  const icon = document.createElement("span");
  icon.className = "file-symbol";
  icon.textContent = "↗";
  return icon;
}
$("choose").onclick = () => $("files").click();
$("files").onchange = () => {
  for (const file of [...$("files").files].slice(
    0,
    Math.max(0, 100 - queue.length),
  ))
    queue.push({
      id: nextId++,
      file,
      done: false,
      preview:
        /^image\/(png|jpeg|webp|gif|avif|heic|heif|bmp)$/.test(file.type) &&
        file.size <= 32 * 1024 ** 2
          ? URL.createObjectURL(file)
          : null,
    });
  $("files").value = "";
  message("");
  render();
};
function upload(item) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/upload");
    for (const [key, value] of Object.entries(headers()))
      xhr.setRequestHeader(key, value);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(item.file.name));
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      item.progress = e.lengthComputable
        ? Math.floor((e.loaded / e.total) * 100)
        : 0;
      render();
    };
    xhr.onload = () => {
      let body = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status === 201) {
        item.serverId = body.id;
        resolve(body);
      } else reject(new Error(body.error || t("failed")));
    };
    xhr.onerror = () => reject(new Error(t("network")));
    xhr.send(item.file);
  });
}
$("send").onclick = async () => {
  if (busy) return;
  busy = true;
  message("");
  render();
  const batch = queue.filter((x) => !x.done);
  try {
    for (const item of batch) {
      if (!item.serverId) {
        item.progress = 0;
        render();
        await upload(item);
        await thumbnail(item);
      }
      item.done = true;
      render();
    }
    message("success", "success");
  } catch (error) {
    message("", "error", error.message || t("network"));
  } finally {
    busy = false;
    render();
  }
};
async function preferences() {
  if (!paired) return;
  try {
    const response = await fetch("/preferences", { headers: headers() });
    if (response.ok) {
      const prefs = await response.json();
      preferred = prefs.language === "ru" ? "ru" : "en";
      reduced = !!prefs.reducedMotion;
      applyLanguage();
    }
  } catch {}
}
async function finishConnection() {
  pairingCode = "";
  paired = true;
  message("");
  await preferences();
  applyLanguage();
}
async function checkPairing() {
  try {
    const response = await fetch("/pairing", { headers: headers() });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || t("scan"));
    if (result.status === "approved") {
      await finishConnection();
      return;
    }
    if (result.status === "rejected")
      throw Error(
        language === "ru"
          ? "Подключение отклонено на компьютере."
          : "Connection was denied on the computer.",
      );
    setTimeout(checkPairing, 1000);
  } catch (error) {
    pairingCode = "";
    session = "";
    sessionStorage.removeItem("tuda-session");
    applyLanguage();
    message("", "error", error.message || t("network"));
  }
}
async function connect() {
  try {
    if (session) {
      const resume = await fetch("/preferences", { headers: headers() });
      if (resume.ok) {
        await finishConnection();
        return;
      }
      const pending = await fetch("/pairing", { headers: headers() });
      if (pending.ok) {
        const status = await pending.json();
        if (status.status === "pending") {
          pairingCode = sessionStorage.getItem("tuda-pairing-code") || "";
          applyLanguage();
          await checkPairing();
          return;
        }
      }
      session = "";
    }
    const response = await fetch("/connect", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "X-Tuda-Language": language,
      },
    });
    const result = await response.json();
    if (response.status !== 202) throw Error(result.error || t("scan"));
    session = result.session;
    sessionStorage.setItem("tuda-session", session);
    pairingCode = result.code;
    sessionStorage.setItem("tuda-pairing-code", pairingCode);
    preferred = result.language === "ru" ? "ru" : "en";
    reduced = !!result.reducedMotion;
    applyLanguage();
    await checkPairing();
  } catch (error) {
    $("connection").textContent = t("offline");
    message("", "error", error.message || t("scan"));
  }
}
async function thumbnail(item) {
  if (!item.preview || !item.serverId) return;
  try {
    const image = new Image();
    image.src = item.preview;
    await image.decode();
    if (image.naturalWidth * image.naturalHeight > 32000000) return;
    const ratio = Math.min(
      1,
      256 / image.naturalWidth,
      256 / image.naturalHeight,
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.floor(image.naturalHeight * ratio));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (blob && blob.size <= 96 * 1024)
      await fetch("/thumbnail?id=" + encodeURIComponent(item.serverId), {
        method: "POST",
        headers: { ...headers(), "Content-Type": "image/png" },
        body: blob,
      });
  } catch {}
}
window.addEventListener("beforeunload", (event) => {
  if (busy) {
    event.preventDefault();
    event.returnValue = "";
  }
});
applyLanguage();
connect();
setInterval(preferences, 2500);
