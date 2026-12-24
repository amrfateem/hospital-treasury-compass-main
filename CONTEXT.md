# Al-Rahma Hospital — project context

ICM contract for the project. Start at `AGENTS.md` for rules; this file is the map.

## What this is

Windows desktop treasury/accounting system for Al-Rahma Hospital:
TanStack Start UI + local SQLite server + Tauri shell, shipped as one NSIS installer
with internal signed `.rahma` updates.

## Where things live

| Path                 | Role                       | Notes                                                          |
| -------------------- | -------------------------- | -------------------------------------------------------------- |
| `src/`               | application source         | UI routes/components + server functions + domain logic         |
| `src-tauri/`         | desktop shell              | Rust shell, Tauri config, NSIS hooks (`nsis/hooks.nsh`), icons |
| `packaging/`         | packaged runtime assets    | TLS cert, WinSW service EXE, small tools, Arabic readmes       |
| `scripts/`           | build and release pipeline | see `scripts/CONTEXT.md` for steps, inputs, outputs            |
| `docs/`              | user documentation         | guide source + final PDF, contract in `docs/CONTEXT.md`        |
| `signing/`, `trust/` | code-signing metadata      | thumbprints + public root certificate                          |
| `build/`             | ignored build output       | `web/` (Nitro), `rust/` (Cargo), transient `stage/`/`nsis/`    |
| `release/<version>/` | ignored deliverable output | signed setup EXE, `.rahma` update, PDF guide, `SHA256SUMS.txt` |

## Build / release pipeline

1. `npm run app:build` → Vite SSR build in `build/web/`, Rust release EXE in `build/rust/release/`.
2. `npm run app:package` → stages app files in `build/stage/AlRahmaHospital/`.
3. `npm run app:update` → signed `.rahma` update in `release/<version>/`.
4. `npm run app:installer` → NSIS setup EXE in `release/<version>/` (hooks in `src-tauri/nsis/hooks.nsh`).
5. `npm run app:sign` → Authenticode-signs the setup EXE.
6. `npm run app:finalize` → copies the user guide + writes `SHA256SUMS.txt`.
   `npm run app:release` runs 1–6 in order.

Check: `npm run test`, `npx tsc --noEmit`, `npm run lint`.

## Working rules

Read `AGENTS.md` before touching code. Domain-specific rules live in
`src/lib/hospital/AGENTS.md` and `src/lib/local/AGENTS.md`.
User guide: `docs/AlRahmaHospital-User-Guide-AR.pdf` (source `docs/user-guide-ar.html`).
