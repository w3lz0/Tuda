# Security policy

## Supported version

Security hardening in this repository targets versions 0.3.x. Versions 0.2.x should not be used as a security baseline. They accept QR credentials without desktop device approval and include a malformed-request crash that is fixed in 0.3.0.

## Reporting

Use GitHub private vulnerability reporting for `w3lz0/Tuda` when it is enabled. If unavailable, ask the maintainer for a private contact channel without posting exploitation instructions, credentials or personal files in a public issue.

Provide the version, Windows version, transport mode, a minimal reproduction and the expected and observed behavior. Use synthetic files. Never include a real QR invitation, session credential or certificate private key.

## Threat model

Tuda is a local file receiver running with the user's Windows permissions. Each installation generates its own secrets. There is no shared control server, shared installation password, automatic remote update channel or remote command-execution API.

The receiver is intended for a trusted private network. HTTP is the default transport and provides no confidentiality or server authentication. HTTPS with a correctly provisioned, trusted certificate is required to protect against traffic interception or page replacement on an untrusted network. A person controlling the network can compromise HTTP sessions despite the approval dialog.

An approved sender can submit files and attach bounded raster previews to its own newly received files. It cannot request arbitrary paths, download files from the computer, invoke desktop IPC or choose an arbitrary destination. A trusted browser can read only the plain-text messages explicitly addressed to that device; this is not a file-download API. Automatic saving writes to a folder selected on the computer. User acceptance of a file does not make its contents safe to execute.

Local administrator access, compromised browser/OS components, theft of an unlocked computer and malicious files deliberately opened by the user are outside this receiver's guarantees.

## Controls

- The listener binds to a specific private, link-local or loopback IPv4 address.
- Host, Origin and cross-site request checks are enforced before sensitive operations.
- Initial pairing requires an unpredictable QR invitation and explicit desktop approval with a matching code. Trusted browsers subsequently authenticate with an independent 256-bit credential. Only its SHA-256 digest is stored on the computer, and it remains valid until explicitly forgotten. Browser local storage contains the credential; clearing it requires new approval.
- Sessions use independent 256-bit secrets, are bound to the client address and expire.
- Resetting the QR code invalidates current sessions and aborts legacy streaming uploads. Persistent trust is revoked separately in Settings. Revoking a device invalidates its sessions, destroys its in-flight request sockets and removes its unfinished resumable uploads.
- Filenames are sanitized; receive paths use random identifiers with exclusive creation.
- Request, connection, disk, file-size, concurrency and metadata limits bound common exhaustion paths.
- Legacy uploads stream to disk and remove failed partial files. Resumable uploads use bounded 2 MiB blocks, server-owned random paths, exact offsets and owner checks. They reserve disk quotas, retain acknowledged data across restarts and expire incomplete uploads after 24 hours at receiver startup. Completed originals are retained until saved or removed.
- Phone scripts and styles are separate same-origin assets under a restrictive CSP.
- The Electron renderer uses sandboxing, context isolation and no Node integration. IPC is restricted to that window's main frame.
- Unneeded Electron permissions, navigation and new windows are denied.
- The main process does not decode incoming images or generate native shell thumbnails. Raster preview dimensions and encoded size are checked before renderer display.
- GitHub navigation is restricted to a fixed URL.

## Remaining limitations

This is not an independent penetration-test report or a security certification. HTTP remains unsuitable for hostile networks. Browser image decoders, Electron, Node.js and the operating system still require updates. Resource limits reduce denial-of-service risk but cannot prevent every availability attack.

Native taskbar, tray and notification behavior is not covered by the browser test. The complete npm development audit currently contains moderate packaging-tool findings; runtime dependencies have no reported findings in the checked audit. See VALIDATION.md.

Release ZIPs are unsigned. The maintainer should protect the GitHub account, review contributions and publish release checksums. A checksum delivered through the same compromised channel cannot authenticate a malicious replacement by itself.

## 0.3.3 boundaries

Trusted-device credentials deliberately outlive eight-hour sessions. They do not authenticate device marketing names, user-agent strings or OS versions. An approved sender can report arbitrary metadata, so these labels must never be treated as proof of hardware identity. HTTP interception can steal a persistent credential; deleting the device in desktop Settings is the revocation control.

Text is bounded and rendered literally, scoped by authenticated device identity. URLs never open automatically, and desktop clipboard access remains an explicit, main-frame IPC action. Corrupt trusted-device storage fails closed: the window remains available but reception does not start and credentials are not overwritten.

Resumable upload IDs are random, owner-scoped and cannot select paths. The original streaming endpoint retains its existing origin, host, rate, size, storage and approval checks. Resume metadata samples identify a selected file; they do not prove full-file integrity or authorize another device. No native image decoding, new Electron permissions or remote shell/file-opening capability was added.

The phone upload correction uses bounded in-memory blocks without changing the receiver's byte, disk, host/origin or authentication limits. The pause operation is authenticated and owner-scoped. It changes status without deleting partial data or exposing file paths. File-read and HTTP timeouts prevent an indefinitely pending phone operation; optional thumbnails cannot delay a successful receipt.
