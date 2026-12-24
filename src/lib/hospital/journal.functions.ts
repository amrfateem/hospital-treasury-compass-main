import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireAnyLevel, requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";

/** Lines behind one amount: the account ledger for a period and cost centre. */
export const getAccountLedger = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        account: z.string().max(20),
        from: z.string().max(10),
        to: z.string().max(10),
        costCenter: z.string().max(60).optional(),
        branch: z.string().max(60).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAnyLevel(context, ["accounting", "costCenters"], "view");
    const [{ accountLedger, buildJournal }, { dbForBranch }] = await Promise.all([
      import("./ledger"),
      import("./branches"),
    ]);
    const { db } = await board(context.me);
    const entries = buildJournal(dbForBranch(db, data.branch ?? "all"), data.to);
    const ledger = accountLedger(entries, data.account, data.from, data.to, data.costCenter);
    // A year of cash lines is a huge answer: show the newest rows, keep the totals exact.
    const CAP = 2000;
    return { ...ledger, rows: ledger.rows.slice(-CAP), totalRows: ledger.rows.length };
  });

/** One page of the journal (newest first), for the journal tab and its printed report. */
export const getJournalPage = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        from: z.string().max(10),
        to: z.string().max(10),
        branch: z.string().max(60),
        query: z.string().max(100),
        page: z.number().int().min(0).max(100000),
        perPage: z.number().int().min(10).max(10_000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "accounting", "view");
    const [{ buildJournal }, { dbForBranch }, { matches }] = await Promise.all([
      import("./ledger"),
      import("./branches"),
      import("./search"),
    ]);
    const { db } = await board(context.me);
    const entries = buildJournal(dbForBranch(db, data.branch), data.to)
      .filter((e) => e.date >= data.from && e.date <= data.to)
      .filter((e) => matches(data.query, e.number, e.description))
      .reverse();
    const perPage = data.perPage ?? 50;
    const pages = Math.max(1, Math.ceil(entries.length / perPage));
    const page = Math.min(data.page, pages - 1);
    return {
      rows: entries.slice(page * perPage, page * perPage + perPage),
      total: entries.length,
      pages,
      page,
    };
  });
