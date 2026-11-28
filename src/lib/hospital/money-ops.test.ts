// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Every op that an optimistic `dispatch` can run locally must not need the ledger: this device
 * keeps only the small document. The list lives in store.ts as MONEY_OPS; this test recomputes it
 * from the sources so a new op cannot slip through and compute a wrong balance on an empty ledger.
 */

function moneyOpsFromSource() {
  const ops = readFileSync(new URL("./ops.ts", import.meta.url), "utf8");
  const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");

  const fns: { name: string; start: number }[] = [];
  const fnRe = /^(?:export )?function ([A-Za-z0-9_]+)\s*[(<]/gm;
  let m: RegExpExecArray | null;
  while ((m = fnRe.exec(ops))) fns.push({ name: m[1]!, start: m.index });
  fns.push({ name: "__end", start: ops.length });
  const helpers = new Set<string>();
  for (let i = 0; i < fns.length - 1; i++) {
    const body = ops.slice(fns[i]!.start, fns[i + 1]!.start);
    if (/transactions:|patientInvoices:/.test(body) && /\.\.\.db/.test(body))
      helpers.add(fns[i]!.name);
  }

  const entries: { name: string; body: string }[] = [];
  let cur: { name: string; body: string[] } | null = null;
  for (const line of ops.slice(ops.indexOf("export const OPS = {")).split("\n")) {
    const hit = line.match(/^ {2}([A-Za-z0-9_]+):/);
    if (hit) {
      if (cur) entries.push({ name: cur.name, body: cur.body.join("\n") });
      cur = { name: hit[1]!, body: [line] };
    } else if (cur) cur.body.push(line);
  }
  if (cur) entries.push({ name: cur.name, body: cur.body.join("\n") });

  const needsLedger = new Set(
    entries
      .filter(
        (e) =>
          /db\.transactions|db\.patientInvoices/.test(e.body) ||
          [...helpers].some((h) => new RegExp(`\\b${h}\\(`).test(e.body)),
      )
      .map((e) => e.name),
  );
  const dispatched = [
    ...new Set([...store.matchAll(/dispatch\("([A-Za-z0-9_]+)"/g)].map((x) => x[1]!)),
  ];
  const listed = new Set([...store.matchAll(/^ {2}"([A-Za-z0-9_]+)",$/gm)].map((x) => x[1]!));
  return {
    expected: dispatched.filter((n) => needsLedger.has(n)).sort(),
    listed: [...listed].sort(),
    dispatched,
  };
}

describe("money ops on the device", () => {
  it("lists exactly the dispatched ops that need the ledger", () => {
    const { expected, listed } = moneyOpsFromSource();
    expect(listed).toEqual(expected);
  });

  it("routes every listed op through the server, never a local run", () => {
    const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
    expect(store).toContain("if (MONEY_OPS.has(name))");
    expect(store).toContain("if (MONEY_OPS.has(e.op as OpName)) continue;");
  });
});
