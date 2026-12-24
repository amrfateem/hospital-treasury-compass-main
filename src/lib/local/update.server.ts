/**
 * Internal ".rahma" updates: a signed package of changed app files (server, public, tls, tools,
 * trust) that the running server verifies and applies itself, then restarts the Windows service.
 *
 * Format: "RAHMA01\n" + uint32BE manifest length + manifest JSON + 64-byte Ed25519 signature
 *         + file bytes in manifest.files order.
 * The manifest lists every path, size and SHA-256; the signature covers the exact manifest bytes.
 */
import { createHash, verify } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { dataDir } from "./paths.server";

const MAGIC = Buffer.from("RAHMA01\n", "ascii");

/** Public half of the update signing key; the private key stays outside the repository. */
const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA9uuBDeeaN3WU7Ql6LA3dEorPziJNKjm7jYeRFtAqKGQ=
-----END PUBLIC KEY-----`;

const ALLOWED_PREFIXES = ["server/", "public/", "tls/", "tools/", "trust/"];
const ALLOWED_ROOT_FILES = new Set(["version.txt", "README-AR.txt", "LEGACY-IMPORT-AR.txt"]);

export interface UpdateFileEntry {
  path: string;
  size: number;
  sha256: string;
}

export interface UpdateManifest {
  version: string;
  createdAt: string;
  files: UpdateFileEntry[];
  removed?: string[];
}

export interface ParsedUpdate {
  manifest: UpdateManifest;
  files: { entry: UpdateFileEntry; bytes: Buffer }[];
  removed: string[];
}

function safeRel(rel: unknown): string {
  if (typeof rel !== "string" || !rel || rel.includes("\\") || rel.startsWith("/"))
    throw new Error("مسار غير صالح في ملف التحديث.");
  const parts = rel.split("/");
  if (parts.some((p) => !p || p === "." || p === ".."))
    throw new Error("مسار غير صالح في ملف التحديث.");
  const allowed =
    ALLOWED_ROOT_FILES.has(rel) ||
    ALLOWED_PREFIXES.some((p) => rel.startsWith(p) && rel.length > p.length);
  if (!allowed) throw new Error(`ملف غير مسموح به في التحديث: ${rel}`);
  return rel;
}

function parseVersion(v: string): number[] {
  const nums = String(v)
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(Number);
  while (nums.length < 3) nums.push(0);
  return nums.slice(0, 3);
}

export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (let i = 0; i < 3; i++) if (x[i]! !== y[i]!) return x[i]! > y[i]! ? 1 : -1;
  return 0;
}

/** Verifies the signature, paths, sizes and hashes without touching any file. */
export function parseRahmaUpdate(buffer: Buffer, publicKey = PUBLIC_KEY): ParsedUpdate {
  if (buffer.length < 8 + 4 + 64 || !buffer.subarray(0, 8).equals(MAGIC))
    throw new Error("هذا ليس ملف تحديث صحيح للنظام.");
  let offset = 8;
  const manifestLen = buffer.readUInt32BE(offset);
  offset += 4;
  if (manifestLen < 2 || offset + manifestLen + 64 > buffer.length)
    throw new Error("ملف التحديث غير مكتمل.");
  const manifestBytes = buffer.subarray(offset, offset + manifestLen);
  offset += manifestLen;
  const signature = buffer.subarray(offset, offset + 64);
  offset += 64;
  if (!verify(null, manifestBytes, publicKey, signature))
    throw new Error("توقيع ملف التحديث غير صحيح — الملف غير رسمي أو تم تعديله.");

  let manifest: UpdateManifest;
  try {
    manifest = JSON.parse(manifestBytes.toString("utf8")) as UpdateManifest;
  } catch {
    throw new Error("بيانات ملف التحديث غير صالحة.");
  }
  if (
    !manifest ||
    typeof manifest.version !== "string" ||
    !Array.isArray(manifest.files) ||
    !manifest.files.length
  )
    throw new Error("بيانات ملف التحديث ناقصة.");

  const files: { entry: UpdateFileEntry; bytes: Buffer }[] = [];
  let total = 0;
  for (const raw of manifest.files) {
    if (!raw || typeof raw.path !== "string") throw new Error("بيانات ملف التحديث غير صالحة.");
    const path = safeRel(raw.path);
    const size = Number(raw.size);
    const sha256 = String(raw.sha256 || "");
    if (!Number.isInteger(size) || size < 0 || !/^[0-9a-f]{64}$/.test(sha256))
      throw new Error(`بيانات الملف غير صالحة: ${path}`);
    if (offset + size > buffer.length) throw new Error("ملف التحديث غير مكتمل أو تالف.");
    const bytes = buffer.subarray(offset, offset + size);
    offset += size;
    total += size;
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== sha256) throw new Error(`الملف تالف أو تم تعديله: ${path}`);
    files.push({ entry: { path, size, sha256 }, bytes });
  }
  if (offset !== buffer.length) throw new Error("ملف التحديث يحتوي بيانات زائدة.");
  if (!total && !manifest.files.length) throw new Error("ملف التحديث فارغ.");
  const removed = Array.isArray(manifest.removed) ? manifest.removed.map((p) => safeRel(p)) : [];
  return { manifest, files, removed };
}

function currentVersion(appDir: string): string {
  try {
    return readFileSync(join(appDir, "version.txt"), "utf8")
      .trim()
      .replace(/^version=/, "");
  } catch {
    return "0.0.0";
  }
}

function restoreFromBackup(backupDir: string, appDir: string) {
  if (!existsSync(backupDir)) return;
  for (const name of readdirSync(backupDir)) {
    const src = join(backupDir, name);
    if (statSync(src).isDirectory()) {
      restoreFromBackup(src, join(appDir, name));
      continue;
    }
    mkdirSync(dirname(join(appDir, name)), { recursive: true });
    try {
      copyFileSync(src, join(appDir, name));
    } catch {
      /* best effort rollback */
    }
  }
}

export interface ApplyUpdateOptions {
  appDir?: string;
  dataDir?: string;
  publicKey?: string;
}

export interface ApplyUpdateResult {
  version: string;
  files: number;
  removed: number;
  backupDir: string;
}

/** Applies a verified `.rahma` file to the app folder, keeping a rollback copy of changed files. */
export function applyRahmaUpdate(
  file: string,
  options: ApplyUpdateOptions = {},
): ApplyUpdateResult {
  const appDir = resolve(options.appDir || process.cwd());
  const dataRoot = options.dataDir || dataDir();
  const parsed = parseRahmaUpdate(readFileSync(file), options.publicKey || PUBLIC_KEY);
  const existing = currentVersion(appDir);
  if (compareVersions(parsed.manifest.version, existing) < 0)
    throw new Error(`هذا التحديث أقدم من النسخة الحالية (${existing}).`);

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = join(dataRoot, "..", "Backups", `pre-update-${stamp}`, "files");
  const created: string[] = [];
  mkdirSync(backupDir, { recursive: true });

  const writeAtomic = (target: string, bytes: Buffer) => {
    mkdirSync(dirname(target), { recursive: true });
    const tmp = `${target}.rahma-tmp`;
    writeFileSync(tmp, bytes);
    try {
      renameSync(tmp, target);
    } catch (e) {
      try {
        rmSync(tmp, { force: true });
      } catch {
        /* ignore */
      }
      throw e;
    }
  };

  try {
    for (const { entry, bytes } of parsed.files) {
      const target = resolve(appDir, entry.path);
      if (target !== appDir && !target.startsWith(appDir + sep))
        throw new Error("مسار غير صالح في ملف التحديث.");
      if (existsSync(target)) {
        const backup = join(backupDir, entry.path);
        mkdirSync(dirname(backup), { recursive: true });
        copyFileSync(target, backup);
      } else {
        created.push(entry.path);
      }
      writeAtomic(target, bytes);
    }
    for (const rel of parsed.removed) {
      const target = resolve(appDir, rel);
      if (target !== appDir && !target.startsWith(appDir + sep)) continue;
      if (!existsSync(target)) continue;
      const backup = join(backupDir, rel);
      mkdirSync(dirname(backup), { recursive: true });
      copyFileSync(target, backup);
      rmSync(target, { force: true });
    }
  } catch (e) {
    for (const rel of created) {
      try {
        rmSync(join(appDir, rel), { force: true });
      } catch {
        /* ignore */
      }
    }
    restoreFromBackup(backupDir, appDir);
    throw e;
  }

  return {
    version: parsed.manifest.version,
    files: parsed.files.length,
    removed: parsed.removed.length,
    backupDir,
  };
}

/** Path helper kept here so the builder script and server validate the same allowed roots. */
export const UPDATE_ALLOWED_PREFIXES = ALLOWED_PREFIXES;
export const UPDATE_ALLOWED_ROOT_FILES = [...ALLOWED_ROOT_FILES];
export function isAllowedUpdatePath(rel: string): boolean {
  try {
    safeRel(rel);
    return true;
  } catch {
    return false;
  }
}
