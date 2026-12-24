import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";

/** What each open drawer should hold per payment method (the server has the movements). */
export const getShiftExpected = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z.object({ shiftIds: z.array(z.string().max(60)).max(100) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "shifts", "view");
    const { shiftExpected } = await import("./finance");
    const { db } = await board(context.me);
    const out: Record<string, Record<string, number>> = {};
    for (const id of data.shiftIds) {
      const shift = db.shifts.find((s) => s.id === id);
      if (shift) out[id] = shiftExpected(shift, db.transactions);
    }
    return out;
  });

/** Doctors' unpaid shares for one day, so the shift can be closed after paying them. */
export const getDoctorDues = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ date: z.string().max(10) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "doctors", "view");
    const [{ doctorDay }, { netOfRefunds }] = await Promise.all([
      import("./finance"),
      import("./refunds"),
    ]);
    const { db } = await board(context.me);
    const invs = db.patientInvoices.map((i) => netOfRefunds(i, db.refunds));
    return db.doctors
      .map((d) => ({
        name: d.name,
        due: doctorDay(d, invs, db.doctorPayouts, data.date, db.lists.services).due,
      }))
      .filter((x) => x.due > 0.004);
  });
