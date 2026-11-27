import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { board } from "@/lib/hospital/board.server";

const filters = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  department: z.string().max(60).optional(),
  source: z.string().max(60).optional(),
  box: z.string().max(60).optional(),
});

/** Payment report for a period and its filters, built where the ledger lives. */
export const getPaymentsReport = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => filters.parse(d))
  .handler(async ({ data, context }) => {
    const [{ paymentsReport }, { TX_SOURCE_LABELS }] = await Promise.all([
      import("@/lib/hospital/reports"),
      import("@/lib/hospital/model"),
    ]);
    const { db } = await board(context.me);
    const sources = [
      ...new Set(
        db.transactions
          .filter((x) => x.kind === "out" && x.source !== "shift")
          .map((x) => x.source),
      ),
    ];
    return {
      report: paymentsReport(db, {
        from: data.from,
        to: data.to,
        department: data.department ?? "all",
        source: data.source ?? "all",
        box: data.box ?? "all",
      }),
      sources: sources.map((s) => ({ id: s, label: TX_SOURCE_LABELS[s] ?? s })),
    };
  });

/** Monthly and annual closing for the chosen period, computed from the server's ledger. */
export const getClosing = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ period: z.string().max(10), year: z.number().int().min(2000).max(2100) }).parse(d))
  .handler(async ({ data, context }) => {
    const [{ monthlyClosing, annualClosing }, { sortDepartments }] = await Promise.all([
      import("./finance"),
      import("./constants"),
    ]);
    const { db } = await board(context.me);
    const order = sortDepartments(db.departments).map((d) => d.id);
    return {
      monthly: monthlyClosing(db.transactions, data.period, order),
      annual: annualClosing(db.transactions, data.year, order),
    };
  });
