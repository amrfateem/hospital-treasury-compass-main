/**
 * Builds a signed ".rahma" update file the app accepts from Settings -> التحديث.
 * Source: build/stage/AlRahmaHospital (run `npm run app:package` first).
 * `--base <old-folder>` or UPDATE_BASE: include only changed files + removed list (small delta);
 * without it the package contains every updatable file.
 * Signing key: D:\Keys\alrahma-update-private.pem (or UPDATE_SIGNING_KEY).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { createHash, sign } from "node:crypto";

const root = resolve(".");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const version = process.env.UPDATE_VERSION || pkg.version || "0.1.0";

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const sourceDir = resolve(argValue("--from") || join(root, "build", "stage", "AlRahmaHospital"));
const baseArg = argValue("--base") || process.env.UPDATE_BASE;
const baseDir = baseArg ? resolve(baseArg) : null;
const keyPath = process.env.UPDATE_SIGNING_KEY || join("D:\\Keys", "alrahma-update-private.pem");
const outPath = resolve(
  argValue("--out") || join(root, "release", version, `AlRahmaHospital_${version}.rahma`),
);

if (!existsSync(join(sourceDir, "server", "index.mjs")))
  throw new Error("Source app folder is missing. Run `npm run app:package` first.");
if (!existsSync(keyPath)) throw new Error(`Update signing key not found: ${keyPath}`);
const privateKey = readFileSync(keyPath, "utf8");

const PREFIXES = ["server/", "public/", "tls/", "tools/", "trust/"];
const ROOT_FILES = new Set(["version.txt", "README-AR.txt", "LEGACY-IMPORT-AR.txt"]);

function allowed(rel) {
  return ROOT_FILES.has(rel) || PREFIXES.some((p) => rel.startsWith(p) && rel.length > p.length);
}

function walk(dir, base = dir) {
  const files = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full, base));
    else {
      const rel = relative(base, full).split(sep).join("/");
      if (allowed(rel)) files.push(rel);
    }
  }
  return files.sort();
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const current = walk(sourceDir);
const currentSet = new Set(current);
let include = current;
let removed = [];
if (baseDir) {
  include = current.filter((rel) => {
    const old = join(baseDir, rel);
    return (
      !existsSync(old) || sha256(readFileSync(old)) !== sha256(readFileSync(join(sourceDir, rel)))
    );
  });
  removed = walk(baseDir).filter((rel) => !currentSet.has(rel));
}
if (existsSync(join(sourceDir, "version.txt")) && !include.includes("version.txt"))
  include.push("version.txt");

const entries = [];
const chunks = [];
for (const rel of include) {
  const bytes = readFileSync(join(sourceDir, rel));
  entries.push({ path: rel, size: bytes.length, sha256: sha256(bytes) });
  chunks.push(bytes);
}

const manifest = {
  version,
  createdAt: new Date().toISOString(),
  files: entries,
  removed,
};
const manifestBytes = Buffer.from(JSON.stringify(manifest), "utf8");
const signature = sign(null, manifestBytes, privateKey);
const header = Buffer.alloc(8 + 4);
header.write("RAHMA01\n", 0, "ascii");
header.writeUInt32BE(manifestBytes.length, 8);
const payload = Buffer.concat([header, manifestBytes, signature, ...chunks]);

const baseVersion = baseDir
  ? (() => {
      try {
        return readFileSync(join(baseDir, "version.txt"), "utf8")
          .trim()
          .replace(/^version=/, "");
      } catch {
        return null;
      }
    })()
  : null;

mkdirSync(join(root, "release", version), { recursive: true });
writeFileSync(outPath, payload);
console.log("rahma:", outPath);
console.log("version:", version, baseVersion ? `(delta from ${baseVersion})` : "(full)");
console.log(
  "files:",
  entries.length,
  "removed:",
  removed.length,
  "MB:",
  (payload.length / 1024 / 1024).toFixed(2),
);
