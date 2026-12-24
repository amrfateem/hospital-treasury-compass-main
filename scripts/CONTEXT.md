# Scripts — build and release pipeline

## Inputs

- `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`: version and build config.
- `build/web/` (Nitro output) and `build/rust/release/` (Cargo output) from `npm run app:build`.
- `packaging/`, `trust/`, `tools/`, `docs/AlRahmaHospital-User-Guide-AR.pdf`.

## Steps (run from repo root)

1. `node scripts/package.mjs` → `build/stage/AlRahmaHospital/`.
2. `node scripts/make-rahma.mjs [--base <old-app-folder>]` → `release/<version>/AlRahmaHospital_<version>.rahma`.
3. `node scripts/build-installer.mjs` → `release/<version>/AlRahmaHospital_<version>_x64-setup.exe`.
4. `node scripts/sign-release.mjs` → signs the setup EXE with the leaf cert in `Cert:\CurrentUser\My`.
5. `node scripts/finalize-release.mjs` → copies the guide PDF + writes `SHA256SUMS.txt` into `release/<version>/`.

Transient folders `build/stage/` and `build/nsis/` are removed by step 3.

## Outputs

- `release/<version>/AlRahmaHospital_<version>_x64-setup.exe` (installed app, signed)
- `release/<version>/AlRahmaHospital_<version>.rahma` (in-app update, Ed25519-signed)
- `release/<version>/AlRahmaHospital-User-Guide-AR.pdf`
- `release/<version>/SHA256SUMS.txt`

## Check

- `npm run test`, `npx tsc --noEmit`, `npm run lint`.
- `Get-AuthenticodeSignature` on the setup EXE reports `Valid` after signing.
- `.rahma` signature/public key check in `src/lib/local/update.server.test.ts`.
