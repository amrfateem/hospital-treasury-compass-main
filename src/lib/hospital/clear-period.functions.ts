/**
 * Authenticated endpoints for "حذف فترة زمنية" (owner only). The work lives in
 * `clear-period.server.ts` so it can be tested without a request.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  });
const input = z
  .object({ from: day, to: day })
  .refine((r) => r.from <= r.to, { message: "تاريخ البداية بعد تاريخ النهاية." });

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
