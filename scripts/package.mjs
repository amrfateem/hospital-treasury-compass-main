/**
 * Stages the files the NSIS installer needs under build/stage/AlRahmaHospital.
 * Run after `vite build` and `cargo build --release`; `npm run app:installer` consumes this folder.
 * Set BUNDLE_WEBVIEW2=1 to bundle the installed WebView2 runtime (default uses Windows' runtime).
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
  copyFileSync,
  readFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve(".");
const out = join(root, "build", "stage");
const serverDir = join(out, "AlRahmaHospital");

function copy(src, dst) {
  if (!existsSync(src)) throw new Error(`missing ${src}`);
  cpSync(src, dst, { recursive: true });
}

function webviewDir() {
  if (process.env.BUNDLE_WEBVIEW2 !== "1") return null;
  if (process.env.WEBVIEW2_DIR) return process.env.WEBVIEW2_DIR;
  const base = "C:\\Program Files (x86)\\Microsoft\\EdgeWebView\\Application";
  if (!existsSync(base)) return null;
  const versions = readdirSync(base)
    .filter((n) => /^\d+\./.test(n))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return versions.length ? join(base, versions[0]) : null;
}

function nodeExe() {
  if (process.env.NODE_EXE) return process.env.NODE_EXE;
  const fromPath = execFileSync("where", ["node"], { encoding: "utf8" }).split(/\r?\n/)[0];
  return fromPath || "C:\\Program Files\\nodejs\\node.exe";
}

function loaderDll() {
  const local = join(root, "build", "rust", "release", "WebView2Loader.dll");
  if (existsSync(local)) return local;
  const registry = join(process.env.USERPROFILE, ".cargo", "registry", "src");
  if (existsSync(registry)) {
    for (const host of readdirSync(registry)) {
      const hostDir = join(registry, host);
      for (const crate of readdirSync(hostDir)) {
        if (!crate.startsWith("webview2-com-sys-")) continue;
        const dll = join(hostDir, crate, "x64", "WebView2Loader.dll");
        if (existsSync(dll)) return dll;
      }
    }
  }
  throw new Error("WebView2Loader.dll not found; build Tauri first.");
}

const webview = webviewDir();
const node = nodeExe();

// The database uses node:sqlite, which Node only ships without a flag from 22.13. An older
// bundled node.exe starts but every page fails, so refuse to package one.
const nodeVersion = execFileSync(node, ["-p", "process.versions.node"], {
  encoding: "utf8",
}).trim();
const [major, minor] = nodeVersion.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  throw new Error(`node.exe ${nodeVersion} is too old: node:sqlite needs Node 22.13 or newer.`);
}
const winsw = join(root, "tools", "winsw", "AlRahmaService.exe");

rmSync(out, { recursive: true, force: true });
mkdirSync(serverDir, { recursive: true });

const builtExe = [
  join(root, "build", "rust", "release", "AlRahmaHospital.exe"),
  join(root, "build", "rust", "release", "alrahma-hospital.exe"),
].find(existsSync);
if (!builtExe) throw new Error("Built exe not found. Run `cargo build --release` first.");

copyFileSync(builtExe, join(serverDir, "AlRahmaHospital.exe"));
copyFileSync(loaderDll(), join(serverDir, "WebView2Loader.dll"));
if (webview) copy(webview, join(serverDir, "webview2"));

copy(join(root, "build", "web", "server"), join(serverDir, "server"));
copy(join(root, "build", "web", "public"), join(serverDir, "public"));
if (existsSync(join(root, "packaging", "tls")))
  copy(join(root, "packaging", "tls"), join(serverDir, "tls"));
if (existsSync(join(root, "packaging", "tls-entry.mjs")))
  copyFileSync(
    join(root, "packaging", "tls-entry.mjs"),
    join(serverDir, "server", "tls-entry.mjs"),
  );
if (existsSync(join(root, "packaging", "pick-port.mjs")))
  copyFileSync(
    join(root, "packaging", "pick-port.mjs"),
    join(serverDir, "server", "pick-port.mjs"),
  );
copyFileSync(node, join(serverDir, "node.exe"));

for (const name of ["README-AR.txt", "LEGACY-IMPORT-AR.txt"]) {
  const p = join(root, "packaging", name);
  if (existsSync(p)) copyFileSync(p, join(serverDir, name));
}
if (existsSync(join(root, "trust"))) copy(join(root, "trust"), join(serverDir, "trust"));
if (!existsSync(winsw)) throw new Error("tools/winsw/AlRahmaService.exe is missing.");
copyFileSync(winsw, join(serverDir, "AlRahmaService.exe"));
mkdirSync(join(serverDir, "tools"), { recursive: true });
for (const name of [
  "reset-password.mjs",
  "reset-password.cmd",
  "restore-backup.mjs",
  "restore-backup.cmd",
]) {
  const p = join(root, "packaging", name);
  if (existsSync(p)) copyFileSync(p, join(serverDir, "tools", name));
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
writeFileSync(join(serverDir, "version.txt"), `version=${pkg.version || "0.1.0"}\n`);

console.log("staged:", serverDir);
console.log("webview2:", webview ?? "system");
console.log("node:", node);
