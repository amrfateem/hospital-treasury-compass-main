// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyRahmaUpdate, compareVersions, parseRahmaUpdate } from "./update.server";

const keys = generateKeyPairSync("ed25519");
const priv = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const pub = keys.publicKey.export({ type: "spki", format: "pem" }).toString();

function buildRahma(
  manifest: { version: string; files: { path: string; bytes: Buffer }[]; removed?: string[] },
  privateKey = priv,
) {
  const entries = manifest.files.map((f) => ({
    path: f.path,
    size: f.bytes.length,
    sha256: createHash("sha256").update(f.bytes).digest("hex"),
  }));
  const manifestBytes = Buffer.from(
    JSON.stringify({
      version: manifest.version,
      createdAt: new Date().toISOString(),
      files: entries,
      removed: manifest.removed ?? [],
    }),
    "utf8",
  );
  const sig = sign(null, manifestBytes, privateKey);
  const head = Buffer.alloc(12);
  head.write("RAHMA01\n", 0, "ascii");
  head.writeUInt32BE(manifestBytes.length, 8);
  return Buffer.concat([head, manifestBytes, sig, ...manifest.files.map((f) => f.bytes)]);
}

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "alrahma-update-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe(".rahma updates", () => {
  it("applies only verified files, removes old files and keeps a rollback copy", () => {
    const app = join(root, "app");
    const data = join(root, "data");
    mkdirSync(join(app, "server"), { recursive: true });
    writeFileSync(join(app, "version.txt"), "version=1.0.0\n");
    writeFileSync(join(app, "server", "old.mjs"), "old");
    const file = join(root, "update.rahma");
    writeFileSync(
      file,
      buildRahma({
        version: "1.1.0",
        files: [
          { path: "version.txt", bytes: Buffer.from("version=1.1.0\n") },
          { path: "server/new.mjs", bytes: Buffer.from("new") },
        ],
        removed: ["server/old.mjs"],
      }),
    );
    const result = applyRahmaUpdate(file, { appDir: app, dataDir: data, publicKey: pub });
    expect(result.version).toBe("1.1.0");
    expect(readFileSync(join(app, "version.txt"), "utf8")).toContain("1.1.0");
    expect(readFileSync(join(app, "server", "new.mjs"), "utf8")).toBe("new");
    expect(existsSync(join(app, "server", "old.mjs"))).toBe(false);
    expect(readFileSync(join(result.backupDir, "server", "old.mjs"), "utf8")).toBe("old");
  });

  it("refuses a tampered package, a forged signature, a bad path and an older version", () => {
    const app = join(root, "app");
    const data = join(root, "data");
    mkdirSync(join(app, "server"), { recursive: true });
    writeFileSync(join(app, "version.txt"), "version=1.1.0\n");
    writeFileSync(join(app, "server", "keep.mjs"), "keep");
    const good = buildRahma({
      version: "1.2.0",
      files: [
        { path: "version.txt", bytes: Buffer.from("version=1.2.0\n") },
        { path: "server/keep.mjs", bytes: Buffer.from("changed") },
      ],
    });
    const tampered = Buffer.from(good);
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 1;
    expect(() => parseRahmaUpdate(tampered, pub)).toThrow(/تالف|تعديل/);

    const other = generateKeyPairSync("ed25519")
      .privateKey.export({ type: "pkcs8", format: "pem" })
      .toString();
    const forged = buildRahma(
      { version: "1.2.0", files: [{ path: "version.txt", bytes: Buffer.from("version=1.2.0\n") }] },
      other,
    );
    expect(() => parseRahmaUpdate(forged, pub)).toThrow(/توقيع/);

    const badPath = join(root, "bad.rahma");
    writeFileSync(
      badPath,
      buildRahma({
        version: "1.2.0",
        files: [{ path: "server/../evil.txt", bytes: Buffer.from("x") }],
      }),
    );
    expect(() => parseRahmaUpdate(readFileSync(badPath), pub)).toThrow(/مسار/);

    const older = join(root, "older.rahma");
    writeFileSync(
      older,
      buildRahma({
        version: "0.9.0",
        files: [{ path: "version.txt", bytes: Buffer.from("version=0.9.0\n") }],
      }),
    );
    expect(() => applyRahmaUpdate(older, { appDir: app, dataDir: data, publicKey: pub })).toThrow(
      /أقدم/,
    );
    expect(readFileSync(join(app, "server", "keep.mjs"), "utf8")).toBe("keep");
  });

  it("compares versions numerically", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.3.0", "0.3.1")).toBe(-1);
  });
});
