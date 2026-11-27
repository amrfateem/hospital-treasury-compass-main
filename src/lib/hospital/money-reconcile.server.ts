/**
 * Compares the SQL read model with the document. The read model is written in the same transaction
 * as the document, so a difference means a bug; this check reports it instead of letting a screen
 * show wrong money.
 */
import { get } from "@/lib/local/db.server";
import { invoiceAmounts } from "./finance";
import type { HospitalDB } from "./model";

export interface MoneyDrift {
  ok: boolean;
  invoices: { doc: number; sql: number };
  net: { doc: number; sql: number };
  transactions: { doc: number; sql: number };
  inflow: { doc: number; sql: number };
}

const round = (n: number) => Math.round(n * 100) / 100;

export function moneyReadModelDrift(db: HospitalDB): MoneyDrift {
  const inv = get<{ n: number; net: number | null }>(
    "SELECT COUNT(*) AS n, SUM(total) AS net FROM patient_invoices",
  );
  const tx = get<{ n: number; inflow: number | null }>(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN kind = 'in' THEN amount WHEN kind = 'out' THEN -amount ELSE 0 END) AS inflow FROM money_transactions",
  );
  const net = round(db.patientInvoices.reduce((s, i) => s + invoiceAmounts(i).total, 0));
  const inflow = round(
    db.transactions.reduce((s, t) => s + (t.kind === "in" ? t.amount : -t.amount), 0),
  );
  const result: MoneyDrift = {
    ok: true,
    invoices: { doc: db.patientInvoices.length, sql: inv?.n ?? 0 },
    net: { doc: net, sql: round(inv?.net ?? 0) },
    transactions: { doc: db.transactions.length, sql: tx?.n ?? 0 },
    inflow: { doc: inflow, sql: round(tx?.inflow ?? 0) },
  };
  result.ok =
    result.invoices.doc === result.invoices.sql &&
    result.transactions.doc === result.transactions.sql &&
    Math.abs(result.net.doc - result.net.sql) < 1 &&
    Math.abs(result.inflow.doc - result.inflow.sql) < 1;
  return result;
}
