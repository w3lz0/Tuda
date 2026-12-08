# Tuda

<img src="assets/tuda.svg" width="72" alt="Tuda logo">

**From your phone. Right here.**

**[Download for Windows](https://github.com/w3lz0/Tuda/releases)** · [Quick start](#use-the-windows-build) · [Security](SECURITY.md)

Tuda receives files from a phone browser on a Windows computer over a local network. No phone app, account or cloud storage is required. Photos and other files keep their original bytes.

Version **0.3.2** adds a persistent desktop interface scale setting from 50% to 200%, with quick stops at 50%, 100%, 150% and 200% (default 100%). It retains the security hardening introduced in 0.3.0 and the project link introduced in 0.3.1. It is an early release, not an independently audited security product.

![Tuda desktop interface with incoming files](assets/screenshots/tuda-desktop.png)

## Use the Windows build

1. Extract the entire Windows ZIP into a permanent folder.
2. Start `Tuda.exe`. Keep the `resources` folder and the other extracted files beside it.
3. Connect the phone and computer to the same trusted private network. Ethernet on the computer is supported.
4. Scan the QR code with the phone camera.
5. Compare the six-digit code on both screens and click **Allow phone** on the computer. Reject unexpected requests.
6. Choose files on the phone and send them. On the computer, use **Save as…** or select several files and use **Save selected**.

If Windows asks about network access, allow only the appropriate private network. Guest Wi-Fi and some VPNs block communication between devices.

English is the default language. Russian is available in Settings. The phone follows the computer's language unless EN or RU is selected on the phone.

## Features

- Multiple files, actual transfer progress and original file contents.
- Small photo previews prepared by the phone, without changing the original.
- Individual saving, batch saving and optional automatic saving.
- Persistent settings and local transfer history.
- Desktop shortcut creation and application icons.
- Optional background operation in the system tray.

Closing the window keeps the receiver running when **Keep running in the tray** is enabled. Click the tray icon to reopen Tuda. Use **Quit Tuda** in its menu to stop the server. Disabling background mode makes the close button quit the application. Windows notification settings can suppress the background notification.

The preferred address defaults to `192.168.1.51`. If unavailable, Tuda selects another private IPv4 address. The server binds to that specific interface. Changing the network address invalidates existing phone sessions; it is refused while an upload is active.

Desktop shortcuts point to the current executable. Recreate a shortcut if the extracted application folder moves. Windows window icons load the multi-size ICO directly. Packaged taskbar entries and shortcuts use the icon embedded in Tuda.exe. On startup, packaged builds create or repair their Tuda Start Menu shortcut to keep its target, icon and application ID current after moving the application. The stable Windows application ID is `app.tuda.windows`; development runs use `app.tuda.windows.development` and a separate desktop shortcut name. This replaces the legacy `app.tuda.desktop` identity, which can retain an obsolete taskbar icon association. Settings and history keep their existing storage location. If an old pinned shortcut shows a blank icon, unpin it, fully quit Tuda from the tray, launch the current Tuda.exe and pin its running window again.

## Security boundaries

**Default HTTP mode is only for a trusted private network. It does not encrypt files, credentials or page contents.** Device approval, origin checks and random session credentials do not protect against an attacker who can intercept or modify HTTP traffic.

For an untrusted network, use the HTTPS configuration below with a certificate already trusted by the phone, or do not use Tuda on that network. Do not expose the receiver through router port forwarding or a public tunnel.

Approval sessions are bound to the client's address, expire after eight hours and disappear when Tuda restarts or the QR code is reset. A pairing request expires after two minutes. QR invitations rotate after ten minutes. Resetting the QR code also revokes approved devices and interrupts their active uploads.

Received files are not executed or opened automatically. Tuda is not an antivirus. Only open files from sources you trust.

See [SECURITY.md](SECURITY.md) for the threat model, reporting and remaining limitations.

## Safety limits

| Resource                             | Default                                  |
| ------------------------------------ | ---------------------------------------- |
| One file                             | 10 GiB                                   |
| Temporary receive storage            | 20 GiB                                   |
| Free-space reserve                   | 256 MiB                                  |
| Simultaneous uploads                 | 3                                        |
| Files per running receiver session   | 1,000                                    |
| Pending and approved device sessions | 8                                        |
| Pairing attempts per client address  | 10 per minute                            |
| Requests per client address          | 300 per minute                           |
| Socket inactivity                    | 30 seconds                               |
| Upload request duration              | 10 minutes                               |
| Photo thumbnail                      | PNG, at most 256 × 256 pixels and 96 KiB |

Limits are enforced on the computer. Rejected and interrupted uploads are cleaned up. Large files are streamed to disk. Saving may temporarily require space for both the received copy and the destination copy.

Unsaved originals stay in the local application data directory until saved or removed. Removing a saved entry from history does not delete the saved file. Batch saving avoids overwriting existing names by adding numeric suffixes.

Previews depend on the phone browser's image support. HEIC/HEIF may show a generic file icon. Files larger than 32 MiB and images larger than 32 megapixels skip thumbnail creation but can still be transferred within the file-size limit.

## Optional HTTPS

Provide a PEM certificate and private key using these environment variables before launching the executable:

```powershell
$env:TUDA_TLS_CERT = 'C:\Certificates\tuda-cert.pem'
$env:TUDA_TLS_KEY = 'C:\Certificates\tuda-key.pem'
& '.\Tuda.exe'
```

The certificate must include the selected computer IP address in its Subject Alternative Name and be trusted on the phone. Tuda uses TLS 1.2 or newer. It does not install a certificate authority, disable certificate verification or ask you to bypass a browser warning. Invalid or incomplete TLS configuration stops receiver startup instead of falling back to HTTP.

Certificate provisioning is an advanced, manual setup. Keep the private key outside the repository and release archive. Default builds do not contain a certificate or a shared secret.

## Build and test

Use Node.js 24 LTS and npm on Windows 10/11.

```sh
npm ci
npm run dev
npm test
npm run test:web
npm run check:source
npm run format:check
npm run pack
```

`dev` builds and launches Electron. Restart it after editing source files. `pack` produces `release/0.3.2/win-unpacked/Tuda.exe` and checks packaged assets and the preload bridge. The application is unsigned; there is no code-signing certificate included.

`test:web` uses an installed Google Chrome at its standard Windows path. It runs the production React and phone pages against the actual receiver; desktop dialogs and IPC are adapted. `test:ui` targets an actual Electron instance and requires an environment able to launch Electron's Windows sandbox.

Source formatting uses Prettier. Application sources contain no comments by project preference; design notes belong in documentation. Third-party license notices in dependencies and built bundles must be preserved.

## Dependency status

The checked runtime dependency audit reports **0 known vulnerabilities**. The complete development dependency audit reports **11 moderate findings** in the Electron packaging toolchain. These are documented in [VALIDATION.md](VALIDATION.md); they are not a guarantee of application safety. No forced major-version dependency downgrade or API-incompatible override was applied to hide audit findings.

Always use `npm ci` with the committed lockfile and review dependency updates before producing a release.

## Русский

Распакуй Windows-архив целиком, запусти Tuda, отсканируй QR-код и подтверди совпадающий код на компьютере. Язык меняется в настройках. Фотографии и файлы передаются без сжатия. При закрытии окно может оставаться в трее; полный выход доступен в меню значка.

**HTTP не шифрует передачу. Используй доверенную домашнюю сеть.** Для недоверенной сети нужен HTTPS с доверенным на телефоне сертификатом. Лимиты безопасности и подтверждение устройства не заменяют защищённый канал.

## Project

[GitHub](https://github.com/w3lz0/Tuda) · [Maintainer](https://github.com/w3lz0)

A project license has not yet been selected. Add a `LICENSE` file before advertising reuse terms.
