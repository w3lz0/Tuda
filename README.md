# Tuda

<img src="assets/tuda.svg" width="72" alt="Tuda logo">

**From your phone. Right here.**

**[Download for Windows](https://github.com/w3lz0/Tuda/releases)** · [Quick start](#use-the-windows-build) · [Security](SECURITY.md)

Tuda receives files from a phone browser on a Windows computer over a local network. No phone app, account or cloud storage is required. Photos and other files keep their original bytes.

Version **0.3.3** adds resumable uploads, trusted browsers, connection diagnostics, history search and cleanup, a photo grid and first-run guidance. The interface scale and Windows taskbar fixes from 0.3.2 are retained. It is an early release, not an independently audited security product.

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

New browsers require a QR invitation and matching-code approval. Approval remembers that browser as a trusted device until removed in Settings. A random 256-bit browser credential is stored in its local storage; only its SHA-256 digest is saved on the computer. Current sessions remain IP-bound and expire after eight hours. A trusted browser can obtain a new session without another approval, including after a computer restart. Clearing browser data or changing browser removes access to the browser credential and requires approval again.

A pairing request expires after two minutes and QR invitations rotate after ten minutes. Resetting the QR code invalidates current sessions and cancels legacy streaming uploads; trusted-device credentials remain valid and resumable uploads keep acknowledged blocks. To revoke a remembered browser, use **Settings → Trusted devices → Forget**. This invalidates its sessions and credential and removes its unfinished resumable uploads.

The desktop receiver now uses port **47831** so a saved phone page keeps the same origin after a restart. If the computer's IP address changes, scan the new QR code. Browser storage is scoped to the page origin, so the new address may require desktop approval again. A port conflict stops receiver startup rather than silently changing the saved origin.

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

## Features in 0.3.3

- **Resume uploads:** files are read into bounded memory buffers and sent in acknowledged blocks of up to 1 MiB (the receiver retains its 2 MiB block limit). This avoids sending a native Safari File/Blob as the binary request body. File reads and ordinary requests have a 30-second timeout; finalization has a 120-second timeout. Metadata, blocks and finalization can be retried up to three times, reconciling the acknowledged server offset. A failed file no longer prevents later files from being sent. Optional thumbnail decoding/encoding and upload are bounded to five seconds each and never delay completion. If retries are exhausted, tap Send again; after a browser reload, reselect the same unchanged file. Files are matched by name, size, last-modified time and a digest of first/last samples. This is a resume identity check, not an end-to-end file checksum. Partial uploads persist across receiver restarts for the same trusted browser; incomplete uploads older than 24 hours are discarded on receiver startup. Completed unsaved originals do not expire.
- **Trusted devices:** up to eight remembered browsers, first approval, last authentication and session count. Names can be edited. OS/model details depend on browser reporting. iPhone and iPad names deliberately omit the reported iOS version because browsers may report a frozen or inaccurate value. Old automatic iOS names are cleaned without changing device credentials; custom names are preserved. Tuda does not invent an iPhone or Samsung model. Browser client hints are used when available.
- **Desktop navigation:** the Text and links controls have been removed from both the desktop and phone page. Existing local text history is retained.
- **Connection check:** checks this computer's receiver response, selected interface and free space; provides network/VPN/firewall steps. It cannot prove phone reachability, guest-network isolation or a VPN/firewall rule from the computer alone. HTTPS self-check uses certificate verification; a phone-trusted private CA may not be trusted by Node.js.
- **History and photos:** search by name, status/photo/date filters, list or photo grid, preview and multiple selection. Settings show unsaved storage and offer confirmed cleanup after 7/30 days or all inactive entries. Saved destination files are kept.
- **First run:** shows private-network guidance, pairing instructions and save-folder selection. Existing configurations skip this introduction; it can be reviewed using How it works.

Persistent browser credentials can also be stolen by an attacker intercepting HTTP. Remember devices only on a trusted network; HTTPS with a phone-trusted certificate remains necessary on an untrusted network. A forgotten browser needs desktop approval again even if it still knows an old invitation.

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

`dev`, `start`, `pack`, `dist` and `test:ui` first run the Electron binary installer from the locked dependency. It reuses an existing installation or downloads and verifies the required binary; initial setup needs network access. Run `npm run setup:electron` separately if needed.

`dev` builds and launches Electron. Restart it after editing source files. `pack` produces `release/0.3.3/win-unpacked/Tuda.exe` and checks packaged assets and the preload bridge. The application is unsigned; there is no code-signing certificate included.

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
