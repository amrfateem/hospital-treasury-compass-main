/**
 * Test mode endpoints ("وضع التجربة"): the server runs on a copy of the database, so nobody can
 * mistake trial entries for real ones and leaving the mode deletes them. Owner only.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/hospital/auth-middleware";

export const setTestModeNow = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: unknown) => {
    if (typeof input !== "boolean") throw new Error("Bad input");
    return input;
  })
  .handler(async ({ data, context }) => {
    if (context.me.role !== "admin") throw new Error("وضع التجربة متاح للمالك / مدير النظام فقط.");
    const { switchTestMode } = await import("./test-mode.server");
    const { isTestMode } = await import("@/lib/local/paths.server");
    await switchTestMode(data);
    return { test: isTestMode() };
  });
