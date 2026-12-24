import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireAnyLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";
import { reviewState } from "./review-state";

const filters = z.object({
  period: z.string().max(10),
  state: z.enum(["all", "pending", "approved", "flagged", "changed"]),
  query: z.string().max(100),
  page: z.number().int().min(0).max(100000),
  perPage: z.number().int().min(10).max(10_000).optional(),
});

/** One page of the internal-review register: counts per state, the rows, and everything flagged. */
export const getReview = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => filters.parse(d))
  .handler(async ({ data, context }) => {
    await requireAnyLevel(context, ["review", "approvals"], "view");
    const { matches } = await import("./search");
    const { db, version } = await board(context.me);
    const inPeriod = db.transactions.filter(
      (t) => data.period === "all" || t.date.startsWith(data.period),
    );
    const counts = { pending: 0, approved: 0, flagged: 0, changed: 0 };
    for (const t of inPeriod) counts[reviewState(db, t)]++;
    const flagged = inPeriod.filter((t) => ["flagged", "changed"].includes(reviewState(db, t)));
    const rows = inPeriod
      .filter(
        (t) =>
          (data.state === "all" || reviewState(db, t) === data.state) &&
          matches(data.query, t.description, t.receiptId, t.by),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const perPage = data.perPage ?? 50;
    const pages = Math.max(1, Math.ceil(rows.length / perPage));
    const page = Math.min(data.page, pages - 1);
    return {
      counts,
      rows: rows.slice(page * perPage, page * perPage + perPage),
      flagged,
      total: rows.length,
      pages,
      page,
      version,
    };
  });
