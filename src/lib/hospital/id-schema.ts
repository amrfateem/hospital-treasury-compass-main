import { z } from "zod";

/**
 * Record id for server functions. Native records are UUIDs, but imported patients and their
 * visits keep the old system's ids (`legacy-37022`), so a UUID check would refuse those files.
 */
export const textId = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9_-]+$/, "معرّف غير صحيح");
