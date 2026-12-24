import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";

/** Matching count and remaining difference for each statement of one bank (the list column). */
export const getStatementSummaries = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ boxId: z.string().max(60) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "bank", "view");
    const [{ bookFor, usedOnOtherStatements }, { reconciliation }] = await Promise.all([
      import("./ops"),
      import("./bank"),
    ]);
    const { db } = await board(context.me);
    const book = bookFor(db, data.boxId);
    const out: Record<string, { matchedCount: number; difference: number }> = {};
    for (const s of db.bankStatements.filter((x) => x.boxId === data.boxId)) {
      const r = reconciliation(s, book, usedOnOtherStatements(db, s));
      out[s.id] = { matchedCount: r.matchedCount, difference: r.difference };
    }
    return out;
  });

export const getBankBook = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ boxId: z.string().max(60), adjustmentIds: z.array(z.string().max(60)).max(500) })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "bank", "view");
    const [{ bookFor }, { cashBalances }] = await Promise.all([
      import("./ops"),
      import("./petty.server"),
    ]);
    const { db } = await board(context.me);
    const wanted = new Set(data.adjustmentIds);
    return {
      book: bookFor(db, data.boxId),
      adjustments: db.transactions
        .filter((t) => wanted.has(t.id))
        .map((t) => ({ id: t.id, receiptId: t.receiptId })),
      balances: cashBalances(db),
    };
  });
