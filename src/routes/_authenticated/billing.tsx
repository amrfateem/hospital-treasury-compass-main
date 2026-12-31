import { createFileRoute, Link } from "@tanstack/react-router";
import {
  BedDouble,
  CalendarDays,
  FileOutput,
  FileText,
  HandCoins,
  ListChecks,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Receipt,
  ReceiptText,
  Trash2,
  Undo2,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeptBadge, PageHeader, StatCard } from "@/components/hospital/ui";
import {
  EmptyRow,
  HeadRow,
  matches,
  MonthYearPicker,
  Pager,
  SearchBox,
  TableCard,
  Td,
  Th,
  usePagedDays,
  usePdfExport,
} from "@/components/hospital/kit";
import { InvoiceDialog } from "@/components/hospital/billing/InvoiceDialog";
import { ReceiptPrinterMenu } from "@/components/hospital/billing/ReceiptPrinterMenu";
import { ReceiptDocument } from "@/components/hospital/billing/ReceiptDocument";
import { RefundDialog } from "@/components/hospital/refunds/RefundDialog";
import { RECEIPT_DESKS, type ReceiptDeskKey } from "@/lib/hospital/catalog";
import { dateLabel, int, isoDate, money, periodOf } from "@/lib/hospital/format";
import { invoiceAmounts } from "@/lib/hospital/finance";
import { patientMoney } from "@/lib/hospital/patient-money";
import { exportedIds } from "@/lib/hospital/invoice-export";
import { getReceipts } from "@/lib/hospital/receipts.functions";

import { layoutOf, useReceiptPrinter } from "@/lib/hospital/receipt-printer";
import { isNativePrint, printReceiptNative } from "@/lib/hospital/native-print";
import { printableWidth, printHtml, thermalReceiptHtml } from "@/lib/hospital/thermal-receipt";
import { needsReceiptApproval } from "@/lib/hospital/permissions";
import {
  canReceptionEdit,
  deletePatientInvoice,
  listLabel,
  markInvoicePrinted,
  requestInvoiceChange,
  useCan,
  useHospitalDB,
  useHospitalSession,
  type PatientInvoice,
} from "@/lib/hospital/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/billing")({
  validateSearch: (
    s: Record<string, unknown>,
  ): { new?: ReceiptDeskKey; view?: "today" | "month" | "rest" } => {
    const newDesk = RECEIPT_DESKS.some((d) => d.key === s["new"])
      ? (s["new"] as ReceiptDeskKey)
      : undefined;
    const view =
      s["view"] === "today" || s["view"] === "month" || s["view"] === "rest"
        ? s["view"]
        : undefined;
    return { ...(newDesk ? { new: newDesk } : {}), ...(view ? { view } : {}) };
  },
  head: () => ({
    meta: [
      { title: "إيصالات المرضى بالأقسام | مستشفى الرحمة التخصصي" },
      {
        name: "description",
        content:
          "إيصالات العيادات والطوارئ والمعمل والأشعة والعناية المركزة بقوائم أسعار كل قسم وطباعة A4 وA5 وتسجيل تلقائي بالخزينة.",
      },
      { property: "og:title", content: "إيصالات المرضى | مستشفى الرحمة التخصصي" },
      {
        property: "og:description",
        content: "إيصالات الأقسام الطبية مرتبطة بالخزينة ومراكز التكلفة ومستحقات الأطباء والتأمين.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BillingPage,
});

function BillingPage() {
  const db = useHospitalDB();
  const { me } = useHospitalSession();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const canEdit = useCan("billing");
  const canServices = useCan("settings");
  const [printer, setPrinter] = useReceiptPrinter();
  // Everyone but the director asks the finance manager before changing a printed receipt or cancelling any receipt.
  const asks = !!me && needsReceiptApproval(me);
  const [period, setPeriod] = useState(() => periodOf(new Date()));
  const [desk, setDesk] = useState<ReceiptDeskKey | "all">("all");
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<"all" | "today" | "rest">("all");
  const [open, setOpen] = useState(false);
  const [newDesk, setNewDesk] = useState<ReceiptDeskKey>("clinics");
  const [editing, setEditing] = useState<PatientInvoice | null>(null);
  const [job, setJob] = useState<{ inv: PatientInvoice; format: "a4" | "a5" } | null>(null);
  const [refundOf, setRefundOf] = useState<PatientInvoice | null>(null);
  const canAdd = useCan("billing", "add");
  const pdf = usePdfExport();

  // Dashboard shortcuts: open a new receipt for a desk, or switch to today's / this month's list.
  useEffect(() => {
    if (!search.new && !search.view) return;
    if (search.view) {
      setPeriod(periodOf(new Date()));
      setShow(search.view === "today" ? "today" : search.view === "rest" ? "rest" : "all");
    }
    if (search.new && canAdd) {
      setEditing(null);
      setNewDesk(search.new);
      setOpen(true);
    }
    void navigate({ search: {}, replace: true });
  }, [search.new, search.view, canAdd, navigate]);

  useEffect(() => {
    if (!job) return;
    const id = requestAnimationFrame(() => {
      void pdf
        .run(`إيصال-${job.inv.number}-${job.format.toUpperCase()}.pdf`, "تم تصدير الإيصال.")
        .then(() => {
          if (!job.inv.printedAt) void markInvoicePrinted(job.inv.id);
        })
        .finally(() => setJob(null));
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  const exported = useMemo(() => exportedIds(db.invoiceExports), [db.invoiceExports]);
  const today = isoDate(new Date());
  const { version } = useHospitalSession();
  const [pageIndex, setPageIndex] = useState(0);
  useEffect(() => setPageIndex(0), [period, desk, query, show]);
  const { data } = useQuery({
    queryKey: ["receipts", version, period, desk, show, query, pageIndex],
    queryFn: () =>
      getReceipts({ data: { period, desk, show, query, page: pageIndex } }),
  });
  const days = data?.days ?? [];
  const count = data?.total ?? 0;
  const deskStats = data?.deskStats ?? {};
  const total = data?.totals.total ?? 0;
  const collected = data?.totals.collected ?? 0;
  const discounts = data?.totals.discounts ?? 0;
  const restTotal = data?.totals.rest ?? 0;
  const insurer = data?.totals.insurer ?? 0;
  const pendingReq = new Set(
    db.editRequests.filter((r) => r.status === "pending").map((r) => r.invoiceId),
  );
  const refunded = new Set(
    db.refunds.filter((r) => r.status !== "rejected").map((r) => r.invoiceId),
  );

  function openNew(k: ReceiptDeskKey) {
    setEditing(null);
    setNewDesk(k);
    setOpen(true);
  }

  /** Prints on the receipt (thermal) printer; the first print locks the receipt like A4/A5. */
  function printReceipt(inv: PatientInvoice) {
    const html = thermalReceiptHtml(db, inv, {
      ...layoutOf(printer),
      copies: printer.copies,
      reprint: !!inv.printedAt,
      printedAt: Date.now(),
    });
    void (async () => {
      const direct = printer.silent && isNativePrint();
      if (direct) {
        try {
          await printReceiptNative(html, {
            widthMm: printer.width,
            printableMm: printableWidth(printer.width, printer.printableMm),
            copies: printer.copies,
            printer: printer.printer,
            cut: true,
          });
          if (!inv.printedAt) void markInvoicePrinted(inv.id);
          return;
        } catch (e) {
          const message = e instanceof Error ? e.message : "خطأ غير معروف";
          toast.error(`تعذّرت الطباعة المباشرة: ${message}`, {
            description: "سنفتح نافذة الطباعة كبديل.",
          });
        }
      }
      await printHtml(html, printer.width, printer.page);
      if (!inv.printedAt) void markInvoicePrinted(inv.id);
    })();
  }

  function testPrint() {
    const sample: PatientInvoice = {
      id: "test",
      number: "TEST-0001",
      date: today,
      patientName: "طباعة تجريبية",
      department: "clinics",
      items: [{ description: "كشف أخصائي", qty: 1, unitPrice: 300 }],
      discount: 0,
      paymentMethod: db.lists.paymentMethods[0]?.id ?? "cash",
      createdAt: Date.now(),
      createdBy: me?.name,
    };
    const html = thermalReceiptHtml(db, sample, {
      ...layoutOf(printer),
      copies: 1,
      printedAt: Date.now(),
    });
    void (async () => {
      if (printer.silent && isNativePrint()) {
        try {
          await printReceiptNative(html, {
            widthMm: printer.width,
            printableMm: printableWidth(printer.width, printer.printableMm),
            copies: 1,
            printer: printer.printer,
            cut: true,
          });
          toast.success("تم إرسال الطباعة التجريبية للطابعة.");
          return;
        } catch (e) {
          const message = e instanceof Error ? e.message : "خطأ غير معروف";
          toast.error(`تعذّرت الطباعة المباشرة: ${message}`, {
            description: "سنفتح نافذة الطباعة كبديل.",
          });
        }
      }
      await printHtml(html, printer.width, printer.page);
    })();
  }

  async function askChange(inv: PatientInvoice, action: "edit" | "delete") {
    const reason = window.prompt(
      `${action === "edit" ? `الإيصال ${inv.number} مطبوع. اكتب سبب طلب التعديل` : `اكتب سبب طلب إلغاء الإيصال ${inv.number}`} ليعتمده ${me?.role === "finance" ? "مدير المستشفى" : "المدير المالي"}:`,
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("اكتب سبب الطلب.");
      return;
    }
    if (await requestInvoiceChange(inv.id, action, reason))
      toast.success("أُرسل الطلب للاعتماد — لن يتغير الإيصال قبل الموافقة.");
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="إيرادات الأقسام"
        title="إيصالات المرضى"
        description="اضغط «إيصال جديد» ثم اختر القسم والخدمة. الإيصال يُسجَّل تلقائيًا في الخزينة، وتقدر تراجع شغل اليوم أو الشهر من نفس الصفحة."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Button
                size="lg"
                className="h-11 rounded-xl px-5 text-base shadow-md"
                onClick={() => openNew(desk === "all" ? "clinics" : desk)}
              >
                <Plus className="size-5" /> إيصال جديد
              </Button>
            )}
            <ReceiptPrinterMenu prefs={printer} onChange={setPrinter} onTest={testPrint} />
            <DropdownMenu dir="rtl">
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="gap-1.5">
                  <MoreHorizontal /> المزيد
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canServices && (
                  <DropdownMenuItem asChild>
                    <Link to="/services">
                      <ListChecks /> الخدمات والأسعار
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/admissions">
                    <BedDouble /> المرضى المقيمون
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/refunds">
                    <Undo2 /> المرتجعات
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/invoice-exports">
                    <FileOutput /> إدارة تصدير الفواتير
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />

      <div className="ledger-card mb-6 flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex flex-wrap gap-1 rounded-xl bg-muted p-1.5"
            role="tablist"
            aria-label="فترة الإيصالات"
          >
            {(
              [
                ["today", "إيصالات اليوم"],
                ["all", "الشهر"],
                ["rest", "عليها متبقي"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={show === k}
                onClick={() => {
                  if (k === "today") setPeriod(periodOf(new Date()));
                  setShow(k);
                }}
                className={cn(
                  "rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors",
                  show === k
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <MonthYearPicker
            period={period}
            onChange={(p) => {
              setPeriod(p);
              if (show === "today") setShow("all");
            }}
            allowAll
          />
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="اسم المريض، رقم الملف أو رقم الإيصال"
            className="w-full md:ms-auto md:w-80"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground">القسم:</span>
          <button
            type="button"
            onClick={() => setDesk("all")}
            className={cn("chip-filter", desk === "all" && "chip-filter-active")}
          >
            كل الأقسام
          </button>
          {RECEIPT_DESKS.map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => setDesk(desk === d.key ? "all" : d.key)}
              aria-pressed={desk === d.key}
              className={cn("chip-filter", desk === d.key && "chip-filter-active")}
            >
              {d.label}
              <span className="num opacity-70">{int(deskStats[d.key]?.count ?? 0)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,12.5rem),1fr))] gap-4">
        <StatCard label="عدد الإيصالات" value={int(count)} icon={FileText} />
        <StatCard
          label="صافي الإيرادات"
          value={money(total)}
          icon={Wallet}
          tone="income"
          hint={discounts ? `بعد خصومات ${money(discounts)}` : "بالجنيه المصري"}
        />
        <StatCard
          label="المدفوع في الخزينة"
          value={money(collected)}
          icon={Receipt}
          hint={insurer ? `${money(insurer)} على جهات التعاقد` : undefined}
        />
        <StatCard
          label="المتبقي على المرضى"
          value={money(restTotal)}
          icon={HandCoins}
          tone="expense"
          hint="من إيصالات هذه الفترة"
        />
      </div>

      <TableCard minWidth={900}>
        <thead>
          <HeadRow>
            <Th>رقم الإيصال</Th>
            <Th>المريض والخدمات</Th>
            <Th>القسم</Th>
            <Th num>الصافي</Th>
            <Th num>المدفوع</Th>
            <Th num>المتبقي</Th>
            <Th className="text-left">إجراءات</Th>
          </HeadRow>
        </thead>
        <tbody>
          {days.map((day) => (
            <DayRows
              key={day.date}
              date={day.date}
              today={today}
              count={day.items.length}
              total={day.total}
            >
              {day.items.map(({ inv, a, c, rest, remaining }) => {
                const fromStay = !!inv.admissionId;
                const locked = fromStay || (asks && !canReceptionEdit(inv));
                const partial = remaining > 0.001 && remaining < rest - 0.005;
                return (
                  <tr key={inv.id} className="border-b last:border-0 hover:bg-muted/50">
                    <Td className="font-mono text-xs">
                      <span dir="ltr">{inv.number}</span>
                      <div className="mt-1 flex flex-wrap gap-1 font-sans">
                        {inv.printedAt && (
                          <span className="rounded bg-muted px-1.5 text-[10px] text-muted-foreground">
                            مطبوع
                          </span>
                        )}
                        {exported.has(inv.id) && (
                          <span className="rounded bg-primary/10 px-1.5 text-[10px] text-primary">
                            مُصدَّر
                          </span>
                        )}
                        {pendingReq.has(inv.id) && (
                          <span className="rounded bg-copper/15 px-1.5 text-[10px] text-copper">
                            طلب قيد الاعتماد
                          </span>
                        )}
                        {fromStay && (
                          <span className="rounded bg-primary/10 px-1.5 text-[10px] text-primary">
                            فاتورة خروج مقيم
                          </span>
                        )}
                        {refunded.has(inv.id) && (
                          <span className="rounded bg-expense/10 px-1.5 text-[10px] text-expense">
                            عليه مرتجع
                          </span>
                        )}
                      </div>
                    </Td>
                    <Td>
                      <p className="font-semibold">
                        {inv.patientName}
                        {inv.patientMrn && (
                          <span
                            className="num mr-1.5 text-[11px] font-normal text-muted-foreground"
                            dir="ltr"
                          >
                            {inv.patientMrn}
                          </span>
                        )}
                      </p>
                      <p className="break-words text-xs text-muted-foreground">
                        {[
                          ...(a.days ? [`إقامة ${int(a.days)} يوم`] : []),
                          ...inv.items.map((i) => i.description),
                        ].join("، ")}
                      </p>
                    </Td>
                    <Td>
                      <DeptBadge id={inv.department} />
                      {(c.clinic || c.referredBy || c.doctor) && (
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {[
                            c.clinic && `عيادة ${c.clinic}`,
                            c.referredBy && `محوَّل من ${c.referredBy}`,
                            c.doctor && `د. ${c.doctor}`,
                          ]
                            .filter(Boolean)
                            .join(" — ")}
                        </p>
                      )}
                    </Td>
                    <Td num>{money(a.total)}</Td>
                    <Td num>
                      <p className="font-bold text-income">{money(a.paidNow)}</p>
                      <p className="text-[11px] font-normal text-muted-foreground">
                        {listLabel(db.lists.paymentMethods, inv.paymentMethod)}
                        {inv.payer
                          ? ` • ${listLabel(db.lists.payers, inv.payer.payerId)} ${int(a.coverage)}٪`
                          : ""}
                      </p>
                    </Td>
                    <Td num>
                      {rest > 0 ? (
                        remaining > 0.001 ? (
                          <span className="rest-chip">
                            {money(remaining)}
                            {partial ? ` من ${money(rest)}` : ""}
                          </span>
                        ) : (
                          <span className="rest-chip rest-chip-done">سُدِّد</span>
                        )
                      ) : a.credit > 0 ? (
                        <span className="text-[11px] text-muted-foreground">
                          آجل {money(a.credit)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          className="px-2"
                          aria-label="طباعة على طابعة الإيصالات"
                          onClick={() => printReceipt(inv)}
                        >
                          <ReceiptText /> طباعة
                        </Button>
                        {canEdit && locked && !fromStay && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="px-2"
                            disabled={pendingReq.has(inv.id)}
                            onClick={() => askChange(inv, "edit")}
                            aria-label="طلب تعديل من المدير"
                          >
                            <Lock /> طلب تعديل
                          </Button>
                        )}
                        {canEdit && !locked && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="تعديل الإيصال"
                            onClick={() => {
                              setEditing(inv);
                              setOpen(true);
                            }}
                          >
                            <Pencil />
                          </Button>
                        )}
                        <DropdownMenu dir="rtl">
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`خيارات أخرى للإيصال ${inv.number}`}
                            >
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              disabled={!!job}
                              onSelect={() => setJob({ inv, format: "a4" })}
                            >
                              <Printer /> طباعة A4
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={!!job}
                              onSelect={() => setJob({ inv, format: "a5" })}
                            >
                              <Printer /> طباعة A5
                            </DropdownMenuItem>
                            {canAdd && a.paidNow > 0 && (
                              <DropdownMenuItem onSelect={() => setRefundOf(inv)}>
                                <Undo2 /> إلغاء الإيصال / رد المبلغ للمريض
                              </DropdownMenuItem>
                            )}
                            {fromStay && (
                              <DropdownMenuItem asChild>
                                <Link to="/admissions">
                                  <BedDouble /> فتح حساب الإقامة
                                </Link>
                              </DropdownMenuItem>
                            )}
                            {canEdit && !fromStay && (asks || !locked) && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  disabled={asks && pendingReq.has(inv.id)}
                                  onSelect={() => {
                                    if (asks) {
                                      void askChange(inv, "delete");
                                      return;
                                    }
                                    if (
                                      window.confirm(
                                        `حذف الإيصال ${inv.number}؟ سيُحذف قيده من الخزينة أيضًا.`,
                                      )
                                    ) {
                                      void deletePatientInvoice(inv.id).then((ok) => {
                                        if (ok) toast.success("تم حذف الإيصال وقيده.");
                                      });
                                    }
                                  }}
                                >
                                  <Trash2 /> {asks ? "طلب إلغاء الإيصال (بموافقة)" : "حذف الإيصال"}
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </DayRows>
          ))}
          {!count && (
            <EmptyRow
              cols={7}
              text={
                show === "rest"
                  ? "لا توجد إيصالات عليها متبقٍ في هذه الفترة."
                  : show === "today"
                    ? "لا توجد إيصالات اليوم بعد."
                    : "لا توجد إيصالات في هذه الفترة."
              }
            />
          )}
        </tbody>
      </TableCard>
      <Pager page={data?.page ?? 0} pages={data?.pages ?? 1} total={count} setPage={setPageIndex} />

      <InvoiceDialog
        open={open}
        onOpenChange={setOpen}
        invoice={editing}
        defaultDesk={newDesk}
        onSaved={(inv, isEdit) => {
          const auto = !isEdit && printer.autoPrint;
          if (auto) printReceipt(inv);
          toast.success(
            isEdit
              ? `تم تعديل الإيصال ${inv.number} وتحديث قيده بالخزينة.`
              : auto
                ? `تم حفظ الإيصال ${inv.number} وإرساله لطابعة الإيصالات.`
                : `تم حفظ الإيصال ${inv.number} وتسجيله بالخزينة.`,
            {
              action: auto
                ? { label: "طباعة A5", onClick: () => setJob({ inv, format: "a5" }) }
                : { label: "طباعة الإيصال", onClick: () => printReceipt(inv) },
            },
          );
        }}
      />

      <RefundDialog invoice={refundOf} onOpenChange={(o) => !o && setRefundOf(null)} />

      {job && <ReceiptDocument ref={pdf.ref} db={db} invoice={job.inv} format={job.format} />}
    </div>
  );
}

const weekday = new Intl.DateTimeFormat("ar-EG", { weekday: "long" });

/** One header row per day (newest first) so the desk sees today's receipts together. */
function DayRows({
  date,
  today,
  count,
  total,
  children,
}: {
  date: string;
  today: string;
  count: number;
  total: number;
  children: React.ReactNode;
}) {
  const yesterday = isoDate(new Date(Date.now() - 86_400_000));
  const name =
    date === today
      ? "اليوم"
      : date === yesterday
        ? "أمس"
        : weekday.format(new Date(`${date}T12:00:00`));
  return (
    <>
      <tr className="day-row border-b">
        <td colSpan={7} className="px-4 py-1.5">
          <span className="flex items-center gap-2">
            <CalendarDays className="size-3.5 text-muted-foreground" />
            <b>{name}</b>
            <span className="num text-muted-foreground">{dateLabel(date)}</span>
            <span className="mr-auto text-muted-foreground">
              <span className="num">{int(count)}</span> إيصال —{" "}
              <b className="num text-foreground">{money(total)}</b> ج.م
            </span>
          </span>
        </td>
      </tr>
      {children}
    </>
  );
}
