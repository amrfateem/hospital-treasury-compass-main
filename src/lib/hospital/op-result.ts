import type { HospitalDB, PatientInvoice, Transaction } from "./model";

export interface OpResultData {
  invoice?: PatientInvoice | null;
  transaction?: Transaction | null;
}

/**
 * The row a screen needs back from the server after a server-first save (a receipt to print, a
 * movement to show). Everything else returns nothing and the client re-reads its copy.
 */
export function opResultData(op: string, args: unknown, db: HospitalDB): OpResultData | undefined {
  const id = (args as { id?: string | undefined } | null)?.id;
  if (!id) return undefined;
  if (op === "savePatientInvoice")
    return { invoice: db.patientInvoices.find((i) => i.id === id) ?? null };
  if (op === "addTransaction" || op === "collectPatientRemaining")
    return { transaction: db.transactions.find((t) => t.id === id) ?? null };
  return undefined;
}
