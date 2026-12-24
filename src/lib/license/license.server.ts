/**
 * Offline licence: the app carries only the Ed25519 public key, so a serial can be verified but
 * never produced here. A serial is bound to this installation's device id, which lives on the USB.
 * All state sits next to the database, so it travels with the stick.
 */
import { createHash, createHmac, randomUUID, sign, verify } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "@/lib/local/paths.server";

export const TRIAL_DAYS = 7;

/** Public half of the licence keypair. The private key never enters this repository. */
const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAqjcxRPtYn3f2dGnObhU3pvFM4lJcY6QDkh/HV0rvjII=
-----END PUBLIC KEY-----`;

/** Detects hand edits of the trial file; it is not a secret, the signature only has to match. */
const TRIAL_SECRET = "alrahma-trial-v1-8f3c1d";

interface DeviceFile {
  id: string;
  firstRunAt: string;
  lastSeen: string;
  sig: string;
}

export interface LicenseStatus {
  deviceId: string;
  active: boolean;
  reason: "licensed" | "trial" | "trial-expired" | "tampered" | "clock" | "none";
  trialDaysLeft: number;
  expires: string | null;
  customer: string | null;
}

const devicePath = () => join(dataDir(), "device.json");
const licensePath = () => join(dataDir(), "license.txt");

function trialSig(id: string, firstRunAt: string): string {
  return createHmac("sha256", TRIAL_SECRET).update(`${id}|${firstRunAt}`).digest("base64url");
}

/** The volume serial number of the drive holding the data folder; empty when it cannot be read. */
let volumeSerialCache: string | undefined;
function volumeSerial(): string {
  if (volumeSerialCache !== undefined) return volumeSerialCache;
  volumeSerialCache = "";
  try {
    if (process.platform === "win32") {
      const drive = dataDir().slice(0, 2);
      const out = execFileSync("cmd", ["/d", "/c", "vol", drive], {
        encoding: "utf8",
        timeout: 3000,
        windowsHide: true,
      });
      volumeSerialCache = (/([0-9A-F]{4}-[0-9A-F]{4})/i.exec(out)?.[1] ?? "").toUpperCase();
    }
  } catch {
    volumeSerialCache = "";
  }
  return volumeSerialCache;
}

function parseDeviceFile(raw: string): DeviceFile | null {
  try {
    const d = JSON.parse(raw) as DeviceFile;
    if (!d.id || !d.firstRunAt || !d.lastSeen) return null;
    return d;
  } catch {
    return null;
  }
}

function readDevice(): DeviceFile | null {
  try {
    return parseDeviceFile(readFileSync(devicePath(), "utf8"));
  } catch {
    return null;
  }
}

function signDevice(d: DeviceFile): boolean {
  return d.sig === trialSig(d.id, d.firstRunAt);
}

/**
 * A second copy of the device file next to the data folder: deleting only device.json must not
 * hand out a fresh trial (a signed copy restores it). Both files gone still looks like a first run
 * on an offline install — a server-verified licence is the only way past that.
 */
const anchorPath = () => join(dataDir(), "..", ".alrahma-device-anchor.json");

function writeAnchor(d: DeviceFile) {
  try {
    mkdirSync(join(dataDir(), ".."), { recursive: true });
    writeFileSync(anchorPath(), JSON.stringify(d));
  } catch {
    /* the data folder is the primary record */
  }
}

function writeDevice(d: DeviceFile) {
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(devicePath(), JSON.stringify(d));
  writeAnchor(d);
}

/** Creates the installation id on first run; a deleted or edited file does not reset the trial. */
function device(): DeviceFile | null {
  const now = new Date().toISOString();
  const existing = readDevice();
  if (existing) {
    if (!signDevice(existing)) return null;
    // lastSeen moves forward slowly; it catches a clock moved back to revive a trial.
    if (Date.parse(now) - Date.parse(existing.lastSeen) > 60 * 60 * 1000) {
      writeDevice({ ...existing, lastSeen: now });
      return { ...existing, lastSeen: now };
    }
    if (!existsSync(anchorPath())) writeAnchor(existing);
    return existing;
  }
  // device.json is missing or unreadable: restore from the signed anchor when there is one.
  let anchorRaw: string | null = null;
  try {
    anchorRaw = readFileSync(anchorPath(), "utf8");
  } catch {
    anchorRaw = null;
  }
  if (anchorRaw !== null) {
    const anchor = parseDeviceFile(anchorRaw);
    if (!anchor || !signDevice(anchor)) return null;
    writeDevice(anchor);
    return anchor;
  }
  const fresh: DeviceFile = { id: randomUUID(), firstRunAt: now, lastSeen: now, sig: "" };
  fresh.sig = trialSig(fresh.id, fresh.firstRunAt);
  writeDevice(fresh);
  return fresh;
}

/** Short, typeable device id: the first 16 hex characters of the fingerprint, grouped by 4. */
export function deviceId(): string {
  const d = device();
  const base = d ? d.id : "unknown";
  const hex = createHash("sha256")
    .update(`alrahma|${base}|${volumeSerial()}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return hex.replace(/(.{4})(?=.)/g, "$1-");
}

export interface SerialPayload {
  v: number;
  device: string;
  customer: string;
  exp: string | null;
}

/** Reads a serial and checks the signature; returns null when it is malformed or forged. */
export function parseSerial(
  serial: string,
  publicKey = PUBLIC_KEY,
): { payload: SerialPayload; valid: boolean } | null {
  const [body, sig] = serial.trim().split(".");
  if (!body || !sig) return null;
  let payload: SerialPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SerialPayload;
  } catch {
    return null;
  }
  let valid = false;
  try {
    valid = verify(null, Buffer.from(body, "base64url"), publicKey, Buffer.from(sig, "base64url"));
  } catch {
    valid = false;
  }
  return { payload, valid };
}

let cached: { at: number; status: LicenseStatus } | null = null;

export function licenseStatus(force = false): LicenseStatus {
  if (!force && cached && Date.now() - cached.at < 5000) return cached.status;
  const id = deviceId();
  const now = Date.now();
  const d = device();
  const base: LicenseStatus = {
    deviceId: id,
    active: false,
    reason: "none",
    trialDaysLeft: 0,
    expires: null,
    customer: null,
  };
  let status = base;
  if (!d) {
    status = { ...base, reason: "tampered" };
  } else {
    const trialEnd = Date.parse(d.firstRunAt) + TRIAL_DAYS * 24 * 60 * 60 * 1000;
    const daysLeft = Math.max(0, Math.ceil((trialEnd - now) / (24 * 60 * 60 * 1000)));
    const licensed = readSerial();
    if (
      licensed &&
      licensed.payload.device === id &&
      licensed.valid &&
      withinDate(licensed.payload.exp)
    ) {
      status = {
        ...base,
        active: true,
        reason: "licensed",
        expires: licensed.payload.exp,
        customer: licensed.payload.customer,
      };
    } else if (now < Date.parse(d.lastSeen) - 24 * 60 * 60 * 1000) {
      status = { ...base, reason: "clock" };
    } else if (now < trialEnd) {
      status = { ...base, active: true, reason: "trial", trialDaysLeft: daysLeft };
    } else {
      status = { ...base, reason: "trial-expired" };
    }
  }
  cached = { at: now, status };
  return status;
}

function withinDate(exp: string | null): boolean {
  if (!exp) return true;
  const end = Date.parse(`${exp}T23:59:59`);
  return Number.isFinite(end) && Date.now() <= end;
}

function readSerial(): { payload: SerialPayload; valid: boolean } | null {
  try {
    return parseSerial(readFileSync(licensePath(), "utf8"));
  } catch {
    return null;
  }
}

/** Stores a serial only when it verifies and belongs to this device; returns the new status. */
export function activate(serial: string): LicenseStatus {
  const decoded = parseSerial(serial);
  if (!decoded || !decoded.valid) throw new Error("الرقم غير صحيح. تأكد من نسخه كاملًا.");
  if (decoded.payload.device !== deviceId())
    throw new Error("هذا الرقم ليس لهذا الجهاز. أرسل رقم الجهاز الظاهر بالأسفل.");
  if (!withinDate(decoded.payload.exp)) throw new Error("انتهت صلاحية هذا الرقم.");
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(licensePath(), serial.trim());
  return licenseStatus(true);
}

/** Used by tests and the keygen: builds a serial with a private key. */
export function buildSerial(payload: SerialPayload, privateKey: string): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sign(null, Buffer.from(body, "base64url"), privateKey).toString("base64url")}`;
}
