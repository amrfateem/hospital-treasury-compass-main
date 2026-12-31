/**
 * Paged reads of the money read model. A screen asks for one page and the exact totals of the whole
 * filtered set; it never scans the document and never receives more rows than it shows.
 */
import { all, get } from "@/lib/local/db.server";
import { MAIN_BOX_ID, type PatientInvoice, type Transaction } from "./model";

export const PAGE_ROWS = 50;

export interface InvoiceFilter {
  from: string; // YYYY-MM-DD, inclusive
  to: string;
  departments?: string[] | undefined;
  query?: string | undefined;
  page?: number | undefined;
  perPage?: number | undefined;
}

export interface InvoicePage {
  rows: PatientInvoice[];
  page: number;
  pages: number;
  total: number;
  totals: { net: number; paid: number; credit: number; insurer: number; discount: number };
}

function invoiceWhere(f: Omit<InvoiceFilter, "page" | "perPage">) {
  const where = ["date >= ?", "date <= ?"];
  const args: unknown[] = [f.from, f.to];
  if (f.departments?.length) {
    where.push(`department IN (${f.departments.map(() => "?").join(",")})`);
    args.push(...f.departments);
  }
  const q = f.query?.trim();
  if (q) {
    where.push(
      "(patient_name LIKE ? OR number LIKE ? OR patient_mrn LIKE ? OR patient_phone LIKE ?)",
    );
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  return { sql: where.join(" AND "), args };
}

/** All receipts inside a date range from the SQL read model (used by paged/period screens). */
export function rangeInvoices(from: string, to: string): PatientInvoice[] {
  return all<{ data: string }>(
    `SELECT data FROM patient_invoices WHERE date >= ? AND date <= ? ORDER BY date DESC, created_at DESC`,
    from,
    to,
  ).map((r) => JSON.parse(r.data) as PatientInvoice);
}

export function pageInvoices(f: InvoiceFilter): InvoicePage {
  const { sql, args } = invoiceWhere(f);
  const perPage = Math.max(10, Math.min(200, f.perPage ?? PAGE_ROWS));
  const total =
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM patient_invoices WHERE ${sql}`, ...args)?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(0, f.page ?? 0), pages - 1);
  const sums = get<{
    net: number | null;
    paid: number | null;
    credit: number | null;
    insurer: number | null;
    discount: number | null;
  }>(
    `SELECT SUM(total) AS net, SUM(paid) AS paid, SUM(credit) AS credit, SUM(insurer) AS insurer, SUM(discount) AS discount
     FROM patient_invoices WHERE ${sql}`,
    ...args,
  );
  const rows = all<{ data: string }>(
    `SELECT data FROM patient_invoices WHERE ${sql} ORDER BY date DESC, created_at DESC LIMIT ? OFFSET ?`,
    ...args,
    perPage,
    page * perPage,
  ).map((r) => JSON.parse(r.data) as PatientInvoice);
  return {
    rows,
    page,
    pages,
    total,
    totals: {
      net: sums?.net ?? 0,
      paid: sums?.paid ?? 0,
      credit: sums?.credit ?? 0,
      insurer: sums?.insurer ?? 0,
      discount: sums?.discount ?? 0,
    },
  };
}

export interface TxFilter {
  from: string;
  to: string;
  boxId?: string | null | undefined;
  department?: string | null | undefined;
  kind?: "in" | "out" | null | undefined;
  query?: string | undefined;
  page?: number | undefined;
  perPage?: number | undefined;
}

export interface TxPage {
  rows: Transaction[];
  page: number;
  pages: number;
  total: number;
  totalIn: number;
  totalOut: number;
  /** Balance carried into this filter (movements dated before `from`, same filters). */
  opening: number;
}

function txFilters(f: Omit<TxFilter, "page" | "perPage" | "from" | "to">) {
  const where: string[] = ["1 = 1"];
  const args: unknown[] = [];
  if (f.boxId === MAIN_BOX_ID) {
    // Rows saved before the second treasury have no box id and belong to the main one.
    where.push("(box_id = ? OR box_id IS NULL)");
    args.push(MAIN_BOX_ID);
  } else if (f.boxId) {
    where.push("box_id = ?");
    args.push(f.boxId);
  }
  if (f.department) {
    where.push("department = ?");
    args.push(f.department);
  }
  if (f.kind) {
    where.push("kind = ?");
    args.push(f.kind);
  }
  const q = f.query?.trim();
  if (q) {
    where.push("(description LIKE ? OR receipt_id LIKE ?)");
    args.push(`%${q}%`, `%${q}%`);
  }
  return { sql: where.join(" AND "), args };
}

export function pageTransactions(f: TxFilter): TxPage {
  const perPage = Math.max(10, Math.min(200, f.perPage ?? PAGE_ROWS));
  const filters = txFilters(f);
  const sql = `date >= ? AND date <= ? AND ${filters.sql}`;
  const args = [f.from, f.to, ...filters.args];
  const total =
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM money_transactions WHERE ${sql}`, ...args)?.n ??
    0;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(0, f.page ?? 0), pages - 1);
  const sums = get<{ in: number | null; out: number | null }>(
    `SELECT SUM(CASE WHEN kind = 'in' THEN amount ELSE 0 END) AS "in",
            SUM(CASE WHEN kind = 'out' THEN amount ELSE 0 END) AS "out"
     FROM money_transactions WHERE ${sql}`,
    ...args,
  );
  // Everything dated before the period reads the same filters without the upper bound.
  const opening =
    get<{ opening: number | null }>(
      `SELECT SUM(CASE WHEN kind = 'in' THEN amount ELSE -amount END) AS opening
     FROM money_transactions WHERE date < ? AND ${filters.sql}`,
      f.from,
      ...filters.args,
    )?.opening ?? 0;
  const rows = all<{ data: string }>(
    `SELECT data FROM money_transactions WHERE ${sql} ORDER BY date ASC, created_at ASC LIMIT ? OFFSET ?`,
    ...args,
    perPage,
    page * perPage,
  ).map((r) => JSON.parse(r.data) as Transaction);
  return {
    rows,
    page,
    pages,
    total,
    totalIn: sums?.in ?? 0,
    totalOut: sums?.out ?? 0,
    opening,
  };
}
