import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";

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
    const [{ readState }, { viewFor }, { paymentsReport }, { TX_SOURCE_LABELS }] = await Promise.all([
      import("@/lib/hospital/state.server"),
      import("@/lib/hospital/ops"),
      import("@/lib/hospital/reports"),
      import("@/lib/hospital/model"),
    ]);
    const { db: full } = await readState();
    const db = viewFor(full, context.me);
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
