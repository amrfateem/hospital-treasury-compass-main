import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { textId } from "@/lib/hospital/id-schema";
import { isoDate } from "@/lib/hospital/format";

async function viewed(me: Parameters<typeof import("./ops")["viewFor"]>[1]) {
  const [{ readState }, { viewFor }] = await Promise.all([
    import("./state.server"),
    import("./ops"),
  ]);
  const { db } = await readState();
  return viewFor(db, me);
}

/** Invoices an insurer owes a share on. */
export const getInsuredInvoices = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { insuredInvoices } = await import("./receipts.server");
    return insuredInvoices(await viewed(context.me));
  });

/** Credit accounts with balances and this month's collections. */
export const getReceivables = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { receivablesBoard } = await import("./receipts.server");
    return receivablesBoard(await viewed(context.me), isoDate(new Date()));
  });

/** One account's statement, schedule and collections. */
export const getCreditAccount = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ id: textId }).parse(d))
  .handler(async ({ data, context }) => {
    const { creditAccountDetail } = await import("./receipts.server");
    return creditAccountDetail(await viewed(context.me), data.id, isoDate(new Date()));
  });

/** Admissions with their live bill, deposits and final invoice. */
export const getAdmissions = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { admissionRows } = await import("./receipts.server");
    return admissionRows(await viewed(context.me), isoDate(new Date()));
  });

/** One admission's account. */
export const getAdmission = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ id: textId }).parse(d))
  .handler(async ({ data, context }) => {
    const { admissionDetail } = await import("./receipts.server");
    return admissionDetail(await viewed(context.me), data.id, isoDate(new Date()));
  });
