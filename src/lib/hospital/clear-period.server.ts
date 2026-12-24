/**
 * Server side of "حذف فترة": the logic lives here so it can be tested without an HTTP request.
 * See `clear-period.functions.ts` for the authenticated endpoints.
 */
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AUDIT_LIMIT } from "@/lib/hospital/ops";
import { all, cairoDay, run } from "@/lib/local/db.server";
import { backupDestinations, isTestMode } from "@/lib/local/paths.server";
import { runBackup } from "@/lib/local/backup.server";
import { readState, saveState } from "@/lib/hospital/state.server";
import {
  clearPeriod,
  previewClear,
  SQL_LABELS,
  type ClearRange,
  type ClearedGroup,
} from "@/lib/hospital/clear-period";
import type { Me } from "@/lib/hospital/me";
import type { HospitalDB } from "@/lib/hospital/model";
import type { AuditEntry } from "@/lib/hospital/model";

/** A SQL date column may be a day or a full ISO timestamp; both answer with the Cairo day. */
const dayOfValue = (v: unknown) => {
  if (typeof v !== "string" || v.length < 10) return null;
  if (v.length > 10) {
    const at = new Date(v);
    return Number.isNaN(at.getTime()) ? null : cairoDay(at);
  }
  return v.slice(0, 10);
};

export interface SqlRows {
  patients: Record<string, unknown>[];
  medical_visits: Record<string, unknown>[];
  lab_orders: Record<string, unknown>[];
  appointments: Record<string, unknown>[];
  stored_files: Record<string, unknown>[];
}

export function collectSql(range: ClearRange): SqlRows {
  const inside = (v: unknown) => {
    const day = dayOfValue(v);
    return day !== null && day >= range.from && day <= range.to;
  };
  const patients = (all("SELECT * FROM patients") as Record<string, unknown>[]).filter((p) =>
    inside(p["created_at"]),
  );
  const patientIds = new Set(patients.map((p) => String(p["id"])));
  // Dependent rows leave by ON DELETE CASCADE with their patient, even when dated outside the
  // range; include them so the preview, the summary and the removed file agree with the result.
  const ofDeletedPatient = (row: Record<string, unknown>) =>
    patientIds.has(String(row["patient_id"]));
  return {
    patients,
    medical_visits: (all("SELECT * FROM medical_visits") as Record<string, unknown>[]).filter(
      (v) => inside(v["visit_date"]) || ofDeletedPatient(v),
    ),
    lab_orders: (all("SELECT * FROM lab_orders") as Record<string, unknown>[]).filter(
      (l) => inside(l["ordered_at"]) || ofDeletedPatient(l),
    ),
    appointments: (all("SELECT * FROM appointments") as Record<string, unknown>[]).filter(
      (a) => inside(a["starts_at"]) || ofDeletedPatient(a),
    ),
    stored_files: (all("SELECT * FROM stored_files") as Record<string, unknown>[]).filter(
      (f) =>
        inside(f["created_at"]) ||
        (f["owner_kind"] === "patient" && patientIds.has(String(f["owner_id"]))),
    ),
  };
}

const sqlGroups = (rows: SqlRows): ClearedGroup[] =>
  (Object.keys(rows) as (keyof SqlRows)[])
    .filter((k) => rows[k].length)
    .map((k) => ({ name: k, label: SQL_LABELS[k] ?? k, count: rows[k].length, amount: 0 }));

/** Closed fiscal years never change, so a range that touches one is refused before any save. */
export function closedYearInRange(db: HospitalDB, range: ClearRange): number | null {
  const closed = new Set(
    (db.fiscalYears ?? []).filter((f) => f.status === "closed").map((f) => f.year),
  );
  for (let y = Number(range.from.slice(0, 4)); y <= Number(range.to.slice(0, 4)); y++) {
    if (closed.has(y)) return y;
  }
  return null;
}

/** The confirmation screen: everything the range would remove, without touching anything. */
export async function previewPeriodClear(range: ClearRange) {
  const { db } = await readState();
  const summary = previewClear(db, range);
  const groups = [...summary.groups, ...sqlGroups(collectSql(range))];
  return {
    groups,
    count: groups.reduce((s, g) => s + g.count, 0),
    amount: summary.amount,
    closedYear: closedYearInRange(db, range),
  };
}

export interface ClearApplied {
  version: number;
  summary: { count: number; amount: number };
  sql: ClearedGroup[];
  removedFile: string | null;
}

/**
 * Applies the clear: one CAS save for the document, the SQL rows inside the same transaction, and
 * a JSON file with everything removed under Backups. A backup is taken first and the clear is
 * refused when it cannot be written.
 */
export async function applyPeriodClear(me: Me, range: ClearRange): Promise<ClearApplied> {
  const { db, version } = await readState();
  const closed = closedYearInRange(db, range);
  if (closed !== null)
    throw new Error(`سنة ${closed} مقفلة — لا يمكن حذف بياناتها. أعد فتح السنة أولًا.`);

  const result = clearPeriod(db, range);
  const sql = collectSql(range);
  const sqlCount = Object.values(sql).reduce((s, rows) => s + rows.length, 0);
  if (!result.summary.count && !sqlCount) throw new Error("لا توجد بيانات في هذه الفترة.");

  // Nothing leaves without a copy of the database from just before it (the sandbox has none: the
  // live database is the copy's source and is untouched).
  const backup = isTestMode()
    ? { ok: ["test-mode"], error: null }
    : await runBackup("before-clear");
  if (!backup.ok.length) {
    throw new Error(
      backup.error
        ? `تعذّر أخذ نسخة احتياطية قبل الحذف (${backup.error}) — لم يُحذف شيء.`
        : "تعذّر أخذ نسخة احتياطية قبل الحذف — لم يُحذف شيء.",
    );
  }

  const at = Date.now();
  const entry: AuditEntry = {
    id: `log-${at}-${me.id}-clearPeriod`,
    at,
    by: me.name,
    byId: me.id,
    role: me.role,
    op: "clearPeriod",
    section: "system",
    summary: `حذف الفترة ${range.from} ← ${range.to} — ${result.summary.count + sqlCount} سجل`,
  };
  const next: HospitalDB = {
    ...result.db,
    auditLog: [...result.db.auditLog, entry].slice(-AUDIT_LIMIT),
  };

  const saved = await saveState(version, db, next, () => {
    for (const row of sql.stored_files) run("DELETE FROM stored_files WHERE id = ?", row["id"]);
    for (const row of sql.appointments) run("DELETE FROM appointments WHERE id = ?", row["id"]);
    for (const row of sql.lab_orders) run("DELETE FROM lab_orders WHERE id = ?", row["id"]);
    for (const row of sql.medical_visits) run("DELETE FROM medical_visits WHERE id = ?", row["id"]);
    for (const row of sql.patients) run("DELETE FROM patients WHERE id = ?", row["id"]);
  });
  if (saved === null) throw new Error("النظام مشغول بحفظ آخر — أعد المحاولة.");

  // Files leave after the rows are committed; a crash in between leaves rows gone and files
  // orphaned, never the opposite.
  const { safeFilePath } = await import("@/lib/hospital/files.server");
  for (const f of sql.stored_files) {
    try {
      unlinkSync(safeFilePath(String(f["path"])));
    } catch {
      /* a missing file is fine */
    }
  }

  const removedFile = writeRemovedFile(
    { doc: result.removed, sql, range, by: me.name },
    backupDestinations()[0]?.dir,
  );
  return {
    version: saved,
    summary: { count: result.summary.count + sqlCount, amount: result.summary.amount },
    sql: sqlGroups(sql),
    removedFile,
  };
}

/** Writes the deleted rows next to the backups so they can be read or restored by hand. */
function writeRemovedFile(payload: unknown, dir: string | undefined): string | null {
  if (!dir) return null;
  try {
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const file = join(dir, `محذوف-${stamp}.json`);
    writeFileSync(file, JSON.stringify(payload, null, 1), "utf8");
    return file;
  } catch {
    return null;
  }
}
