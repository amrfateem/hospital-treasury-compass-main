/**
 * Authenticated endpoints for "حذف فترة زمنية" (owner only). The work lives in
 * `clear-period.server.ts` so it can be tested without a request.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";

const input = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function ownerOnly(role: string) {
  if (role !== "admin") throw new Error("حذف فترة متاح للمالك / مدير النظام فقط.");
}

export const previewClearPeriod = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }) => {
    ownerOnly(context.me.role);
    const { previewPeriodClear } = await import("./clear-period.server");
    return previewPeriodClear(data);
  });

export const clearPeriodRange = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }) => {
    ownerOnly(context.me.role);
    const { licenseStatus } = await import("@/lib/license/license.server");
    if (!licenseStatus().active)
      throw new Error("النسخة غير مفعّلة — أدخل رقم التفعيل من شاشة البرنامج.");
    const { applyPeriodClear } = await import("./clear-period.server");
    const result = await applyPeriodClear(context.me, data);
    return { ok: true as const, ...result };
  });
