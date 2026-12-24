/**
 * Builds the standalone NSIS installer from build/stage/AlRahmaHospital.
 * Run after `npm run app:build` and `npm run app:package`.
 * Output: release/<version>/AlRahmaHospital_<version>_x64-setup.exe
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve(".");
const app = join(root, "build", "stage", "AlRahmaHospital");
if (
  !existsSync(join(app, "AlRahmaHospital.exe")) ||
  !existsSync(join(app, "server", "index.mjs")) ||
  !existsSync(join(app, "node.exe"))
) {
  throw new Error(
    "build/stage/AlRahmaHospital is missing. Run `npm run app:build` and `npm run app:package` first.",
  );
}

// Stage everything the installed app needs next to the exe. Data/backups/update folders are
// created at runtime so an installer upgrade can never overwrite them.
const stage = join(root, "build", "nsis");
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const skip = new Set(["data", "Backups", "Updates", "AlRahmaHospital.exe"]);
for (const entry of readdirSync(app, { withFileTypes: true })) {
  if (skip.has(entry.name)) continue;
  cpSync(join(app, entry.name), join(stage, entry.name), { recursive: true });
}

const resources = {};
for (const name of readdirSync(stage)) resources[`../build/nsis/${name}`] = name;
const configPath = join(tmpdir(), `alrahma-nsis-config-${process.pid}.json`);
writeFileSync(configPath, JSON.stringify({ bundle: { resources } }, null, 2));

try {
  execFileSync("npx", ["tauri", "build", "--bundles", "nsis", "--config", configPath], {
    cwd: root,
    stdio: "inherit",
    shell: true,
  });
} finally {
  rmSync(configPath, { force: true });
}

const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const setup = join(
  root,
  "build",
  "rust",
  "release",
  "bundle",
  "nsis",
  `AlRahmaHospital_${version}_x64-setup.exe`,
);
if (!existsSync(setup)) throw new Error(`NSIS installer not found: ${setup}`);
const dest = join(root, "release", version, `AlRahmaHospital_${version}_x64-setup.exe`);
mkdirSync(join(root, "release", version), { recursive: true });
copyFileSync(setup, dest);
rmSync(stage, { recursive: true, force: true });
rmSync(join(root, "build", "stage"), { recursive: true, force: true });
// Tauri copies resource files next to the release exe while bundling; keep the Rust folder clean.
const rustRelease = join(root, "build", "rust", "release");
for (const name of [
  "server",
  "public",
  "tls",
  "tools",
  "trust",
  "node.exe",
  "AlRahmaService.exe",
  "README-AR.txt",
  "LEGACY-IMPORT-AR.txt",
  "version.txt",
]) {
  rmSync(join(rustRelease, name), { recursive: true, force: true });
}
console.log("installer:", dest);
