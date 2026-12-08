import { useState } from "react";
export type DeviceInfo = {
  id: string;
  name: string;
  agent: string;
  createdAt: number;
  lastSeen: number;
  connections: number;
};
export type NoteInfo = {
  id: string;
  deviceId: string;
  text: string;
  from: string;
  createdAt: number;
};
type T = (en: string, ru: string) => string;
export type CompanionAPI = {
  forgetDevice: (id: string) => Promise<void>;
  renameDevice: (id: string, name: string) => Promise<void>;
  sendText: (id: string, text: string) => Promise<void>;
  copyText: (id: string) => Promise<void>;
  clearNotes: () => Promise<void>;
  cleanup: (days: number) => Promise<void>;
  diagnose: () => Promise<{
    listener: boolean;
    address: string;
    addresses: string[];
    port?: number;
    scheme?: string;
    freeSpace: number;
  }>;
};
export function Devices({ devices, t }: { devices: DeviceInfo[]; t: T }) {
  const [error, setError] = useState("");
  const [remove, setRemove] = useState<string>();
  const [edit, setEdit] = useState<string>();
  const [name, setName] = useState("");
  async function run(fn: () => Promise<void>) {
    try {
      setError("");
      await fn();
    } catch {
      setError(
        t("Could not update device.", "Не удалось изменить устройство."),
      );
    }
  }
  return (
    <section className="feature-panel">
      <h3>{t("Trusted devices", "Доверенные устройства")}</h3>
      <p className="muted-copy">
        {t(
          "Approved browsers reconnect automatically. Clearing browser data removes its key. Device details depend on what the browser reports.",
          "Подтверждённый браузер подключается автоматически. Очистка данных браузера удалит его ключ. Сведения об устройстве зависят от браузера.",
        )}
      </p>
      {!devices.length && (
        <p>{t("No trusted devices yet.", "Доверенных устройств пока нет.")}</p>
      )}
      {devices.map((d) => (
        <article className="device-row" key={d.id}>
          <div className="device-info">
            <strong>{d.name}</strong>
            <p>
              {t("First approved: ", "Первое подтверждение: ")}
              {new Date(d.createdAt).toLocaleString()}
            </p>
            <p>
              {t("Last connection: ", "Последнее подключение: ")}
              {new Date(d.lastSeen).toLocaleString()} ·{" "}
              {t("Sessions: ", "Сессий: ")}
              {d.connections || 1}
            </p>
            {edit === d.id && (
              <form
                className="device-name-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await window.tuda.renameDevice(d.id, name);
                    setEdit(undefined);
                  });
                }}
              >
                <input
                  autoFocus
                  aria-label={t("Device name", "Имя устройства")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                />
                <button className="small-button">
                  {t("Save name", "Сохранить имя")}
                </button>
              </form>
            )}
          </div>
          <div className="feature-actions">
            <button
              className="small-button"
              onClick={() => {
                setEdit(d.id);
                setName(d.name);
              }}
            >
              {t("Rename", "Переименовать")}
            </button>
            <button className="small-button" onClick={() => setRemove(d.id)}>
              {t("Forget", "Удалить")}
            </button>
          </div>
          {remove === d.id && (
            <div role="alert" className="feature-confirm">
              <p>
                {t(
                  "Forget this device? It will need desktop approval again. Unfinished uploads from this device will be removed.",
                  "Удалить доверие? Потребуется повторное подтверждение на ПК. Незавершённые передачи устройства будут удалены.",
                )}
              </p>
              <div className="feature-confirm-actions">
                <button
                  type="button"
                  className="small-button"
                  onClick={() => setRemove(undefined)}
                >
                  {t("Cancel", "Отмена")}
                </button>
                <button
                  type="button"
                  className="small-button danger-button"
                  onClick={() =>
                    void run(async () => {
                      await window.tuda.forgetDevice(d.id);
                      setRemove(undefined);
                    })
                  }
                >
                  {t("Forget device", "Удалить устройство")}
                </button>
              </div>
            </div>
          )}
        </article>
      ))}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function Diagnostics({ t }: { t: T }) {
  const [report, setReport] =
    useState<Awaited<ReturnType<CompanionAPI["diagnose"]>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <section className="feature-panel">
      <h3>{t("Connection check", "Проверка подключения")}</h3>
      <p>
        {t(
          "Check this computer, then follow the steps if your phone cannot open the page.",
          "Проверь компьютер и следуй подсказкам, если страница на телефоне не открывается.",
        )}
      </p>
      <button
        className="small-button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            setReport(await window.tuda.diagnose());
            setError(false);
          } catch {
            setError(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t("Run connection check", "Проверить подключение")}
      </button>
      {error && (
        <p role="alert">
          {t(
            "Check failed. Try again.",
            "Проверка не удалась. Повтори попытку.",
          )}
        </p>
      )}
      {report && (
        <div role="status">
          <p>
            {report.listener ? "✓" : "!"}{" "}
            {t("Receiver response", "Ответ приёмника")}:{" "}
            {report.listener ? t("OK", "Есть") : t("Unavailable", "Недоступен")}
          </p>
          <p>
            {t("Network address", "Адрес сети")}:{" "}
            {report.address ||
              t("No private interface", "Нет частного интерфейса")}{" "}
            · {report.port || "—"} · {report.scheme?.toUpperCase()}
          </p>
          <p>
            {t("Free space", "Свободное место")}:{" "}
            {(report.freeSpace / 1024 ** 3).toFixed(1)} GB
          </p>
          <ol>
            <li>
              {t(
                "Use the same private network on both devices. Ethernet is supported.",
                "Подключи устройства к одной частной сети. Ethernet поддерживается.",
              )}
            </li>
            <li>
              {t(
                "Allow Tuda on the private network in Windows Firewall; do not disable the firewall.",
                "Разреши Tuda в частной сети брандмауэра Windows; не отключай брандмауэр.",
              )}
            </li>
            <li>
              {t(
                "Check VPN local-network access. Guest Wi-Fi may isolate devices.",
                "Проверь доступ VPN к локальной сети. Гостевой Wi-Fi может изолировать устройства.",
              )}
            </li>
            <li>
              {t(
                "Scan a fresh QR code after an IP change. VPN and phone reachability cannot be verified from this computer alone.",
                "После смены IP отсканируй свежий QR-код. Доступность с телефона и влияние VPN нельзя достоверно проверить только с ПК.",
              )}
            </li>
          </ol>
        </div>
      )}
    </section>
  );
}
export function Welcome({
  t,
  folder,
  onDone,
}: {
  t: T;
  folder: string;
  onDone: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <div className="modal-backdrop">
      <section
        className="modal welcome"
        role="dialog"
        aria-modal="true"
        aria-label={t("Welcome to Tuda", "Добро пожаловать в Tuda")}
      >
        <span className="eyebrow">TUDA</span>
        <h2>{t("From your phone. Right here.", "С телефона. Прямо сюда.")}</h2>
        <ol>
          <li>
            {t(
              "Connect both devices to a trusted private network.",
              "Подключи устройства к доверенной частной сети.",
            )}
          </li>
          <li>
            {t(
              "Scan the QR code and compare the code before approving your phone.",
              "Отсканируй QR-код и сверь код перед подтверждением телефона.",
            )}
          </li>
          <li>
            {t(
              "Send and save files. Your browser will be remembered until you forget it.",
              "Отправляй и сохраняй файлы. Браузер останется доверенным, пока ты его не удалишь.",
            )}
          </li>
        </ol>
        <p>
          {t("Save folder", "Папка сохранения")}: {folder}
        </p>
        <button
          className="small-button"
          onClick={async () => {
            try {
              await window.tuda.folder();
            } catch {
              setError(true);
            }
          }}
        >
          {t("Choose save folder", "Выбрать папку сохранения")}
        </button>
        <p className="muted-copy">
          {t(
            "HTTP does not encrypt transfers. Use a trusted network.",
            "HTTP не шифрует передачу. Используй доверенную сеть.",
          )}
        </p>
        {error && (
          <p role="alert">
            {t(
              "Could not apply the change.",
              "Не удалось применить изменение.",
            )}
          </p>
        )}
        <button
          autoFocus
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onDone();
            } catch {
              setError(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("Continue to Tuda", "Перейти в Tuda")}
        </button>
      </section>
    </div>
  );
}
