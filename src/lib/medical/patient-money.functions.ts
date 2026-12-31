import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { textId } from "@/lib/hospital/id-schema";
import { can } from "@/lib/hospital/permissions";
import { patientMoney, type PatientMoney } from "@/lib/hospital/patient-money";
import type { HospitalDB } from "@/lib/hospital/model";

let cache: {
  db: HospitalDB;
  version: number;
  money: Record<string, PatientMoney>;
  mrn: Map<string, string>;
} | null = null;

function emptyMoney(): PatientMoney {
  return { receipts: 0, billed: 0, paidAtDesk: 0, collected: 0, remaining: 0, lastDate: null };
}

function patientData(db: HospitalDB, version: number) {
  if (cache?.db === db && cache.version === version) return cache;
  const ids = new Set<string>();
  const mrn = new Map<string, string>();
  for (const inv of db.patientInvoices) {
    if (inv.patientId) {
      ids.add(inv.patientId);
      if (inv.patientMrn && !mrn.has(inv.patientId)) mrn.set(inv.patientId, inv.patientMrn);
    }
  }
  for (const a of db.creditAccounts)
    if (a.id.startsWith("pt-") && a.patientId) ids.add(a.patientId);
  for (const c of db.creditCharges)
    if (c.accountId.startsWith("pt-")) ids.add(c.accountId.slice(3));
  const money = patientMoney(db, [...ids]);
  cache = { db, version, money, mrn };
  return cache;
}

/**
 * Paid / remaining per patient, computed on the server from the full records (desk staff see
 * only their own drawer, so their device cannot add up collections made at other desks).
 */
export const getPatientMoney = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ ids: z.array(textId).max(200) }).parse(d))
  .handler(async ({ data, context }): Promise<Record<string, PatientMoney>> => {
    const me = context.me;
    if (!can(me, "patients", "view") && !can(me, "billing", "view"))
      throw new Error("ليست لديك صلاحية لهذه العملية.");
    if (!data.ids.length) return {};
    const { readState } = await import("@/lib/hospital/state.server");
    const { db, version } = await readState();
    // Balances must include collections made at any desk; only the aggregate totals are returned.
    const data_ = patientData(db, version);
    return Object.fromEntries(data.ids.map((id) => [id, data_.money[id] ?? emptyMoney()]));
  });

export interface Debtor extends PatientMoney {
  patientId: string;
  name: string;
  phone: string | null;
  mrn: string | null;
  department: string | null;
}

/** Every patient who still owes part of a receipt, largest first. */
export const getPatientDebtors = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<Debtor[]> => {
    const me = context.me;
    if (!can(me, "patients", "view") && !can(me, "billing", "view"))
      throw new Error("ليست لديك صلاحية لهذه العملية.");
    const { readState } = await import("@/lib/hospital/state.server");
    const { db, version } = await readState();
    const accounts = db.creditAccounts.filter((a) => a.id.startsWith("pt-") && a.patientId);
    const cached = patientData(db, version);
    const money = cached.money;
    const mrn = cached.mrn;
    const patientIds = [...new Set(accounts.map((a) => a.patientId!))];
    const { all } = await import("@/lib/local/db.server");
    const deptRows = patientIds.length
      ? all<{ id: string; department: string | null }>(
          `SELECT id, department FROM patients WHERE id IN (${patientIds.map(() => "?").join(",")})`,
          ...patientIds,
        )
      : [];
    const department = new Map(deptRows.map((r) => [r.id, r.department]));
    return accounts
      .map((a) => ({
        ...(money[a.patientId!] ?? emptyMoney()),
        patientId: a.patientId!,
        name: a.name,
        phone: a.phone ?? null,
        mrn: mrn.get(a.patientId!) ?? null,
        department: department.get(a.patientId!) ?? null,
      }))
      .filter((d) => d.remaining > 0)
      .sort((a, b) => b.remaining - a.remaining);
  });
