import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";

/** Device id + licence state for the activation screen. Any signed-in person may see it. */
export const getLicense = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async () => {
    const { licenseStatus } = await import("./license.server");
    return licenseStatus();
  });

/** Only the owner may activate this installation. */
export const activateLicense = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { serial: string }) =>
    z.object({ serial: z.string().min(20).max(2000) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    if (context.me.role !== "admin") throw new Error("التفعيل يتم بحساب مدير المستشفى.");
    const { activate } = await import("./license.server");
    return activate(data.serial);
  });
