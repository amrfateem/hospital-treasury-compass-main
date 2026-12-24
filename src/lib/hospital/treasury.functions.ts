import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { periodOf } from "@/lib/hospital/format";
import { board } from "@/lib/hospital/board.server";

const filters = z.object({
  period: z.string().max(10),
  dept: z.string().max(60),
  kind: z.enum(["all", "in", "out"]),
  query: z.string().max(100),
  scope: z.string().max(60),
  page: z.number().int().min(0).max(100000),
  perPage: z.number().int().min(10).max(10_000).optional(),
});

/** Page changes reuse the ledger built for the same filters and version (a month is ~2k rows). */
let ledgerCache: {
  key: string;
  ledger: Awaited<ReturnType<(typeof import("./treasury.server"))["treasuryLedger"]>>;
} | null = null;
const CACHE_ROWS = 25_000;

/** One page of the treasury ledger, with the opening and the period totals. */
export const getTreasury = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => filters.parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "treasury", "view");
    const { treasuryLedger } = await import("./treasury.server");
    const { db, version } = await board(context.me);
    const key = `${context.me.id}|${version}|${data.period}|${data.dept}|${data.kind}|${data.query}|${data.scope}`;
    let ledger = ledgerCache?.key === key ? ledgerCache.ledger : null;
    if (!ledger) {
      const boxName = (id: string) => db.cashboxes.find((b) => b.id === id)?.name ?? "الخزينة";
      ledger = treasuryLedger(
        db,
        {
          period: data.period,
          dept: data.dept,
          kind: data.kind,
          query: data.query,
          scope: data.scope,
        },
        boxName,
        periodOf(new Date()),
      );
      ledgerCache = ledger.rows.length <= CACHE_ROWS ? { key, ledger } : null;
    }
    const perPage = data.perPage ?? 50;
    const pages = Math.max(1, Math.ceil(ledger.rows.length / perPage));
    const page = Math.min(data.page, pages - 1);
    return {
      rows: ledger.rows.slice(page * perPage, page * perPage + perPage),
      opening: ledger.opening,
      totalIn: ledger.totalIn,
      totalOut: ledger.totalOut,
      total: ledger.rows.length,
      pages,
      page,
      periods: ledger.periods,
    };
  });

/** Balance, movement and collectors of one box for a range, plus today and the ICU balance. */
export const getBoxSummary = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        boxId: z.string().max(60),
        from: z.string().max(10),
        to: z.string().max(10),
        today: z.string().max(10),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "treasury", "view");
    const [{ boxTreasurySummary }, { ICU_BOX_ID }] = await Promise.all([
      import("./treasury-summary"),
      import("./model"),
    ]);
    const { db } = await board(context.me);
    return {
      summary: boxTreasurySummary(db, { from: data.from, to: data.to }, data.boxId),
      today: boxTreasurySummary(db, { from: data.today, to: data.today }, data.boxId),
      icuBalance: boxTreasurySummary(db, { from: "0000-01-01", to: "9999-12-31" }, ICU_BOX_ID)
        .balance,
    };
  });
