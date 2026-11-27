/**
 * Identity of this installation. It travels with the data folder (the USB), and is written into
 * every backup so a restore on the wrong PC can refuse another hospital's ledger.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "./paths.server";

let cached: string | null = null;

export function installId(): string {
  if (cached) return cached;
  const file = join(dataDir(), "install-id");
  try {
    const saved = readFileSync(file, "utf8").trim();
    if (saved) return (cached = saved);
  } catch {
    /* first run */
  }
  const id = randomUUID();
  try {
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(file, id);
  } catch {
    /* a read-only folder must not stop the app */
  }
  cached = id;
  return id;
}
