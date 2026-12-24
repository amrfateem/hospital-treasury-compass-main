// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { safeFilePath } from "./files.server";

let root = "";
let old: string | undefined;
beforeEach(() => {
  old = process.env["ALRAHMA_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "alrahma-files-"));
  process.env["ALRAHMA_DATA_DIR"] = join(root, "data");
});
afterEach(() => {
  if (old === undefined) delete process.env["ALRAHMA_DATA_DIR"];
  else process.env["ALRAHMA_DATA_DIR"] = old;
  rmSync(root, { recursive: true, force: true });
});

describe("private file paths", () => {
  it("resolves a normal upload path inside the files folder", () => {
    expect(safeFilePath("patient/legacy-7/scan.pdf")).toMatch(
      /[\\/]files[\\/]patient[\\/]legacy-7[\\/]scan\.pdf$/i,
    );
  });
  it("refuses a path that leaves the files folder", () => {
    expect(() => safeFilePath("patient/../../hospital.db")).toThrow();
    expect(() => safeFilePath("../../hospital.db")).toThrow();
    expect(() => safeFilePath("patient/a/..\\..\\..\\hospital.db")).toThrow();
    expect(() => safeFilePath("C:\\Windows\\win.ini")).toThrow();
  });
});
