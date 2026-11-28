// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeDb } from "@/lib/local/db.server";
import { dbFile, filesDir, isTestMode } from "@/lib/local/paths.server";
import { readState, resetStateCache, saveState } from "@/lib/hospital/state.server";
import { emptyDB, type Transaction } from "@/lib/hospital/model";
import { enterTestMode, exitTestMode } from "./test-mode.server";

const tx = (id: string): Transaction =>
  ({
    id,
    date: "2026-11-05",
    kind: "in",
    department: "general",
    description: id,
    amount: 10,
    receiptId: "",
    source: "manual",
    createdAt: 1,
  }) as Transaction;

let root = "";
let oldData: string | undefined;

beforeEach(async () => {
  closeDb();
  resetStateCache();
  oldData = process.env["ALRAHMA_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "test-mode-"));
  process.env["ALRAHMA_DATA_DIR"] = join(root, "data");
  const empty = emptyDB();
  await saveState(0, empty, { ...empty, transactions: [tx("real")] });
});

afterEach(() => {
  if (isTestMode()) exitTestMode();
  closeDb();
  resetStateCache();
  rmSync(root, { recursive: true, force: true });
  if (oldData === undefined) delete process.env["ALRAHMA_DATA_DIR"];
  else process.env["ALRAHMA_DATA_DIR"] = oldData;
});

describe("test mode", () => {
  it("switches to a copy and leaves the live database alone", async () => {
    const live = dbFile();
    expect(isTestMode()).toBe(false);
    await enterTestMode();
    expect(isTestMode()).toBe(true);
    expect(dbFile()).not.toBe(live);
    expect(existsSync(dbFile())).toBe(true);
    expect(filesDir().endsWith("files-test")).toBe(true);

    // A trial entry lands in the copy only.
    const { db, version } = await readState();
    await saveState(version, db, { ...db, transactions: [...db.transactions, tx("trial")] });
    expect((await readState()).db.transactions.map((t) => t.id)).toEqual(["real", "trial"]);

    await exitTestMode();
    expect(isTestMode()).toBe(false);
    expect(dbFile()).toBe(live);
    expect(existsSync(join(root, "data", "test.db"))).toBe(false);
    expect((await readState()).db.transactions.map((t) => t.id)).toEqual(["real"]);
  });

  it("is a no-op when it is already in that state", async () => {
    await enterTestMode();
    const copy = dbFile();
    await enterTestMode();
    expect(dbFile()).toBe(copy);
    await exitTestMode();
    await exitTestMode();
    expect(isTestMode()).toBe(false);
  });
});
