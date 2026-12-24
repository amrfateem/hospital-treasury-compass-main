import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireAnyLevel, requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";

/** Current balance of every cash box (the ledger lives on the server). */
export const getCashBalances = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await requireAnyLevel(context, ["bank", "settings"], "view");
    const { cashBalances } = await import("./petty.server");
    const { db } = await board(context.me);
    return cashBalances(db);
  });

/** How many money records the system holds (the reset panel and health checks). */
export const getDataCounts = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await requireLevel(context, "settings", "view");
    const { db } = await board(context.me);
    return { transactions: db.transactions.length, patientInvoices: db.patientInvoices.length };
  });

/** Number, patient and total of a few receipts (approval cards show only these). */
export const getInvoiceBriefs = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ ids: z.array(z.string().max(60)).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAnyLevel(context, ["review", "approvals"], "view");
    const { db } = await board(context.me);
    const wanted = new Set(data.ids);
    return db.patientInvoices
      .filter((i) => wanted.has(i.id))
      .map((i) => ({ id: i.id, number: i.number, patientName: i.patientName }));
  });

/** Whole receipts by id (re-downloading an export batch). */
export const getInvoicesByIds = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z.object({ ids: z.array(z.string().max(60)).max(5_000) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "billing", "view");
    const { db } = await board(context.me);
    const wanted = new Set(data.ids);
    return db.patientInvoices.filter((i) => wanted.has(i.id));
  });
