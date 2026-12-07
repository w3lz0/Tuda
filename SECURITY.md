# Security policy

## Supported version

Security hardening in this repository targets versions 0.3.x. Versions 0.2.x should not be used as a security baseline. They accept QR credentials without desktop device approval and include a malformed-request crash that is fixed in 0.3.0.

## Reporting

Use GitHub private vulnerability reporting for `w3lz0/Tuda` when it is enabled. If unavailable, ask the maintainer for a private contact channel without posting exploitation instructions, credentials or personal files in a public issue.

Provide the version, Windows version, transport mode, a minimal reproduction and the expected and observed behavior. Use synthetic files. Never include a real QR invitation, session credential or certificate private key.

## Threat model

Tuda is a local file receiver running with the user's Windows permissions. Each installation generates its own secrets. There is no shared control server, shared installation password, automatic remote update channel or remote command-execution API.

The receiver is intended for a trusted private network. HTTP is the default transport and provides no confidentiality or server authentication. HTTPS with a correctly provisioned, trusted certificate is required to protect against traffic interception or page replacement on an untrusted network. A person controlling the network can compromise HTTP sessions despite the approval dialog.

An approved sender can submit files and attach bounded raster previews to its own newly received files. It cannot request arbitrary paths, download files from the computer, invoke desktop IPC or choose an arbitrary destination. Automatic saving writes to a folder selected on the computer. User acceptance of a file does not make its contents safe to execute.

Local administrator access, compromised browser/OS components, theft of an unlocked computer and malicious files deliberately opened by the user are outside this receiver's guarantees.

## Controls

- The listener binds to a specific private, link-local or loopback IPv4 address.
- Host, Origin and cross-site request checks are enforced before sensitive operations.
- Pairing requires an unpredictable QR invitation and explicit desktop approval with a matching code.
- Sessions use independent 256-bit secrets, are bound to the client address and expire.
- Resetting the QR code revokes sessions and aborts active uploads.
- Filenames are sanitized; receive paths use random identifiers with exclusive creation.
- Request, connection, disk, file-size, concurrency and metadata limits bound common exhaustion paths.
- Incoming files are streamed, and partial uploads are removed.
- Phone scripts and styles are separate same-origin assets under a restrictive CSP.
- The Electron renderer uses sandboxing, context isolation and no Node integration. IPC is restricted to that window's main frame.
- Unneeded Electron permissions, navigation and new windows are denied.
- The main process does not decode incoming images or generate native shell thumbnails. Raster preview dimensions and encoded size are checked before renderer display.
- GitHub navigation is restricted to a fixed URL.

## Remaining limitations

This is not an independent penetration-test report or a security certification. HTTP remains unsuitable for hostile networks. Browser image decoders, Electron, Node.js and the operating system still require updates. Resource limits reduce denial-of-service risk but cannot prevent every availability attack.

Native taskbar, tray and notification behavior is not covered by the browser test. The complete npm development audit currently contains moderate packaging-tool findings; runtime dependencies have no reported findings in the checked audit. See VALIDATION.md.

Release ZIPs are unsigned. The maintainer should protect the GitHub account, review contributions and publish release checksums. A checksum delivered through the same compromised channel cannot authenticate a malicious replacement by itself.
