import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { BoxSelect, FieldRow, MethodSelect } from "@/components/hospital/kit";
import { egp, isoDate, money } from "@/lib/hospital/format";
import { refundable } from "@/lib/hospital/refunds";
import { requestRefund, useHospitalDB, type PatientInvoice } from "@/lib/hospital/store";

/** Picks the cancelled lines of a paid receipt and sends the refund for the finance manager's approval. */
export function RefundDialog({
  invoice,
  onOpenChange,
}: {
  invoice: PatientInvoice | null;
  onOpenChange: (o: boolean) => void;
}) {
  const db = useHospitalDB();
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(isoDate(new Date()));
  const [boxId, setBoxId] = useState(
    db.cashboxes.find((b) => b.kind !== "bank" && b.active)?.id ?? "main",
  );
  const [method, setMethod] = useState(db.lists.paymentMethods[0]?.id ?? "cash");
  const [error, setError] = useState("");

  useEffect(() => {
    setSelected({});
    setReason("");
    setError("");
    setDate(isoDate(new Date()));
  }, [invoice]);

  const r = useMemo(
    () => (invoice ? refundable(invoice, db.refunds) : null),
    [invoice, db.refunds],
  );
  const picked = r
    ? r.lines.map((l) => ({
        l,
        q: selected[l.index] ? l.left : 0,
      }))
    : [];
  const sum = picked.reduce((s, p) => s + p.q * p.l.unitShare, 0);
  const amount = r ? Math.min(sum, r.cashLeft) : 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice) return;
    const lines = picked.filter((p) => p.q > 0).map((p) => ({ index: p.l.index, qty: p.q }));
    if (!lines.length) return setError("اختر الخدمات المرتجعة.");
    if (!reason.trim()) return setError("اكتب سبب المرتجع.");
    if (
      requestRefund({
        invoiceId: invoice.id,
        date,
        lines,
        reason: reason.trim(),
        boxId,
        method,
      })
    ) {
      toast.success("تم رد المبلغ للمريض من الخزينة.");
      onOpenChange(false);
    }
  }

  return (
    <Dialog open={!!invoice} onOpenChange={onOpenChange}>
      <DialogContent dir="rtl" className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle className="font-display text-2xl">مرتجع للمريض</DialogTitle>
          <DialogDescription>
            إيصال <span dir="ltr">{invoice?.number}</span> — {invoice?.patientName}. اختر الخدمات
            التي أُلغيت؛ يُحسب المبلغ بما دفعه المريض فعلًا بعد الخصم ونصيب التأمين.
          </DialogDescription>
        </DialogHeader>
        {r && (
          <form onSubmit={submit} className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                يُرد المبلغ فورًا نقدًا من الخزينة المختارة.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setSelected(
                    Object.fromEntries(r.lines.filter((l) => l.left > 0).map((l) => [l.index, true])),
                  )
                }
              >
                تحديد كل الخدمات (إلغاء الإيصال)
              </Button>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-secondary/60 text-xs text-secondary-foreground">
                    <th className="px-3 py-2 text-start">الخدمة</th>
                    <th className="w-32 px-3 py-2 text-end">المتاح للرد</th>
                    <th className="w-24 px-3 py-2 text-center">اختيار</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((l) => (
                    <tr key={l.index} className="border-b last:border-0">
                      <td className="px-3 py-2 text-start">
                        {l.description}
                        {l.stockItemId && (
                          <span className="me-1 text-[11px] text-muted-foreground">
                            (يرجع للمخزن)
                          </span>
                        )}
                      </td>
                      <td className="num px-3 py-2 text-end">
                        {money(l.unitShare * l.left)}
                      </td>
                      <td className="w-24 px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          aria-label={`اختيار ${l.description}`}
                          checked={!!selected[l.index]}
                          disabled={!l.left}
                          onChange={(e) =>
                            setSelected({ ...selected, [l.index]: e.target.checked })
                          }
                          className="size-4 accent-primary align-middle"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
              <FieldRow label="التاريخ" htmlFor="rf-date">
                <Input
                  id="rf-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </FieldRow>
              <FieldRow label="سبب المرتجع" htmlFor="rf-reason">
                <Textarea
                  id="rf-reason"
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="مثال: المريض ألغى التحليل قبل سحب العينة"
                />
              </FieldRow>
              <FieldRow label="الخزينة التي ترد منها">
                <BoxSelect value={boxId} onChange={setBoxId} cashOnly label="خزينة الرد" />
              </FieldRow>
              <FieldRow label="طريقة الرد">
                <MethodSelect value={method} onChange={setMethod} label="طريقة رد المبلغ" />
              </FieldRow>
            </div>
            <div className="grid gap-2 rounded-lg border border-dashed bg-muted/60 p-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">المتاح رده من المدفوع</span>
                <span className="num shrink-0 font-semibold">{egp(r.cashLeft)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border/50 pt-2">
                <span className="font-semibold">المبلغ المرتجع للمريض</span>
                <span className="num shrink-0 text-lg font-bold text-expense">{egp(amount)}</span>
              </div>
            </div>
            {error && <p className="text-sm font-medium text-destructive">{error}</p>}
            <DialogFooter className="gap-2 sm:justify-start">
              <Button type="submit" disabled={!r.cashLeft}>
                رد المبلغ للمريض
              </Button>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                إلغاء
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
