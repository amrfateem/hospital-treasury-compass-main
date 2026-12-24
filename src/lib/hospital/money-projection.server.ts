/**
 * Read model for the two big money collections. It is written only inside the same transaction as
 * the chunk save, so the document stays the source of truth and the tables can never drift from it.
 * Screens can then page and total from SQL instead of scanning the whole document in the browser.
 */
import { get, run } from "@/lib/local/db.server";
import { invoiceAmounts } from "./finance";
import type { HospitalDB, PatientInvoice, Transaction } from "./model";

const META_KEY = "money_projection";

function invoiceColumns(inv: PatientInvoice) {
  const a = invoiceAmounts(inv);
  return {
    id: inv.id,
    number: inv.number,
    date: inv.date,
    createdAt: inv.createdAt,
    patientId: inv.patientId ?? null,
    patientName: inv.patientName,
    mrn: inv.patientMrn ?? null,
    phone: inv.patientPhone ?? null,
    department: inv.department,
    total: a.total,
    paid: a.paidNow,
    credit: a.credit,
    insurer: a.insurerShare,
    discount: a.discount,
    method: inv.paymentMethod ?? null,
  };
}

function upsertInvoice(inv: PatientInvoice) {
  const c = invoiceColumns(inv);
  run(
    `INSERT INTO patient_invoices (id, number, date, created_at, patient_id, patient_name, patient_mrn, patient_phone, department, total, paid, credit, insurer, discount, payment_method, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET number=excluded.number, date=excluded.date, created_at=excluded.created_at,
       patient_id=excluded.patient_id, patient_name=excluded.patient_name, patient_mrn=excluded.patient_mrn,
       patient_phone=excluded.patient_phone, department=excluded.department,
       total=excluded.total, paid=excluded.paid, credit=excluded.credit, insurer=excluded.insurer,
       discount=excluded.discount, payment_method=excluded.payment_method, data=excluded.data`,
    c.id,
    c.number,
    c.date,
    c.createdAt,
    c.patientId,
    c.patientName,
    c.mrn,
    c.phone,
    c.department,
    c.total,
    c.paid,
    c.credit,
    c.insurer,
    c.discount,
    c.method,
    JSON.stringify(inv),
  );
}

function upsertTransaction(t: Transaction) {
  run(
    `INSERT INTO money_transactions (id, date, created_at, kind, amount, box_id, department, source, receipt_id, description, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET date=excluded.date, created_at=excluded.created_at, kind=excluded.kind,
       amount=excluded.amount, box_id=excluded.box_id, department=excluded.department, source=excluded.source,
       receipt_id=excluded.receipt_id, description=excluded.description, data=excluded.data`,
    t.id,
    t.date,
    t.createdAt,
    t.kind,
    t.amount,
    t.boxId ?? null,
    t.department,
    t.source,
    t.receiptId ?? "",
    t.description,
    JSON.stringify(t),
  );
}

/**
 * Applies only what changed between two saves. Rows an op did not touch keep their object
 * identity, so the common cases (edit one row, append a row) are a pointer scan. A removal shifts
 * the tail, so it falls back to an id map.
 */
function syncRows<T extends { id: string }>(
  table: "patient_invoices" | "money_transactions",
  before: T[],
  after: T[],
  upsert: (row: T) => void,
) {
  if (before === after) return;
  const del = (row: T) => run(`DELETE FROM ${table} WHERE id = ?`, row.id);
  const prefixSame = (short: T[], long: T[]) => {
    for (let i = 0; i < short.length; i++) if (short[i] !== long[i]) return false;
    return true;
  };
  const sameIds = (a: T[], b: T[]) => {
    const ids = new Set(a.map((r) => r.id));
    return b.every((r) => ids.has(r.id));
  };
  // Same length alone is not enough: removing one row and adding another keeps the length but
  // leaves the removed id behind in SQL, so fall through to the id map when the id sets differ.
  if (before.length === after.length && sameIds(before, after)) {
    for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) upsert(after[i]!);
    return;
  }
  if (after.length > before.length && prefixSame(before, after)) {
    for (let i = before.length; i < after.length; i++) upsert(after[i]!);
    return;
  }
  if (before.length > after.length && prefixSame(after, before)) {
    for (let i = after.length; i < before.length; i++) del(before[i]!);
    return;
  }
  const previous = new Map(before.map((row) => [row.id, row]));
  for (const row of after) {
    const old = previous.get(row.id);
    if (old !== row) upsert(row);
    previous.delete(row.id);
  }
  for (const id of previous.keys()) run(`DELETE FROM ${table} WHERE id = ?`, id);
}

export function projectMoney(prev: HospitalDB, next: HospitalDB) {
  syncRows("patient_invoices", prev.patientInvoices, next.patientInvoices, upsertInvoice);
  syncRows("money_transactions", prev.transactions, next.transactions, upsertTransaction);
}

/** One-time fill for an existing database, and the repair path when the marker is missing. */
export function rebuildMoneyProjection(db: HospitalDB) {
  run("DELETE FROM patient_invoices");
  run("DELETE FROM money_transactions");
  for (const inv of db.patientInvoices) upsertInvoice(inv);
  for (const t of db.transactions) upsertTransaction(t);
  run(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    META_KEY,
    "1",
  );
}

export const moneyProjectionReady = () =>
  !!get<{ value: string }>("SELECT value FROM meta WHERE key = ?", META_KEY);
