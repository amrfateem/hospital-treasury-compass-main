// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Every op that an optimistic `dispatch` can run locally must not need the ledger: this device
 * keeps only the small document. The list lives in store.ts as MONEY_OPS; this test recomputes it
 * from the sources so a new op cannot slip through and compute a wrong balance on an empty ledger.
 *
 * Helpers imported from the sibling modules count too (`enoughCash`, `buildClosing`, `yearSummary`,
 * `accountSummary`, `bookFor`, ...): an op that calls them reads transactions/patientInvoices even
 * when its own body never spells `db.transactions`.
 */

function moneyOpsFromSource() {
  const ops = readFileSync(new URL("./ops.ts", import.meta.url), "utf8");
  const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");

  const imported = [...new Set([...ops.matchAll(/from "(\.\/[^"]+)"/g)].map((m) => m[1]!))];
  const sources = [
    ops,
    ...imported.map((rel) => readFileSync(new URL(`${rel}.ts`, import.meta.url), "utf8")),
  ];

  // Top-level function declarations (the pure helpers in ops.ts and the sibling modules).
  const helpers = new Map<string, string[]>();
  for (const text of sources) {
    const starts: { name: string; at: number }[] = [];
    const re = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*[<(]/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) starts.push({ name: m[1]!, at: m.index });
    for (let i = 0; i < starts.length; i++) {
      const body = text.slice(starts[i]!.at, starts[i + 1]?.at ?? text.length);
      helpers.set(starts[i]!.name, [...(helpers.get(starts[i]!.name) ?? []), body]);
    }
  }

  // A helper needs the ledger when it reads transactions/patientInvoices, directly or through
  // another ledger helper.
  const ledgerHelpers = new Set<string>();
  for (const [name, bodies] of helpers)
    if (bodies.some((b) => /\.(transactions|patientInvoices)\b/.test(b))) ledgerHelpers.add(name);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [name, bodies] of helpers) {
      if (ledgerHelpers.has(name)) continue;
      if (
        bodies.some((b) => [...ledgerHelpers].some((h) => new RegExp(`\\b${h}\\s*\\(`).test(b)))
      ) {
        ledgerHelpers.add(name);
        grew = true;
      }
    }
  }

  const entries: { name: string; body: string }[] = [];
  let cur: { name: string; body: string[] } | null = null;
  for (const line of ops.slice(ops.indexOf("export const OPS = {")).split("\n")) {
    const hit = line.match(/^ {2}([A-Za-z0-9_]+):\s*op[<(]/);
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
          /\.(transactions|patientInvoices)\b/.test(e.body) ||
          [...ledgerHelpers].some((h) => new RegExp(`\\b${h}\\s*\\(`).test(e.body)),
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
    expect(store).toContain("if (!MONEY_OPS.has(e.op as OpName))");
  });
});
