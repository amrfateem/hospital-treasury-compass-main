# Al-Rahma Specialized Hospital — treasury system

Standalone Windows desktop build of the hospital accounting, treasury, payroll, patient and stock
system. The server PC serves the hospital LAN as `https://alrahma.local` (no port).

## What is inside

- **Installer**: `release/<version>/AlRahmaHospital_<version>_x64-setup.exe` — one standalone NSIS installer
  containing the Tauri shell, bundled Node runtime, server, public assets, WinSW service and TLS
  certificate. Installs to `Program Files\AlRahmaHospital`, trusts the internal signing root,
  opens the LAN firewall ports and installs/starts the Windows service automatically.
- **Slim build**: uses the Windows Edge WebView2 that ships with Windows 10/11. If a PC lacks
  WebView2, install the official Microsoft Edge WebView2 Runtime once.
- **Clients**: open `https://alrahma.local` from any PC on the LAN. Client PCs need the internal
  root trusted in their browser/store to silence certificate warnings.
- **Legacy import**: Settings → Backup → «رفع نسخة السيستم القديم» imports the old
  system's `.sql` backup after a safety backup, keeps every source row for review, and
  refuses unconfirmed financial guesses. Large dumps run on the server and block other
  users while importing.
- **Exports**: PDF/Excel/JSON downloads are saved to
  `C:\Users\<user>\Documents\AlRahmaHospital\Exports` (tray item «مجلد التصدير»).
- **POS printing**: the receipt printer is chosen per device; silent ESC/POS printing sends
  the slip at exact 80/58 mm widths without the Windows print dialog. Old clients fall back
  to a correctly-sized browser print page.

Data lives in `%PROGRAMDATA%\AlRahmaHospital\data`; backups are written daily to
`%PROGRAMDATA%\AlRahmaHospital\Backups` and to
`C:\Users\Public\Documents\AlRahmaHospitalBackups\<PC-NAME>`.

## Build

Requirements for the build PC only: Node.js 22.13+, a Rust toolchain (MSVC or GNU), and the Edge
WebView2 runtime. End-user PCs need none of these.

```powershell
npm install
npm run test
npm run app:release         # build + stage + NSIS installer + sign release/<version>/AlRahmaHospital_<version>_x64-setup.exe
```

Individual steps:

```powershell
npm run app:build           # Vite server build + Tauri release build
npm run app:package         # stage files under build/stage (not shipped)
npm run app:update          # build signed .rahma update into release/<version>/
npm run app:installer       # build the NSIS installer into release/<version>/
npm run app:sign            # sign the installer with the internal code-signing leaf
npm run app:finalize        # copy the user guide + write SHA256SUMS.txt
```

`app:package` uses the system WebView2 runtime by default. Set `BUNDLE_WEBVIEW2=1` to bundle the
installed WebView2 runtime (about 880 MB) into the installer.

The NSIS installer needs administrator rights (UAC) because it writes to Program Files, installs
the Windows service, adds firewall rules and trusts the internal root. Uninstalling stops and
removes the service and firewall rules; `%PROGRAMDATA%\AlRahmaHospital` data/backups are kept.

## First run

1. Run `AlRahmaHospital_<version>_x64-setup.exe` on the server PC and accept the UAC prompt.
2. The installer starts the Al-Rahma Hospital Server service and opens the app shortcut.
3. Create the first director account.
4. Open `https://alrahma.local` from a client PC. After signing in, the top bar shows this
   address with a copy button, plus the server's LAN IP to use when multicast is blocked.

## Signing

The build uses an internal root CA and a rotating code-signing leaf in the current user's
certificate store. Only the public root is shipped (`trust/AlRahmaRoot.cer`) and trusted by the
NSIS installer on the server.

- Root CA: 20 years, installed once.
- Leaf: 2 years, reissued from the root without re-trusting the PCs.
- Timestamped SHA-256 Authenticode signatures.
- No public certificate authority is involved; Windows SmartScreen reputation is not
  granted outside the PCs that trust the internal root.

## Treasuries, service prices and owner funding

- Two cash treasuries: **Main** and **ICU**. ICU receipts go to the ICU treasury; every other
  department goes to Main. ICU staff shifts select the ICU treasury automatically.
- A service price is fixed from **Department Services** unless the service is flagged
  **Variable Price**; only then can the price be typed on a receipt.
- The owner can fund the ICU (or main) treasury from **Treasury → تمويل من صاحب المستشفى**.
  It is owner current-account money, not revenue, and is not attributed to any collector.
- Expenses and petty cash choose their treasury and cannot exceed its balance.
- Daily closing is independent per treasury; a closed ICU day does not lock Main.

## Updates

Two ways to update an installation:

- **In-app ".rahma" update:** from Settings → تحديث النظام paste the `.rahma` build. The server verifies the Ed25519 signature and every file hash, replaces only changed files, keeps a rollback copy under Backups\pre-update-*, then restarts the service automatically. Build one with `npm run app:update` (or `node scripts/make-rahma.mjs --base <old-app-folder>` for a small delta).
- **NSIS installer:** run the newer `AlRahmaHospital_<version>_x64-setup.exe` over the old install; data/Backups stay untouched.

If port 443 is already used by another program, the server automatically takes the first free port in 8443-8462, writes the chosen port for the desktop app, and the installer opens that range in the firewall. Clients use the address shown in the app top bar (with the port when not 443).

**Port conflicts:** port 80 is optional (HTTP redirect); if another app owns 443 the server falls back instead of failing.

## Password recovery

On the server PC, without stopping the service:

```powershell
cd "C:\Program Files\AlRahmaHospital"
.\node.exe tools\reset-password.mjs --list
.\node.exe tools\reset-password.mjs --user director --password "new-password"
```

The tool updates the same scrypt hash and clears that user's sessions. The shortcut
`tools\reset-password.cmd` prompts for both values.

## Notes

- Ports 80 and 443 are preferred; if 443 is busy the server falls back to 8443-8462.
- The client URL is `https://alrahma.local`; if multicast is blocked, use the server hostname
  or IP (with the port shown in the app top bar when not 443).
- AI invoice reading needs an internet connection and a Lovable/OpenAI key; it is disabled
  in this offline build.
- Database at rest is not encrypted; use BitLocker/VeraCrypt on the drive if required.
