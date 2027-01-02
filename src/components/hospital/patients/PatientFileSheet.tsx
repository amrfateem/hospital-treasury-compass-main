import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isDeskRole } from "@/lib/hospital/permissions";
import {
  CalendarDays,
  FileText,
  HandCoins,
  Loader2,
  Pencil,
  ReceiptText,
  Trash2,
  Upload,
  UserRound,
  Wallet,
} from "lucide-react";
import { useRef, useState } from "react";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  BoxSelect,
  DeptSelect,
  FieldRow,
  MethodSelect,
  Pager,
  usePaged,
} from "@/components/hospital/kit";
import { DeptBadge, StatCard } from "@/components/hospital/ui";
import { layoutOf, printThermalHtml, useReceiptPrinter } from "@/lib/hospital/receipt-printer";
import { thermalPaymentHtml } from "@/lib/hospital/thermal-receipt";
import { findDepartment } from "@/lib/hospital/constants";
import { listFiles } from "@/lib/hospital/files.functions";
import { invoiceAmounts } from "@/lib/hospital/finance";
import { dateLabel, egp, int, isoDate, money } from "@/lib/hospital/format";
import { ageOn } from "@/lib/hospital/national-id";
import {
  collectPatientRemaining,
  flushPending,
  requestPatientDelete,
  useCan,
  useHospitalDB,
  useHospitalSession,
  type PatientInvoice,
} from "@/lib/hospital/store";
import { ACCEPTED_FILES, errorText, uploadPrivateFile } from "@/lib/hospital/upload";
import {
  getPatientFile,
  getPatientReceipts,
  savePatientDepartment,
} from "@/lib/medical/medical.functions";
import { getLegacyPatientHistory } from "@/lib/legacy/legacy.functions";
import { LEGACY_LABEL } from "@/lib/legacy/labels";
import type { Patient } from "@/lib/medical/model";
import { getPatientMoney } from "@/lib/medical/patient-money.functions";
import type { PatientMoney } from "@/lib/hospital/patient-money";

import { cn } from "@/lib/utils";

export const patientMoneyKey = ["patient-money"] as const;

export function PatientFileSheet({
  patientId,
  onOpenChange,
  onEdit,
}: {
  patientId: string | null;
  onOpenChange: (o: boolean) => void;
  onEdit: (p: Patient) => void;
}) {
  return (
    <Sheet open={!!patientId} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        dir="rtl"
        className="w-full overflow-y-auto border-s border-border/70 bg-background sm:max-w-3xl"
      >
        {patientId && (
          <PatientFile id={patientId} onEdit={onEdit} onClose={() => onOpenChange(false)} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function PatientFile({
  id,
  onEdit,
  onClose,
}: {
  id: string;
  onEdit: (p: Patient) => void;
  onClose: () => void;
}) {
  const db = useHospitalDB();
  const { version } = useHospitalSession();
  const qc = useQueryClient();
  const canEdit = useCan("patients", "edit");
  const canAdd = useCan("patients", "add");
  const canSetDepartment = canAdd;
  const canCollect = useCan("billing", "add");
  const file = useQuery({
    queryKey: ["patient-file", id, version],
    queryFn: () =>
      getPatientFile({ data: { id } }),
  });
  const legacy = useQuery({
    queryKey: ["patient-legacy", id],
    queryFn: () =>
      getLegacyPatientHistory({ data: { patientId: id } }),
    enabled: id.startsWith("legacy-"),
  });
  const moneyQ = useQuery({
    queryKey: [...patientMoneyKey, version, id],
    queryFn: () =>
      getPatientMoney({ data: { ids: [id] } }),
  });
  const files = useQuery({
    queryKey: ["files", "patient", id],
    queryFn: () =>
      listFiles({ data: { ownerKind: "patient", ownerId: id } }),
  });
  const [collecting, setCollecting] = useState<{
    invoice: PatientInvoice;
    remaining: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const p = file.data?.patient;
  const m = moneyQ.data?.[id];
  const receiptsQ = useQuery({
    queryKey: ["patient-receipts", id, version],
    queryFn: () =>
      getPatientReceipts({ data: { patientId: id } }),
  });
  const receipts = receiptsQ.data?.invoices ?? [];
  const receiptRemaining = receiptsQ.data?.remaining ?? {};
  // One patient can hold thousands of receipts; the tab renders one page at a time.
  const pagedReceipts = usePaged(receipts, id);
  const pendingDelete = db.patientDeleteRequests.find(
    (r) => r.patientId === id && r.status === "pending",
  );
  const rejected = db.patientDeleteRequests
    .filter((r) => r.patientId === id && r.status === "rejected")
    .at(-1);

  if (file.isLoading)
    return (
      <p className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> جارٍ فتح الملف...
      </p>
    );
  if (!p)
    return (
      <p className="p-8 text-sm text-destructive">{errorText(file.error, "تعذّر فتح الملف.")}</p>
    );

  async function upload(f: File) {
    setUploading(true);
    try {
      await uploadPrivateFile({
        ownerKind: "patient",
        ownerId: id,
        kind: "attachment",
        file: f,
        fileName: f.name,
      });
      toast.success("تم إرفاق الملف.");
      void qc.invalidateQueries({ queryKey: ["files", "patient", id] });
    } catch (e) {
      toast.error(errorText(e, "تعذّر رفع الملف."));
    } finally {
      setUploading(false);
    }
  }

  const patient = p;
  const deptName = patient.department
    ? findDepartment(db.departments, patient.department).name
    : "بدون قسم";
  async function changeDepartment(v: string) {
    if (!canSetDepartment) return;
    try {
      const dept = v === "all" ? null : v;
      await (savePatientDepartment({ data: { id: patient.id, department: dept } }));
      toast.success("تم تحديث قسم المريض.");
      void qc.invalidateQueries({ queryKey: ["patient-file", id] });
      void qc.invalidateQueries({ queryKey: ["patients"] });
      void qc.invalidateQueries({ queryKey: patientMoneyKey });
    } catch (e) {
      toast.error(errorText(e, "تعذّر حفظ القسم."));
    }
  }

  const info: [string, string][] = [
    ["رقم الملف", p.mrn],
    ["الرقم القومي", p.nationalId || "—"],
    ["التليفون", p.phone || "—"],
    [
      "السن",
      p.birthDate
        ? `${ageOn(p.birthDate, isoDate(new Date()))} سنة (${dateLabel(p.birthDate)})`
        : "—",
    ],
    ["النوع", p.gender === "male" ? "ذكر" : p.gender === "female" ? "أنثى" : "—"],
    ["فصيلة الدم", p.bloodType || "—"],
    ["العنوان", p.address || "—"],
    ["حساسية", p.allergies || "—"],
    ["أمراض مزمنة", p.chronicConditions || "—"],
    ["للطوارئ", p.emergencyContact || "—"],
  ];

  return (
    <>
      <SheetHeader className="border-b border-border/70 pb-5 text-right sm:text-right">
        <div className="flex items-start gap-3">
          <span className="stat-icon size-11 shrink-0 text-primary" aria-hidden="true">
            <UserRound className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <SheetTitle className="break-normal font-display text-2xl leading-tight">
              {p.fullName}
            </SheetTitle>
            <SheetDescription className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span
                dir="ltr"
                className="num inline-flex items-center rounded-full bg-muted px-2.5 py-1 font-mono text-[11px] font-semibold text-foreground"
              >
                {p.mrn}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
                مفتوح منذ {dateLabel(p.createdAt.slice(0, 10))}
              </span>
              <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
                {deptName}
              </span>
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>
      <div className="mt-4 grid gap-3 px-4 sm:grid-cols-3">
        <StatCard
          label="إجمالي المطلوب منه"
          value={m ? egp(m.billed) : "…"}
          hint={m ? `${int(m.receipts)} إيصال` : undefined}
          icon={ReceiptText}
          tone="primary"
        />
        <StatCard
          label="المدفوع"
          value={m ? egp(m.paidAtDesk + m.collected) : "…"}
          icon={Wallet}
          tone="income"
        />
        <StatCard
          label="المتبقي عليه"
          value={m ? egp(m.remaining) : "…"}
          icon={HandCoins}
          tone={m && m.remaining > 0 ? "expense" : "default"}
        />
      </div>
      <div className="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card/70 p-3">
        {canSetDepartment ? (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <span className="shrink-0 text-xs font-medium text-muted-foreground">القسم</span>
            <DeptSelect
              value={p.department ?? "all"}
              onChange={(v) => void changeDepartment(v)}
              allowAll
              label="قسم المريض"
              allLabel="بدون قسم"
              className="w-48 max-w-full"
            />
          </div>
        ) : (
          <span className="text-xs font-medium text-muted-foreground">القسم: {deptName}</span>
        )}
        {m && m.remaining > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-expense/10 px-3 py-1 text-xs font-bold text-expense">
            <HandCoins className="size-3.5" aria-hidden="true" />
            المتبقي: {egp(m.remaining)}
          </span>
        )}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {canEdit && (
            <Button size="sm" variant="outline" onClick={() => onEdit(p)}>
              <Pencil /> تعديل البيانات
            </Button>
          )}
          {canAdd && !pendingDelete && (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              onClick={() => setDeleting(true)}
            >
              <Trash2 /> حذف الملف
            </Button>
          )}
        </div>
      </div>
      {pendingDelete && (
        <p className="mx-4 mt-3 rounded-md border border-dashed border-destructive/50 bg-destructive/5 px-3 py-2 text-sm">
          طلب حذف هذا الملف بانتظار اعتماد المدير المالي (طلبه {pendingDelete.requestedBy}:{" "}
          {pendingDelete.reason}).
        </p>
      )}
      {!pendingDelete && rejected && (
        <p className="mx-4 mt-3 text-xs text-muted-foreground">
          رفض {rejected.decidedBy} آخر طلب حذف لهذا الملف.
        </p>
      )}

      <Tabs defaultValue="receipts" dir="rtl" className="px-4 pt-4 pb-6">
        <TabsList className="mb-4 h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl bg-muted/70 p-1">
          <TabsTrigger value="receipts" className="gap-1.5 px-3 py-1.5 text-xs sm:text-sm">
            <ReceiptText className="size-3.5" aria-hidden="true" />
            الإيصالات ({int(receipts.length)})
          </TabsTrigger>
          <TabsTrigger value="info" className="px-3 py-1.5 text-xs sm:text-sm">
            البيانات
          </TabsTrigger>
          <TabsTrigger value="visits" className="px-3 py-1.5 text-xs sm:text-sm">
            الزيارات ({int(file.data?.visits.length ?? 0)})
          </TabsTrigger>
          <TabsTrigger value="files" className="px-3 py-1.5 text-xs sm:text-sm">
            المرفقات
          </TabsTrigger>
          {id.startsWith("legacy-") && (
            <TabsTrigger value="legacy" className="px-3 py-1.5 text-xs sm:text-sm">
              السيستم القديم ({int(legacy.data?.length ?? 0)})
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="receipts" className="mt-0">
          {receipts.length ? (
            <>
              <ul className="grid gap-3">
                {pagedReceipts.rows.map((inv) => {
                  const a = invoiceAmounts(inv);
                  const own = inv.credit?.accountId.startsWith("pt-") ? a.credit : 0;
                  const left = own > 0 ? (receiptRemaining[inv.id] ?? own) : 0;
                  const services = inv.items.map((it) => it.description);
                  return (
                    <li key={inv.id} className="ledger-card min-w-0 p-4 transition-colors hover:border-primary/30">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <span
                            className="stat-icon shrink-0 text-primary"
                            aria-hidden="true"
                          >
                            <ReceiptText className="size-4.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                dir="ltr"
                                className="num rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground"
                              >
                                {inv.number}
                              </span>
                              <DeptBadge id={inv.department} />
                            </div>
                            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
                              <span>{dateLabel(inv.date)}</span>
                            </p>
                            {services.length > 0 && (
                              <p className="mt-2 break-normal text-sm leading-6">{services.join("، ")}</p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-2 border-t border-border/60 pt-3 text-left sm:min-w-44 sm:border-s sm:border-t-0 sm:ps-4 sm:pt-0">
                          <div>
                            <span className="num block font-display text-lg font-bold leading-none">
                              {money(a.patientShare)}
                            </span>
                            <span className="mt-1 block text-[11px] font-medium text-muted-foreground">
                              إجمالي الإيصال
                            </span>
                          </div>
                          {own > 0 ? (
                            left > 0.001 ? (
                              <>
                                <span className="num inline-flex items-center rounded-full bg-expense/10 px-2.5 py-1 text-xs font-bold text-expense">
                                  متبقي {money(left)}
                                  {left < own - 0.005 ? ` من ${money(own)}` : ""}
                                </span>
                                {canCollect && (
                                  <Button
                                    size="sm"
                                    className="gap-1.5"
                                    onClick={() => setCollecting({ invoice: inv, remaining: left })}
                                  >
                                    <HandCoins className="size-4" /> سداد الباقي
                                  </Button>
                                )}
                              </>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-income/10 px-2.5 py-1 text-xs font-semibold text-income">
                                سُدِّد المتبقي
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-income/10 px-2.5 py-1 text-xs font-semibold text-income">
                              مدفوع
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <Pager
                page={pagedReceipts.page}
                pages={pagedReceipts.pages}
                total={pagedReceipts.total}
                setPage={pagedReceipts.setPage}
              />
            </>
          ) : (
            <div className="ledger-card flex flex-col items-center gap-2 p-10 text-center">
              <ReceiptText className="size-7 text-muted-foreground/60" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">لا توجد إيصالات مربوطة بهذا الملف بعد.</p>
            </div>
          )}
          {m && m.collected > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              حُصِّل من المتبقي لاحقًا: {egp(m.collected)}
            </p>
          )}
        </TabsContent>
        <TabsContent value="info" className="mt-0">
          <dl className="grid gap-3 sm:grid-cols-2">
            {info.map(([k, v]) => (
              <div key={k} className="min-w-0 rounded-xl border bg-card p-3">
                <dt className="text-[11px] font-medium text-muted-foreground">{k}</dt>
                <dd
                  className={cn(
                    "mt-1 break-normal text-sm font-semibold",
                    (k === "رقم الملف" || k === "الرقم القومي") && "num",
                  )}
                >
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          {p.notes && (
            <div className="mt-4 rounded-xl border bg-muted/40 p-4 text-sm">
              <p className="mb-1 text-[11px] font-semibold text-muted-foreground">ملاحظات</p>
              <p className="whitespace-pre-wrap break-normal">{p.notes}</p>
            </div>
          )}
        </TabsContent>
        <TabsContent value="visits" className="mt-0">
          {file.data?.visits.length ? (
            <ul className="grid gap-3 text-sm">
              {file.data.visits.map((v) => (
                <li key={v.id} className="ledger-card flex items-start gap-3 p-4">
                  <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{dateLabel(v.visitDate)}</span>
                      <DeptBadge id={v.department} />
                    </p>
                    {v.diagnosis && (
                      <p className="mt-1.5 break-normal text-xs leading-5 text-muted-foreground">
                        التشخيص: {v.diagnosis}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="ledger-card flex flex-col items-center gap-2 p-10 text-center">
              <CalendarDays className="size-7 text-muted-foreground/60" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">لا توجد زيارات مسجلة.</p>
            </div>
          )}
        </TabsContent>
        <TabsContent value="legacy" className="mt-0">
          {legacy.data?.length ? (
            <ul className="ledger-card divide-y text-sm">
              {legacy.data.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 px-3 py-2.5">
                  <span>
                    <span className="font-semibold">{LEGACY_LABEL[r.kind] ?? r.kind}</span> —{" "}
                    {r.title || "—"}
                    {r.at && <span className="block text-xs text-muted-foreground">{r.at}</span>}
                  </span>
                  <span className="text-end tabular-nums">
                    {money(r.amount)}
                    {r.paid !== null && r.paid !== r.amount && (
                      <span className="block text-xs text-muted-foreground">
                        مدفوع {money(r.paid)}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ledger-card p-6 text-center text-sm text-muted-foreground">
              {legacy.isLoading ? "جاري التحميل…" : "لا توجد سجلات من السيستم القديم."}
            </p>
          )}
        </TabsContent>
        <TabsContent value="files" className="mt-0">
          <div className="grid gap-4">
            {canAdd && (
              <>
                <input
                  ref={input}
                  type="file"
                  accept={ACCEPTED_FILES}
                  className="hidden"
                  aria-label="إرفاق ملف للمريض"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void upload(f);
                  }}
                />
                <Button
                  variant="outline"
                  className="justify-self-start"
                  disabled={uploading}
                  onClick={() => input.current?.click()}
                >
                  {uploading ? <Loader2 className="animate-spin" /> : <Upload />} إرفاق (بطاقة،
                  تحاليل، أشعة ...)
                </Button>
              </>
            )}
            {(files.data ?? []).length > 0 && (
              <ul className="grid gap-2">
                {(files.data ?? []).map((f) => (
                  <li key={f.id}>
                    <a
                      href={f.url ?? "#"}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-sm text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                    >
                      <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span className="min-w-0 flex-1 break-normal">{f.fileName || "مرفق"}</span>
                      <span className="num shrink-0 text-[11px] text-muted-foreground">
                        {dateLabel(f.createdAt.slice(0, 10))}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {!files.isLoading && !files.data?.length && (
              <div className="ledger-card flex flex-col items-center gap-2 p-10 text-center">
                <FileText className="size-7 text-muted-foreground/60" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">لا توجد مرفقات.</p>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <CollectDialog
        open={!!collecting}
        onClose={() => setCollecting(null)}
        patient={p}
        invoice={collecting?.invoice ?? null}
        remaining={collecting?.remaining ?? 0}
        onDone={() => {
          void qc.invalidateQueries({ queryKey: patientMoneyKey });
          void qc.invalidateQueries({ queryKey: ["patient-receipts", id] });
        }}
      />
      <DeleteRequestDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        patient={p}
        onRequested={onClose}
      />
    </>
  );
}

export function CollectDialog({
  open,
  onClose,
  patient,
  invoice,
  remaining,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  patient: { id: string; fullName: string; mrn?: string | null; phone?: string | null };
  invoice: PatientInvoice | null;
  remaining: number;
  onDone: () => void;
}) {
  const { me } = useHospitalSession();
  const db = useHospitalDB();
  const [printer] = useReceiptPrinter();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState(db.lists.paymentMethods[0]?.id ?? "cash");
  const [boxId, setBoxId] = useState(
    db.cashboxes.find((b) => b.id === me?.boxId)?.id ??
      db.cashboxes.find((b) => b.kind !== "bank")?.id ??
      "main",
  );
  const desk = isDeskRole(me?.role);
  const boxName = db.cashboxes.find((b) => b.id === boxId)?.name ?? boxId;
  const invoiceInfo = invoice ? invoiceAmounts(invoice) : null;

  function printVoucher(info: Parameters<typeof thermalPaymentHtml>[1]) {
    const html = thermalPaymentHtml(db, info, {
      ...layoutOf(printer),
      copies: printer.copies,
      printedAt: Date.now(),
    });
    void printThermalHtml(html, printer).catch((e) => {
      console.error(e);
      toast.error("تعذّر فتح نافذة الطباعة — السداد مسجّل بالفعل.");
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice) return;
    const n = Number(amount || remaining);
    if (!(n > 0)) {
      toast.error("اكتب مبلغ السداد.");
      return;
    }
    const date = isoDate(new Date());
    const collected = await collectPatientRemaining({
      patientId: patient.id,
      invoiceId: invoice.id,
      date,
      amount: n,
      method,
      boxId,
    });
    if (!collected) return;
    const remainingAfter = Math.max(0, remaining - n);
    const methodName = db.lists.paymentMethods.find((m) => m.id === method)?.name ?? method;
    const whatFor = invoice.items.map((it) => it.description).join("، ");
    const totalInvoice = invoiceInfo?.patientShare ?? Math.max(0, remaining + n);
    const paidBefore = Math.max(0, totalInvoice - remaining);
    const voucher = {
      number: collected.transaction?.receiptId,
      patientName: patient.fullName,
      mrn: patient.mrn ?? undefined,
      phone: patient.phone ?? undefined,
      amount: n,
      total: totalInvoice,
      paidBefore,
      remainingAfter,
      whatFor: whatFor || "رصيد متبقي على حساب المريض",
      methodName,
      boxName,
      date,
      createdAt: collected.transaction?.createdAt ?? Date.now(),
      by: me?.name ?? "",
    };
    toast.success(`تم سداد ${egp(n)} من ${patient.fullName} في ${boxName}.`, {
      action: { label: "طباعة الإيصال", onClick: () => printVoucher(voucher) },
    });
    onDone();
    setAmount("");
    onClose();
    if (printer.autoPrint) printVoucher(voucher);
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="sm:max-w-lg">
        <DialogHeader className="text-right sm:text-right">
          <div className="flex items-start gap-3">
            <span className="stat-icon shrink-0 text-primary" aria-hidden="true">
              <HandCoins className="size-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="font-display text-xl">سداد متبقي الإيصال</DialogTitle>
              <DialogDescription className="mt-1">
                يُضاف المبلغ لإيرادات اليوم ويُطبع إيصال بالسداد على طابعة الإيصالات.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="grid gap-3 rounded-xl border bg-muted/35 p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="break-normal text-sm font-semibold">{patient.fullName}</p>
              <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                {invoice && (
                  <span
                    dir="ltr"
                    className="num rounded-md bg-background px-1.5 py-0.5 font-mono font-semibold text-foreground"
                  >
                    {invoice.number}
                  </span>
                )}
                {patient.mrn && <span className="num">ملف {patient.mrn}</span>}
              </p>
            </div>
            <div className="shrink-0 text-left">
              <p className="text-[11px] font-medium text-muted-foreground">المتبقي على الإيصال</p>
              <p className="num mt-1 font-display text-xl font-bold leading-none text-expense">
                {egp(remaining)}
              </p>
            </div>
          </div>
          {invoice?.items.length ? (
            <p className="border-t border-border/60 pt-2 text-xs leading-5 text-muted-foreground">
              <span className="font-semibold text-foreground">البيان: </span>
              {invoice.items.map((it) => it.description).join("، ")}
            </p>
          ) : null}
        </div>
        <form onSubmit={submit} className="grid gap-4">
          <FieldRow label="المبلغ المسدد" htmlFor="col-amt">
            <Input
              id="col-amt"
              type="number"
              min="0"
              step="0.01"
              max={remaining}
              value={amount}
              placeholder={String(remaining)}
              className="num text-base font-semibold"
              onChange={(e) => setAmount(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              اتركه فارغًا لسداد كامل المتبقي ({egp(remaining)}).
            </p>
          </FieldRow>
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldRow label="طريقة الدفع">
              <MethodSelect value={method} onChange={setMethod} />
            </FieldRow>
            <FieldRow label="الخزينة التي تستلم المبلغ">
              <BoxSelect value={boxId} onChange={setBoxId} cashOnly={desk} label="خزينة التحصيل" />
            </FieldRow>
          </div>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="submit" className="gap-1.5">
              <HandCoins className="size-4" /> تسجيل السداد
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteRequestDialog({
  open,
  onClose,
  patient,
  onRequested,
}: {
  open: boolean;
  onClose: () => void;
  patient: Patient;
  onRequested: () => void;
}) {
  const [reason, setReason] = useState("");
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (
      !requestPatientDelete({
        patientId: patient.id,
        patientName: patient.fullName,
        patientMrn: patient.mrn,
        reason,
      })
    )
      return;
    toast.success("تم حذف ملف المريض ومرفقاته.");
    setReason("");
    onClose();
    onRequested();
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="sm:max-w-md">
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle>حذف ملف {patient.fullName}</DialogTitle>
          <DialogDescription>
            سيُحذف الملف الطبي ومرفقاته نهائيًا، وتبقى إيصالاته المالية محفوظة في الحسابات.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <FieldRow label="سبب الحذف" htmlFor="del-reason">
            <Textarea
              id="del-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="مثال: ملف مكرر لنفس المريض برقم MRN-000123"
            />
          </FieldRow>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="submit" variant="destructive">
              إرسال الطلب للمدير المالي
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
