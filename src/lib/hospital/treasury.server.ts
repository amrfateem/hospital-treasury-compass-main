/**
 * The treasury ledger: movements of a box (or all boxes) for a period, sorted, with the running
 * balance. Moved out of the page so the browser no longer needs the 121k-row array.
 */
import { matches } from "./search";
import { GENERAL_DEPT_ID } from "./constants";
import { MAIN_BOX_ID, type HospitalDB, type Transaction } from "./model";

export interface TreasuryFilter {
  period: string; // "YYYY-MM" or "all"
  dept: string; // department id or "all"
  kind: "all" | "in" | "out";
  query: string;
  scope: string; // box id or "all"
}

export interface LedgerRow extends Transaction {
  balance: number;
  transfer?: { number: string; from: string; to: string; note: string | undefined };
}

export interface TreasuryLedger {
  rows: LedgerRow[];
  opening: number;
  totalIn: number;
  totalOut: number;
  periods: string[];
} /** Every month that has a movement, newest first, plus the current month. */
export function treasuryPeriods(db: HospitalDB, current: string): string[] {
  const set = new Set(db.transactions.map((t) => t.date.slice(0, 7)));
  set.add(current);
  return [...set].sort().reverse();
}

export function treasuryLedger(
  db: HospitalDB,
  f: TreasuryFilter,
  boxName: (id: string) => string,
  currentPeriod: string,
): TreasuryLedger {
  // Transfers between the main treasury and the bank accounts: shown only when one box is picked
  // (for the whole hospital they cancel out — money moving inside the hospital is not income).
  const boxes = f.scope === "all" ? null : new Set([f.scope]);
  const moves: (Transaction & {
    transfer: { number: string; from: string; to: string; note: string | undefined };
  })[] =
    boxes && f.dept === "all"
      ? db.transfers
          .filter((t) => boxes.has(t.from) !== boxes.has(t.to))
          .map((t) => {
            const inbound = boxes.has(t.to);
            return {
              id: t.id,
              date: t.date,
              createdAt: t.createdAt,
              kind: inbound ? ("in" as const) : ("out" as const),
              amount: t.amount,
              boxId: inbound ? t.to : t.from,
              department: GENERAL_DEPT_ID,
              description: inbound
                ? `تحويل وارد من ${boxName(t.from)}`
                : `تحويل إلى ${boxName(t.to)}`,
              receiptId: t.number,
              source: "manual" as const,
              transfer: { number: t.number, from: t.from, to: t.to, note: t.note },
            };
          })
      : [];
  const matchesFilter = [
    ...db.transactions.filter((t) => !boxes || boxes.has(t.boxId ?? MAIN_BOX_ID)),
    ...moves,
  ].filter(
    (t) => (f.dept === "all" || t.department === f.dept) && (f.kind === "all" || t.kind === f.kind),
  );
  const before =
    f.period === "all" ? [] : matchesFilter.filter((t) => t.date.slice(0, 7) < f.period);
  const inPeriod = (
    f.period === "all"
      ? matchesFilter
      : matchesFilter.filter((t) => t.date.slice(0, 7) === f.period)
  ).filter((t) => matches(f.query, t.description, t.receiptId));
  const opening = before.reduce((s, t) => s + (t.kind === "in" ? t.amount : -t.amount), 0);
  const sorted = [...inPeriod].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt,
  );
  const rows: LedgerRow[] = [];
  let running = opening;
  for (const t of sorted) {
    running += t.kind === "in" ? t.amount : -t.amount;
    rows.push({ ...t, balance: Math.round(running * 100) / 100 });
  }
  return {
    rows,
    opening,
    totalIn: inPeriod.filter((t) => t.kind === "in").reduce((s, t) => s + t.amount, 0),
    totalOut: inPeriod.filter((t) => t.kind === "out").reduce((s, t) => s + t.amount, 0),
    periods: treasuryPeriods(db, currentPeriod),
  };
}
