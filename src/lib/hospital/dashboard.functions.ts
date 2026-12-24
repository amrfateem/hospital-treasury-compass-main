import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { periodOf, isoDate } from "@/lib/hospital/format";

/** Dashboard figures for today and this month, computed where the ledger lives. */
export const getDashboard = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await requireLevel(context, "dashboard", "view");
    const { dashboardData } = await import("./dashboard.server");
    const now = new Date();
    return dashboardData(context.me, isoDate(now), periodOf(now));
  });
