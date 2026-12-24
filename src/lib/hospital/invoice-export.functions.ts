import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";

/** More than this and the person narrows the range: the list must stay a list. */
const EXPORT_CAP = 5000;

const filters = z.object({
  from: z.string().max(10),
  to: z.string().max(10),
  desks: z
    .array(z.enum(["clinics", "er", "lab", "radiology", "surgery", "icu", "pharmacy", "other"]))
    .max(20),
  method: z.string().max(60),
  payer: z.string().max(60),
  status: z.enum(["all", "new", "exported"]),
  query: z.string().max(100),
});

/** The receipts matching the export filters, with the exported ones marked (capped). */
export const getInvoiceExportData = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => filters.parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "billing", "view");
    const [{ filterInvoices, exportedIds }] = await Promise.all([import("./invoice-export")]);
    const { db } = await board(context.me);
    const rows = filterInvoices(db.patientInvoices, data, exportedIds(db.invoiceExports));
    return { invoices: rows.slice(0, EXPORT_CAP), total: rows.length };
  });

/** How many receipts of each past export batch still exist (deleted ones cannot be re-downloaded). */
export const getExportCounts = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await requireLevel(context, "billing", "view");
    const { db } = await board(context.me);
    const have = new Set(db.patientInvoices.map((i) => i.id));
    const out: Record<string, number> = {};
    for (const e of db.invoiceExports) out[e.id] = e.invoiceIds.filter((id) => have.has(id)).length;
    return out;
  });

/** Receipts of one month, optionally for one payer (the e-invoice picker and claims). */ export const getInvoicesForPeriod =
  createServerFn({ method: "POST" })
    .middleware([requireAuth])
    .inputValidator((d: unknown) =>
      z.object({ period: z.string().max(7), payerId: z.string().max(60).optional() }).parse(d),
    )
    .handler(async ({ data, context }) => {
      await requireLevel(context, "eInvoicing", "view");
      const { db } = await board(context.me);
      return db.patientInvoices
        .filter((i) => i.date.startsWith(data.period))
        .filter((i) => !data.payerId || i.payer?.payerId === data.payerId)
        .sort((a, b) => b.date.localeCompare(a.date));
    });
