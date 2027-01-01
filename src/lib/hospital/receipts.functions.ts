import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { textId } from "@/lib/hospital/id-schema";
import { isoDate } from "@/lib/hospital/format";

async function viewed(me: Parameters<(typeof import("./ops"))["viewFor"]>[1]) {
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
    await requireLevel(context, "insurance", "view");
    const { insuredInvoices } = await import("./receipts.server");
    return insuredInvoices(await viewed(context.me));
  });

/** Credit accounts with balances and this month's collections. */
export const getReceivables = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await requireLevel(context, "receivables", "view");
    const { receivablesBoard } = await import("./receipts.server");
    return receivablesBoard(await viewed(context.me), isoDate(new Date()));
  });

/** One account's statement, schedule and collections. */
export const getCreditAccount = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ id: textId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "receivables", "view");
    const { creditAccountDetail } = await import("./receipts.server");
    return creditAccountDetail(await viewed(context.me), data.id, isoDate(new Date()));
  });

/** Admissions with their live bill, deposits and final invoice. */
export const getAdmissions = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await requireLevel(context, "billing", "view");
    const { admissionRows } = await import("./receipts.server");
    return admissionRows(await viewed(context.me), isoDate(new Date()));
  });

/** One admission's account. */
export const getAdmission = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ id: textId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "billing", "view");
    const { admissionDetail } = await import("./receipts.server");
    return admissionDetail(await viewed(context.me), data.id, isoDate(new Date()));
  });

/** One page of the receipts register (grouped by day, with the desk cards and what patients owe). */
export const getReceipts = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        period: z.string().max(10),
        desk: z.string().max(30),
        show: z.enum(["all", "today", "rest"]),
        query: z.string().max(100),
        page: z.number().int().min(0).max(100000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "billing", "view");
    const { receiptsRegister } = await import("./receipts.server");
    const { dayPages } = await import("./paging");
    const { rangeInvoices } = await import("./money-read.server");
    const { readState } = await import("./state.server");
    const { db } = await readState();
    const today = isoDate(new Date());
    const scoped =
      data.period === "all" ? undefined : rangeInvoices(`${data.period}-01`, `${data.period}-31`);
    const register = receiptsRegister(db, data, today, scoped);
    const pagesArr = dayPages(register.days);
    const page = Math.min(data.page, pagesArr.length - 1);
    return {
      days: pagesArr[page] ?? [],
      totals: register.totals,
      deskStats: register.deskStats,
      owedNow: register.owedNow,
      total: register.days.reduce(
        (s, d) => s + d.items.filter((r) => !r.inv.cancelledAt).length,
        0,
      ),
      pages: pagesArr.length,
      page,
    };
  });

/** Deposits and receipt of one admission (its account sheet). */
export const getAdmissionAccount = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: textId, invoiceId: z.string().max(60).optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "billing", "view");
    const board = await viewed(context.me);
    return {
      deposits: board.transactions.filter((t) => t.source === "deposit" && t.ref === data.id),
      invoice: data.invoiceId
        ? (board.patientInvoices.find((i) => i.id === data.invoiceId) ?? null)
        : null,
    };
  });
