import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { periodOf } from "@/lib/hospital/format";

const filters = z.object({
  period: z.string().max(10),
  dept: z.string().max(60),
  kind: z.enum(["all", "in", "out"]),
  query: z.string().max(100),
  scope: z.string().max(60),
  page: z.number().int().min(0).max(100000),
  perPage: z.number().int().min(10).max(500).optional(),
  all: z.boolean().optional(),
});

async function board(me: Parameters<typeof import("./ops")["viewFor"]>[1]) {
  const [{ readState }, { viewFor }] = await Promise.all([import("./state.server"), import("./ops")]);
  const { db: full } = await readState();
  return viewFor(full, me);
}

/** One page of the treasury ledger (or every row for a printed report). */
export const getTreasury = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => filters.parse(d))
  .handler(async ({ data, context }) => {
    const { treasuryLedger } = await import("./treasury.server");
    const db = await board(context.me);
    const boxName = (id: string) => db.cashboxes.find((b) => b.id === id)?.name ?? "الخزينة";
    const ledger = treasuryLedger(
      db,
      { period: data.period, dept: data.dept, kind: data.kind, query: data.query, scope: data.scope },
      boxName,
      periodOf(new Date()),
    );
    const perPage = data.perPage ?? 50;
    const pages = Math.max(1, Math.ceil(ledger.rows.length / perPage));
    const page = Math.min(data.page, pages - 1);
    return {
      rows: data.all ? ledger.rows : ledger.rows.slice(page * perPage, page * perPage + perPage),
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
    z.object({ boxId: z.string().max(60), from: z.string().max(10), to: z.string().max(10), today: z.string().max(10) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const [{ boxTreasurySummary }, { ICU_BOX_ID }] = await Promise.all([
      import("./treasury-summary"),
      import("./model"),
    ]);
    const db = await board(context.me);
    return {
      summary: boxTreasurySummary(db, { from: data.from, to: data.to }, data.boxId),
      today: boxTreasurySummary(db, { from: data.today, to: data.today }, data.boxId),
      icuBalance: boxTreasurySummary(db, { from: "0000-01-01", to: "9999-12-31" }, ICU_BOX_ID).balance,
    };
  });
