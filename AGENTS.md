<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Hospital data is one logical document stored in chunks (`hospital_chunks`: one per small collection, one per month for dated ones, hashed buckets for big undated ones; `chunks.ts`) with a CAS version in `hospital_state_meta`; saves write only changed chunks + `audit_log` rows (`save_hospital_chunks`), the server caches the doc by version (`state.server.ts`) and devices pull only changed chunks (`getHospitalChanges`). Keeps saves/sync small as years accumulate. Covered by `patients-staff.test.ts`.
- Every change is a named pure op in `src/lib/hospital/ops.ts`, run optimistically in the browser (`store.ts`) and re-run server-side with role checks (`sync.functions.ts`); add mutations as ops, never direct writes. `viewFor` redacts per section (reception: billing + own shifts on the one main treasury).
- Patient files, visits, lab orders and stored files live in SQL tables (`medical.functions.ts`, `files.functions.ts`, private bucket via signed URLs) because they grow without bound and need search indexes.
- Patient money: a receipt's unpaid remainder is credit on the patient's own account `pt-<patientId>`, collected via `collectPatientRemaining`; balances are computed server-side (`patient-money.ts`). Patient-file deletion is only request → finance-manager approval (`decidePatientDelete`, `afterOp` deletes the SQL row + files); receipts are kept.
- Staff accounts: username + password (internal email, `staff.ts`), roles in `user_roles`, managed only by admin server fns (`users.functions.ts`); first owner via `/auth` setup. Exactly one admin/owner account exists: a partial unique index on `user_roles(role='admin')`, `createStaff`/`updateStaff`/`deleteStaff` refuse a second admin or removing the only one, and `setupStatus` counts stopped admins so the setup form can never reopen.
- Access per section in `permissions.ts` (levels none/view/add/edit); `runOp` checks `requiredLevel`; `NAV` in `AppShell.tsx` maps pages to sections. Every op appends to `auditLog` with a deterministic id.
- Money math is pure (`finance.ts`, `payroll-tax.ts`, `bank.ts`, `invoice-export.ts`, `thermal-receipt.ts`) and test-covered; the general ledger is never stored — `ledger.ts` derives double-entry journals so every number drills to its source.
- Expenses are derived (`kind: "out"` transactions with a `category`); money between boxes moves only as `transfers`.
- Departments, price lists and editable lists live in the DB, never code constants (`findDepartment`, `<DeptSelect>`); catalog defaults merge once via settings versions. A fresh system starts empty.
- App pages live under `src/routes/_authenticated/`; UI is RTL-only.
- Long lists are paged (`Pager`, `usePaged`, `usePagedDays` in `kit.tsx`; pure helpers in `paging.ts`): a page renders about 50 rows, never a whole collection. A year of receipts is ~20k rows, and rendering them froze the browser (a month of 1,943 receipts took seconds per click). Day-bucketed lists page by whole days so each day keeps its own count and total. Devices cache the document in IndexedDB only below `CACHE_MAX_ROWS` money rows (`store.ts`), because writing 100MB per save costs more than the sync it saves.
- First load is split (`/api/hospital-state`): the small document (1.2 MB) renders the shell in ~0.3 s, then `patientInvoices` + `transactions` arrive in a second request (`part: "money"`). Until they land `moneyReady` is false: `dispatch` refuses to save (a local run without them would compute wrong balances), the AppShell shows a loading cover on pages that read money, and pages that only read SQL or the small document (patients, staff, settings, devices, appointments, services, permissions) open immediately.
- The money read model (`patient_invoices`, `money_transactions`, `money-read.server.ts`) is projected inside the same transaction as each chunk save, so it can never disagree with the document; `state.server` rebuilds it once when `meta.money_projection` is missing. Screens can then page and total from SQL instead of scanning the document (`pageInvoices`/`pageTransactions`: a month of receipts is ~1 ms, a full-range search ~300 ms). Reconciliation is covered by `money-read.test.ts` and checked against the document totals.
- `OfficialDocument` (the off-screen PDF) mounts only while an export runs (`usePdfExport` → `setPrintDocumentOpen`); an always-mounted print document once built 121k hidden rows and blocked the app for 88s.
- PDFs (contracts, reports) render an off-screen document with html2canvas-pro + jsPDF so Arabic shapes correctly; mark rows `data-pdf-break`.
- AI document reading runs only server-side and produces drafts a person must review.
- Fiscal years are calendar years; closing one (`closeFiscalYear`, rules in `fiscal.ts`) freezes a summary and `runOp` refuses any op that adds/edits/removes a money record dated in a closed year (`lockedChange`), so archived statements never change while balances carry forward by derivation. Covered by `fiscal.test.ts`.
- Each device keeps its last view in IndexedDB (`device-cache.ts`, cleared on sign-out) and starts from it, syncing only changes, so archived years download once per device.
- Every dispatched op is written to a durable device outbox (`device-cache.ts` outbox store) before sending and removed only on a server answer; network failures retry in order, and `applyHospitalOp` skips an op whose audit id (`log-<now>-<userId>-<op>`) is already recorded — so offline entries are never lost or doubled. The outbox survives sign-out. Covered by `outbox.test.ts`.
- DB triggers keep a start-of-day copy of each changed chunk in `hospital_restore_points` (one year); only the director restores via `restore.functions.ts` → `restore_hospital_to_day`, which bumps the version so caches and devices refresh.
- Look and feel come only from tokens/utilities in `src/styles.css` (palette, gradients, `hero-banner`, `stat-icon`, `sync-badge`); printed documents use the `--doc-*` variables.
- Downloads are handled by the Tauri shell (`on_download` in `src-tauri/src/main.rs`), which writes to `Documents\AlRahmaHospital\Exports` with a unique Arabic-safe name; never rely on the browser download UI. POS receipts render at exact 576/384 dots and go through `print_receipt_raw` (ESC/POS) to the printer chosen per device; the raster is trimmed of blank rows and cut with `GS V 65 0` (feed to cutter only). The browser print path defaults to roll mode (no @page size, so Windows never centres the slip on a longer page); exact `80mm x height` is a per-device option.
- Doctors' dues derive per receipt (`doctorStatement`/`doctorAccount` in `finance.ts`); intervention-share rules live in `src/lib/hospital/AGENTS.md`.
- The financial details hub (`/revenues-expenses`, `cash-details.ts`) lists receipts, outflows and petty requests document by document; it is for viewing and approving only (invoice changes, payment orders, petty requests) and never edits or posts money.

## Standalone local build (current product)
- This fork runs without Supabase: `src/lib/local/db.server.ts` is one SQLite file (`node:sqlite`) under `ALRAHMA_DATA_DIR`, normally `<app>/data`. Chunks, CAS versions, audit rows and restore points are implemented there in TypeScript; do not add Supabase imports back.
- Auth is local (`auth.server.ts`): scrypt passwords, `profiles`/`user_roles`/`sessions`, HttpOnly `alrahma_session` cookie. Server functions use `requireAuth` (`auth-middleware.ts`) and `context.me`; never trust a client-provided user id.
- Private files live under `<data>/files`; metadata in `stored_files`. Uploads go through `/api/upload?token=...`, downloads through `/api/file/:id`; both check the session and section.
- The packaged app is Tauri (`src-tauri`) + bundled Node sidecar. It serves `http://alrahma.local` on port 80 via mDNS (`runtime.server.ts`), advertises the name, and keeps WebView2 data in `<app>/data/browser`. `client.json` switches the same exe to client mode.
- Backups and crash recovery: see `src/lib/local/AGENTS.md`.
- Licence (`src/lib/license`): offline Ed25519 serials. The app ships only the public key; the private key and the keygen page stay outside the repository. A serial names this installation's device id (installation file in `<data>/device.json` + the volume serial), so it travels with the USB but not with a copy of it. Trial is 7 days; `device.json` is HMAC-signed so editing it locks instead of resetting. Without an active licence the UI shows the activation screen and `applyHospitalOp` / legacy import refuse to save; backups keep running. The screen shows the device id the operator sends to you.
- Windows service mode uses WinSW + `packaging/install-service.ps1`; the nightly update task applies signed `Updates\apply-update.ps1` packages. Signing uses an internal root CA + rotating leaf (`trust/AlRahmaRoot.cer`, `scripts/sign-release.ps1`); updates are signed and hash-verified.
- Build/package: `npm run app:build`, `npm run app:package`, `scripts/sign-release.ps1`, `node scripts/make-update.mjs`. Do not ship `data/`, `Backups/` or test databases. A Linux cross-build also works: `vite build` with `LOVABLE_SANDBOX`/`DEV_SERVER__PROJECT_PATH` unset (otherwise the sandbox forces the Cloudflare preset), then `cargo build --target x86_64-pc-windows-gnu` with mingw-w64 + its pthreads lib and `+crt-static` so the exe needs only system DLLs and `WebView2Loader.dll`.
- Two cash treasuries (`MAIN_BOX_ID` and `ICU_BOX_ID`): a receipt defaults to its department's box (`boxForDepartment`: `icu` → ICU, others → main) but the receipt form may pick any active cash treasury (`savePatientInvoice` accepts only cash boxes; banks only for non-desk staff); ICU staff shifts auto-select ICU (`boxForRole`). Bank accounts remain separate.
- Service prices are fixed from Department Services unless `variablePrice` is set on the service; the receipt UI disables the price otherwise and `normalizeInvoiceItems` re-applies the catalog price server-side. Manual lines are hidden for users without `settings` edit.
- Owner funding (`fundCashbox`) is an ICU/main cash-in with `source: "owner-funding"`, no shift/collector, credited to equity `3300` (جاري صاحب المستشفى), never revenue. Director only.
- Expenses and petty cash choose their treasury and are blocked above its balance (`enoughCash`); transfers are balance-checked too. Daily closing is per box (`DailyClosing.boxId`): `closedThrough/unclosedDays/closeDayBlocker` take a box id, and `lockedDayChange` freezes only the box whose day is closed.
