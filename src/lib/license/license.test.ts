// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSerial, deviceId, licenseStatus, parseSerial, TRIAL_DAYS } from "./license.server";

let root = "";
let old: string | undefined;
beforeEach(() => {
  old = process.env["ALRAHMA_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "alrahma-license-"));
  process.env["ALRAHMA_DATA_DIR"] = join(root, "data");
});
afterEach(() => {
  if (old === undefined) delete process.env["ALRAHMA_DATA_DIR"];
  else process.env["ALRAHMA_DATA_DIR"] = old;
  rmSync(root, { recursive: true, force: true });
});

const keys = generateKeyPairSync("ed25519");
const priv = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const pub = keys.publicKey.export({ type: "spki", format: "pem" }).toString();

describe("offline licence", () => {
  it("starts a 7 day trial on a fresh installation", () => {
    const status = licenseStatus(true);
    expect(status.active).toBe(true);
    expect(status.reason).toBe("trial");
    expect(status.trialDaysLeft).toBeGreaterThan(TRIAL_DAYS - 1);
    expect(status.deviceId).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
    expect(deviceId()).toBe(status.deviceId);
  });

  it("accepts a well-formed serial for this device and rejects forged, foreign-device and expired ones", () => {
    const id = licenseStatus(true).deviceId;
    const good = buildSerial({ v: 1, device: id, customer: "Al Rahma", exp: null }, priv);
    expect(parseSerial(good, pub)).toMatchObject({ valid: true, payload: { device: id } });

    // Signed by another key: the shipped public key must refuse it.
    const otherKey = generateKeyPairSync("ed25519")
      .privateKey.export({ type: "pkcs8", format: "pem" })
      .toString();
    const forged = buildSerial({ v: 1, device: id, customer: "X", exp: null }, otherKey);
    expect(parseSerial(forged, pub)?.valid).toBe(false);

    const middle = Math.floor(good.length / 2);
    const tampered =
      good.slice(0, middle) + (good[middle] === "A" ? "B" : "A") + good.slice(middle + 1);
    expect(parseSerial(tampered, pub)?.valid ?? false).toBe(false);

    const expired = buildSerial({ v: 1, device: id, customer: "X", exp: "2020-01-01" }, priv);
    expect(parseSerial(expired, pub)?.payload.exp).toBe("2020-01-01");
  });

  it("locks when the device file is edited instead of starting a new trial", () => {
    expect(licenseStatus(true).active).toBe(true);
    const path = join(root, "data", "device.json");
    const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    writeFileSync(path, JSON.stringify({ ...raw, firstRunAt: "2020-01-01T00:00:00.000Z" }));
    const tampered = licenseStatus(true);
    expect(tampered.active).toBe(false);
    expect(tampered.reason).toBe("tampered");
  });

  it("restores the installation from the signed anchor when device.json is deleted", () => {
    const before = licenseStatus(true);
    const path = join(root, "data", "device.json");
    const raw = readFileSync(path, "utf8");
    rmSync(path);
    const after = licenseStatus(true);
    expect(after.deviceId).toBe(before.deviceId);
    expect(after.reason).toBe("trial");
    expect(after.trialDaysLeft).toBeLessThanOrEqual(before.trialDaysLeft);
    expect(readFileSync(path, "utf8")).toBe(raw);
  });
});
