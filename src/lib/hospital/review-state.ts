/** Review state of one money record: unreviewed, approved, flagged, or changed since review. */
import type { HospitalDB, Transaction } from "./model";

export type ReviewState = "pending" | "approved" | "flagged" | "changed";

export function reviewState(db: Pick<HospitalDB, "reviews">, t: Transaction): ReviewState {
  const r = db.reviews[t.id];
  if (!r) return "pending";
  if (Math.abs(r.amount - t.amount) > 0.001) return "changed";
  return r.status;
}
