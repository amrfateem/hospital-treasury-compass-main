import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "./auth-middleware";
import { isoDate } from "./format";
import type { Me } from "./me";
import type { HospitalDB } from "./model";
import { OPS, OpError, runOp, type OpName } from "./ops";

export type { Me };

const state = () => import("./state.server");

/** Work outside the document that must follow some operations (after they are saved). */
async function afterOp(op: string, args: unknown, before: HospitalDB) {
  if (op === "resetSystem") {
    const parts = (args as { parts?: string[] }).parts ?? [];
    if (!parts.includes("patients")) return;
    const { run, all, transaction } = await import("@/lib/local/db.server");
    const { unlinkSync } = await import("node:fs");
    const { safeFilePath } = await import("@/lib/hospital/files.server");
    const files = all<{ id: string; path: string }>(
      "SELECT id, path FROM stored_files WHERE owner_kind = 'patient'",
    );
    transaction(() => {
      for (const f of files) run("DELETE FROM stored_files WHERE id = ?", f.id);
      run("DELETE FROM appointments");
      run("DELETE FROM lab_orders");
      run("DELETE FROM medical_visits");
      run("DELETE FROM patients");
    });
    for (const f of files) {
      try {
        unlinkSync(safeFilePath(f.path));
      } catch {
        /* missing file is fine */
      }
    }
    return;
  }
  if (op === "savePatientInvoice") {
    const a = args as { input?: { patientId?: string | null; department?: string | null } };
    const patientId = a.input?.patientId;
    const department = a.input?.department?.trim();
    if (!patientId || !department) return;
    const { run } = await import("@/lib/local/db.server");
    run(
      "UPDATE patients SET department = ?, updated_at = ? WHERE id = ?",
      department,
      new Date().toISOString(),
      patientId,
    );
    return;
  }
  if (op !== "decidePatientDelete" && op !== "requestPatientDelete") return;
  const a = args as { id: string; approve?: boolean; patientId?: string };
  if (op === "decidePatientDelete" && !a.approve) return;
  const req = before.patientDeleteRequests.find((r) => r.id === a.id);
  const patientId = op === "requestPatientDelete" ? a.patientId : req?.patientId;
  if (!patientId) return;
  const [{ all, run, transaction }, { unlinkSync }, { safeFilePath }] = await Promise.all([
    import("@/lib/local/db.server"),
    import("node:fs"),
    import("@/lib/hospital/files.server"),
  ]);
  const files = all<{ id: string; path: string }>(
    "SELECT id, path FROM stored_files WHERE owner_kind = 'patient' AND owner_id = ?",
    patientId,
  );
  // The rows go in one transaction; the files leave afterwards, so a crash never leaves rows
  // deleted while a second copy of the same rows is still committed.
  transaction(() => {
    for (const f of files) run("DELETE FROM stored_files WHERE id = ?", f.id);
    run("DELETE FROM patients WHERE id = ?", patientId);
  });
  for (const f of files) {
    try {
      unlinkSync(safeFilePath(f.path));
    } catch {
      /* missing file is fine */
    }
  }
}

/** Whether an op with this audit id was already saved (recent log in the document, else the full log). */
async function alreadyApplied(db: HospitalDB, auditId: string, at: number) {
  const log = db.auditLog ?? [];
  if (log.some((e) => e.id === auditId)) return true;
  const oldest = log[0]?.at;
  if (oldest === undefined || at >= oldest) return false;
  const { get } = await import("@/lib/local/db.server");
  return !!get("SELECT id FROM audit_log WHERE id = ?", auditId);
}

import type { OpResultData } from "./op-result";

export type OpResponse =
  | { ok: true; version: number; duplicate?: true; data?: OpResultData }
  | { ok: false; error: string };

export const applyHospitalOp = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: { op: string; args: unknown; now: number; today: string }) => {
    if (!input || typeof input.op !== "string" || !(input.op in OPS)) throw new Error("Unknown op");
    if (typeof input.now !== "number" || !/^\d{4}-\d{2}-\d{2}$/.test(String(input.today)))
      throw new Error("Bad clock");
    return input;
  })
  .handler(async ({ data, context }): Promise<OpResponse> => {
    const me = context.me as Me;
    // The server's own date decides fiscal and daily locks; a client clock must not.
    const today = isoDate(new Date());
    const s = await state();
    // Same id runOp gives the op's audit entry: if it is already recorded, this is a resend
    // of a change that was saved (the device lost the answer) — never apply it twice.
    const auditId = `log-${data.now}-${me.id}-${data.op}`;
    for (let attempt = 0; attempt < 6; attempt++) {
      const { db, version } = await s.readState();
      if (await alreadyApplied(db, auditId, data.now))
        return { ok: true as const, version, duplicate: true as const };
      let next: HospitalDB;
      try {
        next = runOp(db, data.op as OpName, data.args as never, {
          now: data.now,
          today,
          actor: me,
        });
      } catch (e) {
        if (e instanceof OpError) return { ok: false as const, error: e.message };
        throw e;
      }
      if (next === db) return { ok: true as const, version };
      const saved = await s.saveState(version, db, next);
      if (saved !== null) {
        try {
          await afterOp(data.op, data.args, db);
        } catch (e) {
          // The change itself is saved; only the follow-up cleanup failed.
          console.error("afterOp failed", data.op, e);
        }
        const { opResultData } = await import("./op-result");
        const result = opResultData(data.op, data.args, next);
        return { ok: true as const, version: saved, ...(result ? { data: result } : {}) };
      }
    }
    // Still busy after several tries: a temporary state — the device keeps the change and resends.
    throw new Error("timeout: hospital busy");
  });
