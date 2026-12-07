# Validation: Tuda 0.3.1

The checks below are performed during preparation of this release. They are scoped verification, not a claim that every possible vulnerability has been excluded.

Changes from 0.3.0 are limited to the project link, removal of the BETA badge, version metadata and README presentation. Receiver and security behavior are unchanged.

## Automated checks

- TypeScript checks for the renderer and Electron code.
- Twenty Node tests covering malformed request survival, desktop approval, invitation misuse, Host and Origin checks, cross-site requests, byte preservation, empty files, sanitization, credential rotation, quota rejection, cleanup, IP-bound session expiry, static-resource CSP, private address restrictions, settings migration, safe batch naming, tray lifecycle, real background upload, taskbar metadata, TLS certificate verification and interface rebinding.
- Production browser workflow: QR invitation, matching pairing code, desktop approval, photo preview, two file transfers, selective saving with byte comparison, English/Russian, settings persistence, shortcut/GitHub API wiring, revocation and absence of the removed orb animation.
- Packaged entry point, preload API and required assets, including external Windows icon files and phone script/style resources.
- Own-source comment check and Prettier formatting check.

The background test uses a window adapter and the actual HTTP receiver. The browser test uses adapted desktop IPC and native dialogs. Native Electron taskbar, tray, notifications and operating-system dialogs require additional manual verification on a normal Windows desktop; the isolated development environment does not provide that validation.

## Dependency audit

The checked `npm audit --omit=dev` report contains 0 vulnerabilities. The full audit contains 11 moderate findings inherited through the development packaging chain: glob/minimatch and packages depending on them, including Electron builder components.

These tools are not the application's HTTP receiver or renderer dependencies. They remain relevant to release engineering: only build reviewed source in a trusted environment. The lockfile is committed. A breaking downgrade suggested by npm was not applied without compatibility verification.

The Electron package matches the registry's checked stable release, 45.6.1. Dependency databases and releases change; repeat audits before future publication.

## Manual publication steps

- Review the release ZIP, README and documented HTTP limitation.
- Test pairing and file reception on actual Android and iPhone browsers.
- Test close-to-tray, explicit Quit, notifications, shortcuts and taskbar icons on Windows.
- Choose the project license and enable private security reporting on GitHub.
- Publish the Windows ZIP as a release asset, with its SHA-256 checksum. Upload source files to the repository separately.

No GitHub publication or account setting was changed while preparing this release.
