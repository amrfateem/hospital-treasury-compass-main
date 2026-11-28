import { describe, expect, it } from "vitest";
import { createSqlSplitter } from "./sql-split";

function split(text: string, chunks: string[] = [text]): string[] {
  const out: string[] = [];
  const splitter = createSqlSplitter((s) => out.push(s));
  for (const chunk of chunks) splitter.push(chunk);
  splitter.end();
  return out;
}

describe("SQL statement splitter", () => {
  it("splits plain statements and drops the separators", () => {
    expect(split("SELECT 1; SELECT 2;\n")).toEqual(["SELECT 1", "SELECT 2"]);
  });

  it("keeps a semicolon inside a string", () => {
    expect(split("INSERT INTO t VALUES ('a;b', 'it''s; fine');")).toEqual([
      "INSERT INTO t VALUES ('a;b', 'it''s; fine')",
    ]);
  });

  it("keeps a semicolon inside identifiers, brackets and comments", () => {
    expect(split('SELECT "a;b", `c;d`, [e;f] FROM t; -- done; not really')).toEqual([
      'SELECT "a;b", `c;d`, [e;f] FROM t',
      "-- done; not really",
    ]);
    expect(split("/* x; y */ SELECT 1;")).toEqual(["/* x; y */ SELECT 1"]);
  });

  it("does not care where the text is cut", () => {
    const sql = "INSERT INTO t VALUES ('ap;ostrophe', 'ثاني');\nSELECT 2;";
    expect(split(sql, sql.split(""))).toEqual([
      "INSERT INTO t VALUES ('ap;ostrophe', 'ثاني')",
      "SELECT 2",
    ]);
  });
});
