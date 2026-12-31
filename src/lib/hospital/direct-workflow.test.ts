import { describe, expect, it } from "vitest";
import { DEFAULT_SERVICES } from "./catalog";
import { LAB_PDF_SERVICES } from "./lab-price-list";
import { emptyDB, type Actor } from "./model";
import { runOp, type OpCtx } from "./ops";

const owner: Actor = { id: "u-admin", name: "المدير", role: "admin" };
const ctx = (now = 1_000): OpCtx => ({ now, today: "2026-11-14", actor: owner });

describe("direct refunds and imported lab price list", () => {
  it("refunds a paid receipt directly from the chosen treasury without approval", () => {
    let db = runOp(
      emptyDB(),
      "savePatientInvoice",
      {
        id: "i1",
        input: {
          date: "2026-11-14",
          patientName: "مريض",
          department: "lab",
          items: [{ description: "تحليل", qty: 1, unitPrice: 100, kind: "procedure" }],
          discount: 0,
          paymentMethod: "cash",
        },
      },
      ctx(),
    );
    db = runOp(
      db,
      "requestRefund",
      {
        id: "r1",
        input: {
          invoiceId: "i1",
          date: "2026-11-14",
          lines: [{ index: 0, qty: 1 }],
          reason: "إلغاء",
          boxId: "main",
          method: "cash",
        },
      },
      ctx(2_000),
    );
    expect(db.refunds[0]!.status).toBe("paid");
    expect(db.transactions.find((t) => t.source === "refund")!.amount).toBe(100);
  });

  it("includes all 180 lab tests from the client price list", () => {
    expect(LAB_PDF_SERVICES).toHaveLength(180);
    expect(DEFAULT_SERVICES.filter((s) => s.id.startsWith("lab-pdf-"))).toHaveLength(180);
  });
});
