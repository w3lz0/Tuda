import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowDownToLine,
  ScanLine,
  Clock3,
  Settings2,
  ChevronRight,
  Copy,
  RefreshCw,
  File,
  Image,
  Film,
  Music2,
  FolderOpen,
  Check,
  X,
  Wifi,
  ShieldCheck,
  Smartphone,
  CircleHelp,
  LoaderCircle,
  MoreHorizontal,
} from "lucide-react";
import "./style.css";
import {
  Devices,
  Diagnostics,
  Welcome,
  type CompanionAPI,
  type DeviceInfo,
  type NoteInfo,
} from "./features";
type Transfer = {
  id: string;
  name: string;
  size: number;
  received: number;
  createdAt: number;
  status: "receiving" | "paused" | "ready" | "saved" | "error";
  savedPath?: string;
  error?: string;
  preview?: string;
  pendingPresentation?: boolean;
};
type State = {
  starting: boolean;
  error: string;
  connected: boolean;
  qr: string;
  addresses: string[];
  address: string;
  port: number;
  url: string;
  pairings?: { id: string; code: string; address: string; createdAt: number }[];
  settings: {
    autoSave: boolean;
    folder: string;
    notifications: boolean;
    reducedMotion: boolean;
    scale: number;
    onboardingDone?: boolean;
    backgroundMode: boolean;
    language: "en" | "ru";
    address: string;
  };
  transfers: Transfer[];
  devices?: DeviceInfo[];
  notes?: NoteInfo[];
};
type API = CompanionAPI & {
  approvePairing: (id: string, allow: boolean) => Promise<boolean>;
  state: () => Promise<State>;
  save: (id: string) => Promise<{ ok: boolean; error?: string }>;
  saveMany: (
    ids: string[],
  ) => Promise<{ saved: number; failed: number; canceled?: boolean }>;
  release: () => Promise<void>;
  reveal: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  settings: (s: object) => Promise<void>;
  folder: () => Promise<void>;
  rotate: () => Promise<void>;
  copy: () => Promise<void>;
  createShortcut: () => Promise<{ ok: boolean; error?: string }>;
  openGitHub: () => Promise<void>;
  onState: (fn: (s: State) => void) => () => void;
};
declare global {
  interface Window {
    tuda: API;
  }
}
function FileIcon({ name }: { name: string }) {
  return /\.(png|jpe?g|gif|webp|heic|avif)$/i.test(name) ? (
    <Image size={20} />
  ) : /\.(mp4|mov|mkv|avi)$/i.test(name) ? (
    <Film size={20} />
  ) : /\.(mp3|wav|flac|m4a)$/i.test(name) ? (
    <Music2 size={20} />
  ) : (
    <File size={20} />
  );
}
function App() {
  const [state, setState] = useState<State>();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [age, setAge] = useState("all");
  const [grid, setGrid] = useState(false);
  const [cleanupDays, setCleanupDays] = useState(7);
  const [page, setPage] = useState("receive");
  const [help, setHelp] = useState(false);
  const [toast, setToast] = useState("");
  const [saving, setSaving] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<Transfer>();
  const [preview, setPreview] = useState<Transfer>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const t = (en: string, ru: string) =>
    state?.settings.language === "ru" ? ru : en;
  const size = (n: number) => {
    const units = t("B,KB,MB,GB", "Б,КБ,МБ,ГБ").split(",");
    const i = n ? Math.min(3, Math.floor(Math.log(n) / Math.log(1024))) : 0;
    return `${i ? (n / 1024 ** i).toFixed(i === 3 ? 2 : 1) : n} ${units[i]}`;
  };
  useEffect(() => {
    const off = window.tuda.onState(setState);
    window.tuda.state().then(setState);
    return off;
  }, []);
  useEffect(() => {
    document.documentElement.lang = state?.settings.language || "en";
  }, [state?.settings.language]);
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--interface-scale",
      String((state?.settings.scale ?? 100) / 100),
    );
  }, [state?.settings.scale]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 4500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setHelp(false);
        setPreview(undefined);
        setConfirm(undefined);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  const visible =
    state?.transfers.filter(
      (f) =>
        (!f.pendingPresentation || f.status === "error") &&
        (page !== "history" ||
          (f.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()) &&
            (filter === "all" ||
              (filter === "photos"
                ? /\.(png|jpe?g|gif|webp|heic|heif|avif)$/i.test(f.name)
                : f.status === filter)) &&
            (age === "all" ||
              f.createdAt >= Date.now() - Number(age) * 86400000))),
    ) || [];
  const ready = visible.filter((f) => f.status === "ready");
  const chosen = ready.filter((f) => selected.has(f.id));
  const errorText = (code?: string) =>
    code === "trustLoad"
      ? t(
          "Could not read trusted devices. Reception is stopped; stored credentials were not overwritten.",
          "Не удалось прочитать доверенные устройства. Приём остановлен; сохранённые ключи не перезаписаны.",
        )
      : code === "trayFailed"
        ? t(
            "The tray icon could not be created. Closing Tuda will exit the application.",
            "Не удалось создать значок трея. Закрытие окна завершит работу Tuda.",
          )
        : code === "receiveFailed"
          ? t(
              "Transfer interrupted or disk full. Please send the file again.",
              "Передача прервалась или закончилось место на диске. Отправьте файл ещё раз.",
            )
          : code === "autoSaveFailed"
            ? t(
                "Auto-save failed. Save this file manually.",
                "Автосохранение не удалось. Сохраните файл вручную.",
              )
            : code === "settingsLoad"
              ? t(
                  "Could not restore settings. Defaults are being used.",
                  "Не удалось восстановить настройки. Используются настройки по умолчанию.",
                )
              : code === "serverFailed"
                ? t(
                    "Could not start the receiver. Restart Tuda.",
                    "Не удалось запустить приём. Перезапустите Tuda.",
                  )
                : code === "saveFailed"
                  ? t(
                      "Could not save the file. Check free disk space and folder access.",
                      "Не удалось сохранить файл. Проверьте место на диске и доступ к папке.",
                    )
                  : code;
  async function action(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch {
      setToast(
        t(
          "Could not apply the change. Please try again.",
          "Не удалось применить изменение. Попробуйте ещё раз.",
        ),
      );
    }
  }
  async function save(file: Transfer) {
    setSaving(file.id);
    try {
      const result = await window.tuda.save(file.id);
      if (result.error) setToast(errorText(result.error) || "");
      else if (result.ok) setToast(t("File saved", "Файл сохранён"));
    } catch {
      setToast(errorText("saveFailed") || "");
    } finally {
      setSaving(undefined);
    }
  }
  async function saveSelected() {
    setSaving("batch");
    try {
      const result = await window.tuda.saveMany(chosen.map((f) => f.id));
      if (!result.canceled) {
        setToast(
          t(
            `Saved: ${result.saved}${result.failed ? ` · Failed: ${result.failed}` : ""}`,
            `Сохранено: ${result.saved}${result.failed ? ` · Ошибок: ${result.failed}` : ""}`,
          ),
        );
        if (!result.failed) setSelected(new Set());
      }
    } catch {
      setToast(errorText("saveFailed") || "");
    } finally {
      setSaving(undefined);
    }
  }
  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  function card(file: Transfer) {
    const progress = file.size
      ? Math.min(100, (file.received / file.size) * 100)
      : 0;
    return (
      <article
        className={`file-card ${file.status} ${selected.has(file.id) ? "is-selected" : ""}`}
        key={file.id}
      >
        {file.status === "ready" && (
          <input
            className="file-check"
            type="checkbox"
            checked={selected.has(file.id)}
            onChange={() => toggle(file.id)}
            aria-label={t("Select ", "Выбрать ") + file.name}
          />
        )}
        {file.preview ? (
          <button
            className="file-thumbnail"
            onClick={() => setPreview(file)}
            aria-label={t("Preview ", "Предпросмотр ") + file.name}
          >
            <img src={file.preview} alt={file.name} />
          </button>
        ) : (
          <div className="file-icon">
            <FileIcon name={file.name} />
          </div>
        )}
        <div className="file-info">
          <div className="file-name" title={file.name}>
            {file.name}
          </div>
          <div className="file-detail">
            {size(file.size)}
            <span>·</span>
            {file.status === "receiving"
              ? file.size > 0 && file.received >= file.size
                ? t("Finishing…", "Завершаем…")
                : `${t("Receiving", "Принимаем")} · ${Math.floor(progress)}%`
              : file.status === "paused"
                ? t(
                    "Paused · tap Send on your phone to resume",
                    "Приостановлено · нажми «Отправить» на телефоне для продолжения",
                  )
                : file.status === "saved"
                  ? t("Saved", "Сохранён")
                  : file.status === "ready"
                    ? t("Ready to save", "Готов к сохранению")
                    : t("Transfer interrupted", "Передача прервалась")}
          </div>
          {file.status === "receiving" && (
            <div className="progress">
              <div style={{ width: progress + "%" }} />
            </div>
          )}
          {file.error && (
            <div className="file-error">{errorText(file.error)}</div>
          )}
        </div>
        <div className="file-actions">
          {file.status === "ready" && (
            <button
              className="small-button"
              onClick={() => save(file)}
              disabled={!!saving}
            >
              {saving === file.id ? (
                <LoaderCircle className="spin" size={15} />
              ) : (
                <ArrowDownToLine size={15} />
              )}{" "}
              {t("Save as…", "Сохранить как…")}
            </button>
          )}
          {file.status === "saved" && (
            <button
              className="icon-button"
              title={t("Show in folder", "Показать в папке")}
              onClick={() => window.tuda.reveal(file.id)}
            >
              <FolderOpen size={18} />
            </button>
          )}
          {file.status !== "receiving" && (
            <button
              className="icon-button subtle"
              title={t("Remove from list", "Убрать из списка")}
              onClick={() =>
                file.status === "ready" || file.status === "paused"
                  ? setConfirm(file)
                  : action(() => window.tuda.remove(file.id))
              }
            >
              <X size={16} />
            </button>
          )}
        </div>
      </article>
    );
  }
  const selectionBar = ready.length > 0 && (
    <div className="selection-bar">
      <label>
        <input
          type="checkbox"
          checked={chosen.length === ready.length}
          onChange={() =>
            setSelected(
              chosen.length === ready.length
                ? new Set()
                : new Set(ready.map((f) => f.id)),
            )
          }
        />
        {t("Select all", "Выбрать все")}
      </label>
      <span>{t(`${chosen.length} selected`, `Выбрано: ${chosen.length}`)}</span>
      <button
        className="small-button"
        disabled={!chosen.length || !!saving}
        onClick={saveSelected}
      >
        {saving === "batch" ? (
          <LoaderCircle className="spin" size={14} />
        ) : (
          <ArrowDownToLine size={14} />
        )}{" "}
        {t("Save selected", "Сохранить выбранные")}
      </button>
    </div>
  );
  return (
    <div
      className={`app ${state?.settings.reducedMotion ? "reduce-motion" : ""}`}
    >
      <div className="titlebar">
        <img src="./tuda.svg" alt="" />
        <span>Tuda</span>
      </div>
      <aside className="sidebar">
        <button className="brand" onClick={() => setPage("receive")}>
          <span className="brand-icon">
            <ArrowUpRight size={25} />
          </span>
          tuda
        </button>
        <div className="sidebar-caption">
          {t("YOUR SPACE", "ТВОЁ ПРОСТРАНСТВО")}
        </div>
        <nav>
          <button
            className={page === "receive" ? "active" : ""}
            onClick={() => setPage("receive")}
          >
            <ScanLine size={18} />
            {t("Receive files", "Принять файлы")}
            <ArrowUpRight size={15} className="nav-end" />
          </button>
          <button
            className={page === "history" ? "active" : ""}
            onClick={() => setPage("history")}
          >
            <Clock3 size={18} />
            {t("All transfers", "Все передачи")}
            {ready.length > 0 && <span className="count">{ready.length}</span>}
          </button>
        </nav>
        <div className="sidebar-spacer" />
        <button
          className={`sidebar-bottom ${page === "settings" ? "active" : ""}`}
          onClick={() => setPage("settings")}
        >
          <Settings2 size={18} />
          {t("Settings", "Настройки")}
        </button>
        <button className="sidebar-bottom muted" onClick={() => setHelp(true)}>
          <CircleHelp size={18} />
          {t("How it works", "Как это работает")}
          <ArrowUpRight size={14} className="nav-end" />
        </button>
      </aside>
      <main className="main">
        <header className="topbar">
          <div>
            {page === "receive"
              ? t("File transfer", "Передача файлов")
              : page === "history"
                ? t("All transfers", "Все передачи")
                : t("Settings", "Настройки")}
            <ChevronRight size={13} />
            <span>
              {page === "receive"
                ? t("Phone → computer", "Телефон → компьютер")
                : page === "history"
                  ? t("On this computer", "На этом компьютере")
                  : t("Make it yours", "Под твой ритм")}
            </span>
          </div>
          <span className="private-pill">
            <ShieldCheck size={13} />
            {t("Directly between devices", "Напрямую между устройствами")}
          </span>
        </header>
        {!state || state.starting ? (
          <section className="loading">
            <h1>{t("Getting closer.", "Сейчас будем рядом.")}</h1>
            <p>
              {t(
                "Making room for your files",
                "Готовим пространство для твоих файлов",
              )}
            </p>
            <LoaderCircle className="spin" size={18} />
          </section>
        ) : (
          <>
            {state.error && (
              <div className="error-banner" role="alert">
                {errorText(state.error)}
              </div>
            )}
            {page === "receive" ? (
              <section
                className={`receive-page ${visible.length ? "has-files" : ""}`}
              >
                <div className="hero-heading">
                  <span className="eyebrow">
                    {t(
                      "FEWER STEPS. CLOSER FILES.",
                      "МЕНЬШЕ ДЕЙСТВИЙ. БЛИЖЕ ФАЙЛЫ.",
                    )}
                  </span>
                  <h1>
                    {t("From your phone.", "С телефона.")}
                    <br />
                    <span>{t("Right here.", "Прямо сюда.")}</span>
                  </h1>
                  <p>
                    {t(
                      "Scan the QR code with your phone camera",
                      "Отсканируй QR-код камерой телефона",
                    )}
                    <br />
                    {t(
                      "and send what you need. We’ll take it from there.",
                      "и отправь то, что нужно. Остальное — за нами.",
                    )}
                  </p>
                </div>
                <div className="pair-card">
                  <div className="qr-side">
                    {state.qr ? (
                      <div className="qr-frame">
                        <img
                          src={state.qr}
                          alt={t(
                            "Phone pairing QR code",
                            "QR-код подключения телефона",
                          )}
                        />
                      </div>
                    ) : (
                      <div className="no-network">
                        <Wifi size={32} />
                        <span>
                          {t(
                            "Connect to Wi-Fi or Ethernet",
                            "Подключись к Wi-Fi или Ethernet",
                          )}
                        </span>
                      </div>
                    )}
                    <div className="qr-caption">
                      <ScanLine size={14} />
                      {t("Point your phone camera", "Наведи камеру телефона")}
                    </div>
                  </div>
                  <div className="pair-description">
                    <span className="step-label">
                      {t("ONE SIMPLE CONNECTION", "ОДНО ПРОСТОЕ ПОДКЛЮЧЕНИЕ")}
                    </span>
                    <h2>
                      {t("Your phone is", "Твой телефон —")}
                      <br />
                      {t("almost here.", "уже почти здесь.")}
                    </h2>
                    <p>
                      {t(
                        "Connect both devices to the same Wi-Fi.",
                        "Подключи устройства к одной сети Wi-Fi.",
                      )}
                      <br />
                      {t(
                        "A sending page opens on your phone.",
                        "На телефоне откроется страница отправки.",
                      )}
                      <br />
                      {t(
                        "No app to install.",
                        "Устанавливать ничего не нужно.",
                      )}
                    </p>
                    <div
                      className={`connection-badge ${state.connected ? "connected" : ""}`}
                    >
                      <span className="status-dot" />
                      {state.connected
                        ? t("Phone connected", "Телефон подключён")
                        : t(
                            "Waiting for your phone",
                            "Ждём подключения телефона",
                          )}
                    </div>
                    <div className="pair-tools">
                      <button
                        disabled={!state.url}
                        onClick={() =>
                          action(async () => {
                            await window.tuda.copy();
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          })
                        }
                      >
                        {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
                        {copied
                          ? t("Copied", "Скопировано")
                          : t("Copy link", "Скопировать ссылку")}
                      </button>
                      <span />
                      <button
                        title={t(
                          "Replace the pairing link",
                          "Обновить ссылку подключения",
                        )}
                        onClick={() => action(() => window.tuda.rotate())}
                      >
                        <RefreshCw size={14} />
                        {t("New code", "Обновить код")}
                      </button>
                    </div>
                  </div>
                </div>
                <div className="benefits">
                  <span>
                    <ShieldCheck size={14} />
                    {t("No compression", "Без сжатия")}
                  </span>
                  <span>
                    <File size={14} />
                    {t("Any format", "Любой формат")}
                  </span>
                  <span>
                    <Wifi size={14} />
                    {t("Works offline", "Без интернета")}
                  </span>
                </div>
                <div className="section-label">
                  <h3>
                    {t("Incoming files", "Входящие файлы")}{" "}
                    {ready.length > 0 && <span>{ready.length}</span>}
                  </h3>
                  <button onClick={() => setPage("history")}>
                    {t("All transfers", "Все передачи")}{" "}
                    <ChevronRight size={14} />
                  </button>
                </div>

                {selectionBar}
                {visible.length ? (
                  <div className={`file-list ${grid ? "photo-grid" : ""}`}>
                    {visible.map(card)}
                  </div>
                ) : (
                  <div className="empty-inbox">
                    <div className="empty-icon">
                      <ArrowDownToLine size={21} />
                    </div>
                    <div>
                      <h3>
                        {t(
                          "What you send will appear here",
                          "Здесь появится то, что ты отправишь",
                        )}
                      </h3>
                      <p>
                        {t(
                          "Photos, documents, videos. Original quality.",
                          "Фотографии, документы, видео. В исходном качестве.",
                        )}
                      </p>
                    </div>
                    <MoreHorizontal size={19} />
                  </div>
                )}
                <footer className="page-footer">
                  {t(
                    "No account. No extra steps. Just Tuda.",
                    "Без аккаунта. Без лишних шагов. Просто Tuda.",
                  )}
                </footer>
              </section>
            ) : page === "history" ? (
              <section className="content-page">
                <span className="eyebrow">
                  {t("ALL IN ONE PLACE", "В ОДНОМ МЕСТЕ")}
                </span>
                <h1>{t("Your transfers.", "Твои передачи.")}</h1>
                <p className="intro">
                  {t(
                    "Received files and everything you’ve already saved.",
                    "Полученные файлы и то, что уже сохранено на компьютере.",
                  )}
                </p>
                {page === "history" && (
                  <div className="history-tools">
                    <input
                      aria-label={t("Search files", "Поиск файлов")}
                      placeholder={t(
                        "Search by file name…",
                        "Поиск по имени файла…",
                      )}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <select
                      aria-label={t("File filter", "Фильтр файлов")}
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="all">{t("All files", "Все файлы")}</option>
                      <option value="photos">
                        {t("Photos", "Фотографии")}
                      </option>
                      <option value="ready">
                        {t("Unsaved", "Несохранённые")}
                      </option>
                      <option value="saved">{t("Saved", "Сохранённые")}</option>
                      <option value="paused">
                        {t("Paused", "Приостановленные")}
                      </option>
                    </select>
                    <select
                      aria-label={t("Date filter", "Фильтр по дате")}
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                    >
                      <option value="all">{t("All dates", "Все даты")}</option>
                      <option value="1">
                        {t("Last day", "Последние сутки")}
                      </option>
                      <option value="7">
                        {t("Last 7 days", "Последние 7 дней")}
                      </option>
                      <option value="30">
                        {t("Last 30 days", "Последние 30 дней")}
                      </option>
                    </select>
                    <button
                      className="small-button"
                      aria-pressed={grid}
                      onClick={() => setGrid(!grid)}
                    >
                      {grid
                        ? t("List view", "Список")
                        : t("Photo grid", "Сетка фото")}
                    </button>
                  </div>
                )}
                {selectionBar}
                {visible.length ? (
                  <div className={`file-list ${grid ? "photo-grid" : ""}`}>
                    {visible.map(card)}
                  </div>
                ) : (
                  <div className="history-empty">
                    <Clock3 size={36} />
                    <h2>{t("A fresh start", "Пока чистый лист")}</h2>
                    <p>
                      {t(
                        "Send your first file to see it here.",
                        "Отправь первый файл с телефона — он появится здесь.",
                      )}
                    </p>
                    <button
                      className="primary"
                      onClick={() => setPage("receive")}
                    >
                      {t("Connect your phone", "Подключить телефон")}{" "}
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <section className="content-page settings-page">
                <span className="eyebrow">
                  {t("MAKE IT YOURS", "ПОД ТВОЙ РИТМ")}
                </span>
                <h1>
                  {t("Just the way you like it.", "Всё как удобно тебе.")}
                </h1>
                <p className="intro">
                  {t(
                    "A few simple settings. Nothing extra.",
                    "Несколько простых настроек. Ничего лишнего.",
                  )}
                </p>
                <h3 className="settings-label">{t("Language", "Язык")}</h3>
                <div className="settings-group">
                  <div className="setting-row">
                    <div>
                      <h4>{t("Display language", "Язык интерфейса")}</h4>
                      <p>
                        {t(
                          "Also used on the phone sending page.",
                          "Также используется на странице отправки с телефона.",
                        )}
                      </p>
                    </div>
                    <select
                      aria-label={t("Display language", "Язык интерфейса")}
                      value={state.settings.language}
                      onChange={(e) =>
                        action(() =>
                          window.tuda.settings({ language: e.target.value }),
                        )
                      }
                    >
                      <option value="en">English</option>
                      <option value="ru">Русский</option>
                    </select>
                  </div>
                </div>
                <h3 className="settings-label">
                  {t("Appearance", "Внешний вид")}
                </h3>
                <div className="settings-group">
                  <div className="setting-row scale-row">
                    <div className="scale-heading">
                      <label htmlFor="interface-scale">
                        {t("Interface scale", "Масштаб интерфейса")}
                      </label>
                      <output htmlFor="interface-scale">
                        {state.settings.scale}%
                      </output>
                    </div>
                    <input
                      id="interface-scale"
                      type="range"
                      min="50"
                      max="200"
                      step="1"
                      list="scale-stops"
                      value={state.settings.scale}
                      aria-valuetext={`${state.settings.scale}%`}
                      onChange={(e) =>
                        action(() =>
                          window.tuda.settings({
                            scale: Number(e.target.value),
                          }),
                        )
                      }
                    />
                    <datalist id="scale-stops">
                      {[50, 100, 150, 200].map((value) => (
                        <option key={value} value={value} label={`${value}%`} />
                      ))}
                    </datalist>
                    <div className="scale-stops">
                      {[50, 100, 150, 200].map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-label={t(
                            `Set scale to ${value}%`,
                            `Установить масштаб ${value}%`,
                          )}
                          onClick={() =>
                            action(() => window.tuda.settings({ scale: value }))
                          }
                        >
                          {value}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <h3 className="settings-label">{t("Files", "Файлы")}</h3>
                <div className="settings-group">
                  <Setting
                    title={t("Save automatically", "Сохранять автоматически")}
                    description={t(
                      "Save received files directly to your chosen folder.",
                      "Сразу сохранять полученные файлы в выбранную папку.",
                    )}
                    checked={state.settings.autoSave}
                    onChange={(v) =>
                      action(() => window.tuda.settings({ autoSave: v }))
                    }
                  />
                  <div className="setting-row">
                    <div>
                      <h4>{t("Save folder", "Папка сохранения")}</h4>
                      <p className="folder-path" title={state.settings.folder}>
                        {state.settings.folder}
                      </p>
                    </div>
                    <button
                      className="small-button"
                      onClick={() => action(() => window.tuda.folder())}
                    >
                      <FolderOpen size={16} />
                      {t("Change", "Изменить")}
                    </button>
                  </div>
                </div>
                <h3 className="settings-label">
                  {t("Application", "Приложение")}
                </h3>
                <div className="settings-group">
                  <Setting
                    title={t(
                      "Keep running in the tray",
                      "Продолжать работу в трее",
                    )}
                    description={t(
                      "Closing the window keeps file reception active. Quit using the tray menu.",
                      "При закрытии окна приём файлов продолжится. Выход — через меню трея.",
                    )}
                    checked={state.settings.backgroundMode}
                    onChange={(v) =>
                      action(() => window.tuda.settings({ backgroundMode: v }))
                    }
                  />
                  <Setting
                    title={t(
                      "Receive notifications",
                      "Уведомления о получении",
                    )}
                    description={t(
                      "Let me know when a file reaches this computer.",
                      "Сообщать, когда файл уже на компьютере.",
                    )}
                    checked={state.settings.notifications}
                    onChange={(v) =>
                      action(() => window.tuda.settings({ notifications: v }))
                    }
                  />
                  <Setting
                    title={t("Reduce motion", "Уменьшить анимации")}
                    description={t(
                      "Use simpler interface transitions.",
                      "Более спокойные переходы интерфейса.",
                    )}
                    checked={state.settings.reducedMotion}
                    onChange={(v) =>
                      action(() => window.tuda.settings({ reducedMotion: v }))
                    }
                  />
                </div>
                <h3 className="settings-label">
                  {t("Desktop", "Рабочий стол")}
                </h3>
                <div className="settings-group">
                  <div className="setting-row">
                    <div>
                      <h4>{t("Desktop shortcut", "Ярлык на рабочем столе")}</h4>
                      <p>
                        {t(
                          "Launch Tuda directly from your desktop.",
                          "Запускай Tuda прямо с рабочего стола.",
                        )}
                      </p>
                    </div>
                    <button
                      className="small-button"
                      onClick={() =>
                        action(async () => {
                          const result = await window.tuda.createShortcut();
                          setToast(
                            result.ok
                              ? t(
                                  "Desktop shortcut created",
                                  "Ярлык создан на рабочем столе",
                                )
                              : t(
                                  "Could not create the shortcut. Check desktop folder access.",
                                  "Не удалось создать ярлык. Проверь доступ к папке рабочего стола.",
                                ),
                          );
                        })
                      }
                    >
                      <ArrowUpRight size={15} />
                      {t("Create shortcut", "Создать ярлык")}
                    </button>
                  </div>
                </div>
                <h3 className="settings-label">
                  {t("Connection", "Подключение")}
                </h3>
                <div className="settings-group">
                  <div className="setting-row">
                    <div>
                      <h4>{t("Computer address", "Адрес компьютера")}</h4>
                      <p>
                        {t("Preferred: ", "Предпочтительный: ")}
                        {state.settings.address}
                      </p>
                      {state.address !== state.settings.address && (
                        <p>
                          {t(
                            "Preferred address unavailable; using an active network.",
                            "Предпочтительный адрес недоступен; используется активная сеть.",
                          )}
                        </p>
                      )}
                    </div>
                    <select
                      aria-label={t("Network address", "Сетевой адрес")}
                      value={state.address}
                      onChange={(e) =>
                        action(() =>
                          window.tuda.settings({ address: e.target.value }),
                        )
                      }
                    >
                      {state.addresses.map((a) => (
                        <option key={a}>{a}</option>
                      ))}
                    </select>
                  </div>
                  <div className="setting-row">
                    <div>
                      <h4>
                        {t("New pairing link", "Новая ссылка подключения")}
                      </h4>
                      <p>
                        {t(
                          "The old link will stop accepting new requests.",
                          "Старая ссылка перестанет принимать новые запросы.",
                        )}
                      </p>
                    </div>
                    <button
                      className="small-button"
                      onClick={() =>
                        action(async () => {
                          await window.tuda.rotate();
                          setToast(t("QR code updated", "QR-код обновлён"));
                        })
                      }
                    >
                      <RefreshCw size={14} />
                      {t("Refresh", "Обновить")}
                    </button>
                  </div>
                </div>
                <div className="settings-note">
                  <ShieldCheck size={18} />
                  <p>
                    {t(
                      "Approve your phone on this computer. Use a trusted local network; HTTP mode does not encrypt traffic. Unsaved files remain local.",
                      "Подтверди телефон на компьютере. Используй доверенную локальную сеть: режим HTTP не шифрует трафик. Несохранённые файлы остаются на ПК.",
                    )}
                  </p>
                </div>
                <Devices t={t} devices={state.devices || []} />
                <Diagnostics t={t} />
                <section className="feature-panel storage-panel">
                  <h3>{t("Storage and history", "Хранилище и история")}</h3>
                  <p className="storage-summary">
                    <span>
                      {t("Unsaved originals", "Несохранённые оригиналы")}
                    </span>
                    <strong>
                      {size(
                        state.transfers
                          .filter((f) => f.status !== "saved")
                          .reduce(
                            (n, f) =>
                              n +
                              (Number.isFinite(f.received) ? f.received : 0),
                            0,
                          ),
                      )}
                    </strong>
                  </p>
                  <div className="storage-controls">
                    <div className="storage-age">
                      <label htmlFor="cleanup-age">
                        {t("Entries to remove", "Какие записи удалить")}
                      </label>
                      <select
                        id="cleanup-age"
                        aria-label={t(
                          "Cleanup age",
                          "Возраст записей для очистки",
                        )}
                        value={cleanupDays}
                        onChange={(e) => setCleanupDays(Number(e.target.value))}
                      >
                        <option value={7}>
                          {t("Older than 7 days", "Старше 7 дней")}
                        </option>
                        <option value={30}>
                          {t("Older than 30 days", "Старше 30 дней")}
                        </option>
                        <option value={0}>
                          {t(
                            "All completed and paused entries",
                            "Все завершённые и приостановленные записи",
                          )}
                        </option>
                      </select>
                    </div>
                    <button
                      className="small-button"
                      onClick={() =>
                        action(() => window.tuda.cleanup(cleanupDays))
                      }
                    >
                      {t("Review cleanup…", "Очистить…")}
                    </button>
                  </div>
                  <p className="muted-copy">
                    {t(
                      "A confirmation appears before removing unsaved files. Saved files on disk are kept.",
                      "Перед удалением несохранённых файлов появится подтверждение. Сохранённые файлы на диске останутся.",
                    )}
                  </p>
                </section>
                <footer className="settings-about">
                  <span>Tuda v0.3.3</span>
                  <a
                    href="https://github.com/w3lz0/Tuda"
                    onClick={(event) => {
                      event.preventDefault();
                      action(() => window.tuda.openGitHub());
                    }}
                  >
                    GitHub <ArrowUpRight size={12} />
                  </a>
                </footer>
              </section>
            )}
          </>
        )}
      </main>
      {state?.pairings?.[0] && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={t("Confirm your phone", "Подтвердите телефон")}
          >
            <h2>{t("Is this your phone?", "Это твой телефон?")}</h2>
            <p>
              {t(
                "Check that this code matches the one on your phone. Only approve a device you recognize. This browser will be remembered until removed from Trusted devices in Settings.",
                "Сверь код с экраном телефона. Разрешай подключение только своего устройства. Браузер останется доверенным, пока ты не удалишь его в настройках.",
              )}
            </p>
            <div className="pairing-code">{state.pairings[0].code}</div>
            <p>{state.pairings[0].address}</p>
            <div className="confirm-actions">
              <button
                className="small-button"
                onClick={() =>
                  action(() =>
                    window.tuda.approvePairing(state.pairings![0].id, false),
                  )
                }
              >
                {t("Deny", "Отклонить")}
              </button>
              <button
                className="primary"
                onClick={() =>
                  action(() =>
                    window.tuda.approvePairing(state.pairings![0].id, true),
                  )
                }
              >
                {t("Allow phone", "Разрешить телефон")}
              </button>
            </div>
          </section>
        </div>
      )}
      {state && !state.starting && state.settings.onboardingDone === false && (
        <Welcome
          t={t}
          folder={state.settings.folder}
          onDone={() => window.tuda.settings({ onboardingDone: true })}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
      {help && (
        <div className="modal-backdrop" onClick={() => setHelp(false)}>
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={t("How it works", "Как это работает")}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              autoFocus
              className="modal-close icon-button"
              onClick={() => setHelp(false)}
              aria-label={t("Close", "Закрыть")}
            >
              <X size={20} />
            </button>
            <div className="modal-icon">
              <Smartphone size={26} />
            </div>
            <h2>
              {t("Two devices.", "Два устройства.")}
              <br />
              {t("One simple action.", "Одно простое действие.")}
            </h2>
            <ol>
              <li>
                {t(
                  "Connect both devices to the same home network.",
                  "Подключи телефон и компьютер к одной домашней сети.",
                )}
              </li>
              <li>
                {t(
                  "Scan the QR code with your phone camera.",
                  "Отсканируй QR-код обычной камерой телефона.",
                )}
              </li>
              <li>
                {t(
                  "Choose files and tap Send.",
                  "Выбери файлы на странице и нажми «Отправить».",
                )}
              </li>
              <li>
                {t(
                  "Select what to save on your computer.",
                  "Выбери, что сохранить на компьютере.",
                )}
              </li>
            </ol>
            <Diagnostics t={t} />
            <div className="help-note">
              {t(
                "Page won’t open? Check your network address, VPN local-network access and Windows private-network firewall permission. Guest Wi-Fi may isolate devices.",
                "Страница не открывается? Проверь адрес сети, доступ VPN к локальной сети и разрешение брандмауэра Windows для частной сети. Гостевой Wi-Fi может изолировать устройства.",
              )}
            </div>
            <button className="primary" onClick={() => setHelp(false)}>
              {t("Got it", "Всё понятно")} <Check size={16} />
            </button>
          </section>
        </div>
      )}
      {preview && (
        <div className="modal-backdrop" onClick={() => setPreview(undefined)}>
          <section
            className="modal preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label={preview.name}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              autoFocus
              className="modal-close icon-button"
              aria-label={t("Close", "Закрыть")}
              onClick={() => setPreview(undefined)}
            >
              <X size={20} />
            </button>
            <img src={preview.preview} alt={preview.name} />
            <h3>{preview.name}</h3>
            <p>
              {size(preview.size)} ·{" "}
              {t("Original file is unchanged", "Оригинальный файл не изменён")}
            </p>
            {preview.status === "ready" && (
              <button
                className="primary"
                disabled={!!saving}
                onClick={() => save(preview)}
              >
                {t("Save as…", "Сохранить как…")}
              </button>
            )}
          </section>
        </div>
      )}
      {confirm && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={t("Remove temporary file", "Удалить временный файл")}
          >
            <h2>{t("Remove this file?", "Убрать файл?")}</h2>
            <p>
              {t(
                `“${confirm.name}” has not been saved. Its temporary copy will be deleted.`,
                `«${confirm.name}» ещё не сохранён. Его временная копия будет удалена.`,
              )}
            </p>
            <div className="confirm-actions">
              <button
                autoFocus
                className="small-button"
                onClick={() => setConfirm(undefined)}
              >
                {t("Keep", "Оставить")}
              </button>
              <button
                className="primary"
                onClick={() => {
                  action(() => window.tuda.remove(confirm.id));
                  setConfirm(undefined);
                }}
              >
                {t("Remove", "Удалить")}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function Setting({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="setting-row">
      <div>
        <h4>{title}</h4>
        <p>{description}</p>
      </div>
      <button
        className={`toggle ${checked ? "on" : ""}`}
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
