# Validation: Tuda 0.3.2

The checks below are performed during preparation of this release. They are scoped verification, not a claim that every possible vulnerability has been excluded.

Changes from 0.3.1 add a persistent desktop interface scale setting (50–200%, default 100%), labeled stops and version metadata. On Windows, application windows now load the ICO directly, remain hidden until their identity and page are configured, and use the embedded executable icon for packaged taskbar entries and shortcuts. Packaged startup repairs stale Start Menu registration before showing the window; development uses a separate application ID. Receiver and security behavior are unchanged.

## Windows taskbar registration

A stale Start Menu shortcut with `app.tuda.desktop`, no explicit icon and a removed executable target can make Windows associate Tuda with a generic file icon. Packaged startup now creates or repairs `Programs/Tuda.lnk` to point to the current executable and its embedded icon before creating the window. The stable application ID is now `app.tuda.windows`, replacing the legacy `app.tuda.desktop` taskbar group. Development runs use `app.tuda.windows.development` and a separate desktop shortcut name. Tests cover a missing shortcut, stale target/icon, application relocation, registration write failure and leaving a correct shortcut untouched.

The Windows comparison test used the same executable icon and hidden-titlebar styling. The user confirmed that a fresh taskbar application ID showed the Tuda logo; switching the test window to the legacy `app.tuda.desktop` identity reproduced the generic file icon. Repairing the old shortcut alone did not resolve that association. The replacement ID is stable across future versions and does not change application settings or transfer history paths. After launching the final packaged build from its normal application folder, the user confirmed that the main Tuda taskbar button displayed the correct logo. The Start Menu shortcut was also checked to contain the current executable path, its icon and `app.tuda.windows`.

## Results for 0.3.2

- `npm test`: passed, including TypeScript, production build and 24 Node tests.
- `npm run test:web`: passed, including 50%, 100%, 150% and 200% stops, keyboard adjustment, scale persistence and slider accessibility at the minimum window size with 200% scale.
- `npm run check:source`: passed, no source comments.
- `npm run format:check`: passed.
- `npm audit --omit=dev`: 0 vulnerabilities; installation audit still reports 11 moderate development dependency findings.
- `npm run test:ui`: attempted; Electron could not launch in the isolated Windows environment. The final packaged taskbar icon was verified on the user’s Windows desktop; the rest of the automated native workflow remains unverified.
- `npm run pack`: passed; `release/0.3.2/win-unpacked/Tuda.exe` built, packaged entry point, receiver, preload bridge and required assets verified.

## Automated checks

- TypeScript checks for the renderer and Electron code.
- Twenty-four Node tests covering malformed request survival, desktop approval, invitation misuse, Host and Origin checks, cross-site requests, byte preservation, empty files, sanitization, credential rotation, quota rejection, cleanup, IP-bound session expiry, static-resource CSP, private address restrictions, settings migration, safe batch naming, tray lifecycle, real background upload, taskbar metadata, TLS certificate verification and interface rebinding.
- Production browser workflow: QR invitation, matching pairing code, desktop approval, photo preview, two file transfers, selective saving with byte comparison, English/Russian, settings persistence, shortcut/GitHub API wiring, revocation and absence of the removed orb animation.
- Packaged entry point, preload API and required assets, including external Windows icon files, byte comparison of every embedded executable icon frame against the source ICO, and phone script/style resources.
- Own-source comment check and Prettier formatting check.

The background test uses a window adapter and the actual HTTP receiver. The browser test uses adapted desktop IPC and native dialogs. Native Electron taskbar, tray, notifications and operating-system dialogs require additional manual verification on a normal Windows desktop; the isolated development environment does not provide that validation.

## Dependency audit

The checked `npm audit --omit=dev` report contains 0 vulnerabilities. The full audit contains 11 moderate findings inherited through the development packaging chain: glob/minimatch and packages depending on them, including Electron builder components.

These tools are not the application's HTTP receiver or renderer dependencies. They remain relevant to release engineering: only build reviewed source in a trusted environment. The lockfile is committed. A breaking downgrade suggested by npm was not applied without compatibility verification.

The installed Electron package is 45.6.1. Dependency databases and releases change; repeat audits before future publication.

## Manual publication steps

- Review the release ZIP, README and documented HTTP limitation.
- Test pairing and file reception on actual Android and iPhone browsers.
- Test close-to-tray, explicit Quit, notifications, shortcuts and taskbar icons on Windows.
- Choose the project license and enable private security reporting on GitHub.
- Publish the Windows ZIP as a release asset, with its SHA-256 checksum. Upload source files to the repository separately.

No GitHub publication or account setting was changed while preparing this release.
