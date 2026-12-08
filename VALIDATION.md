# Validation: Tuda 0.3.3

Version 0.3.3 adds resumable uploads, trusted browsers, device management, local connection diagnostics, history search/cleanup, photo grid and first-run guidance. The 0.3.2 Windows taskbar identity (`app.tuda.windows`), isolation, CSP, host/origin checks and legacy upload tests are retained.

## Automated verification

- `npm test`: TypeScript, production build and 39 Node tests. New coverage includes hash-only trusted credential storage, restart/revocation, device labels and migration of legacy iOS names without credential loss, bounded and scoped text, resumable ownership and offsets, receiver restart with a trusted credential, empty files, idempotent finalization, parallel quota reservations, partial cleanup and retention of completed originals.
- `npm run test:web`: production React and phone pages against the actual receiver with adapted desktop IPC/dialogs. Covers onboarding, phone approval, block uploads, original byte preservation, previews, selective save, history search/photo grid, reconnection without approval, device rename, diagnostics, scale, EN/RU and credential revocation. UI cleanup verifies removal of desktop and phone text controls and non-overlapping storage/rename controls at 100% and 200% in a minimum-sized window. Device-forget confirmation buttons are checked in Russian and at 200% scale, including cancellation that keeps trust and confirmation that revokes it.
- `npm run check:source`: own-source comment check.
- `npm run format:check`: Prettier.
- `npm run pack`: executable, required resources, preload API and every embedded executable icon frame checked against the source ICO.

## Final results

- TypeScript and production build: passed.
- 39 Node tests: passed.
- Production browser workflow: passed.
- Own-source comment check: passed, 29 files and 0 comments.
- Prettier formatting: passed.
- Windows packaging and resource checks: passed.
- Runtime audit: 0 known vulnerabilities. Installation audit: 11 moderate development toolchain findings, unchanged from the baseline.
- Native Electron UI automation: attempted, but the process failed to launch in the isolated Windows environment. Native dialogs/clipboard/tray and real Android/iPhone behavior remain manual checks.
  Browser tests do not validate native Windows dialogs, clipboard, firewall policy, taskbar or tray behavior. Node tests use synthetic files and do not replace real Android/iPhone tests.

## Security and dependency boundaries

HTTP remains unencrypted and intended only for a trusted private network. Trusted credentials persist until forgotten, whereas live sessions remain IP-bound and expire. QR reset does not delete remembered devices; use Settings to revoke trust. Device names/OS/model metadata are not authenticated hardware identity. A browser may hide exact details.

The legacy upload path still removes failed partials. The resumable path deliberately keeps acknowledged blocks: interrupted uploads older than 24 hours are discarded at receiver startup; completed unsaved originals are not expired. Reselect the same unchanged file after a browser reload. Resume matching uses metadata and first/last samples, not a full-file checksum.

The repeated runtime audit contains 0 findings; installation audit reports 11 moderate development packaging findings. No breaking dependency override or security bypass is used.

## Manual release checks

- Test pairing, trusted reconnect and partial resume on actual Android and iPhone browsers, including backgrounding and Wi-Fi interruption.
- Test native save and cleanup confirmations, clipboard, tray, explicit Quit, notifications and the taskbar icon on Windows.
- Verify exact model fallback/rename on browsers with reduced user agents.
- Review HTTP limitations and the persistent-trust revocation control.
- Choose a project license, check private vulnerability reporting and publish checksums with the Windows ZIP.

No GitHub publication or account setting was changed while preparing this release.

## iPhone upload regression checks

The phone sends memory-backed Uint8Array blocks after bounded FileReader reads rather than posting native File/Blob slices. It keeps the picker value while files are pending. Acknowledged blocks remain active between requests; the desktop shows Paused only on an explicit pause/error or after 90 seconds of inactivity. Finalization displays a finishing state. Optional thumbnails do not block receipt or later files.

Six phone-script tests cover exact bytes across multiple 1 MiB blocks, lost chunk/finalization replies, hung fetch, hung response JSON, unreadable file timeout before registration, per-file batch failure, an indefinitely pending optional thumbnail and empty files. A receiver test verifies active/paused/final states and authorization of the pause endpoint.

The production browser test uses two valid PNG fixtures larger than 2 MiB, injects a stalled native Blob transport, drops successful chunk/finalization replies and stalls optional image decoding. The receiver's saved bytes are compared with the originals. This runs Chromium with a mobile user agent; it does not prove behavior on the user's actual Safari device. The user subsequently reported that the updated build worked in Safari after waiting for a temporary request-rate limit to expire. This is a manual user report, not automated Safari coverage. The receiver still enforces 300 requests per client address per minute.

## Release archive verification: 2026-12-09

- Extracted the source ZIP into an isolated folder and installed dependencies with `npm ci` using its lockfile.
- Found and corrected a clean-install prerequisite: Electron 45 does not download its binary during dependency installation. Development, start, packaging and native UI test commands now invoke the locked Electron installer explicitly; an existing installation is reused.
- Repeated all 39 Node tests from the isolated source folder: passed. TypeScript, Vite, the production browser workflow, formatting and the source-comment check also passed.
- Packaged Windows x64 from the isolated source installation and passed entry point, resources, preload API and embedded icon-frame checks. The installer cache was placed inside the writable workspace for this sandboxed verification.
- Repeated dependency audits: 0 runtime findings; 11 moderate development-tool findings, with no high or critical findings.
- Release ZIP checks include CRC validation, complete file manifests, byte comparison against the source/build, exclusion of temporary files and private-key files, and SHA-256 checksums. The source archive includes the lockfile, tests and documentation; it excludes dependencies and generated output. The Windows archive includes the complete unpacked application and documentation.

These checks do not replace the remaining manual Windows/phone checks listed above. The Windows executable is unsigned. No GitHub publication was performed.
