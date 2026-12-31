import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileDown, ListChecks, Printer, Stethoscope } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader, StatCard } from "@/components/hospital/ui";
import {
  EmptyRow,
  FilterBar,
  HeadRow,
  SearchBox,
  TableCard,
  Td,
  Th,
  usePdfExport,
} from "@/components/hospital/kit";
import { OfficialDocument, SignatureBlock } from "@/components/hospital/OfficialDocument";
import { RangePicker, thisMonth, type Range } from "@/components/hospital/accounting/RangePicker";
import { findDepartment } from "@/lib/hospital/constants";
import { getDoctorRangeStatement, getDoctorReport } from "@/lib/hospital/doctors.functions";

import { dateLabel, int, isoDate, money } from "@/lib/hospital/format";
import { useHospitalDB, useHospitalSession } from "@/lib/hospital/store";

export const Route = createFileRoute("/_authenticated/doctor-reports")({
  head: () => ({
    meta: [
      { title: "تقارير الأطباء | مستشفى الرحمة التخصصي" },
      {
        name: "description",
        content:
          "تقرير أعمال كل طبيب خلال شهر أو فترة: عدد الكشوفات والإعادات والخدمات الإضافية والعمليات والإجمالي، مع طباعة كشف حساب الطبيب.",
      },
      { property: "og:title", content: "تقارير الأطباء | مستشفى الرحمة التخصصي" },
      { property: "og:description", content: "أعمال كل طبيب بالشهر أو الفترة والتخصص." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DoctorReportsPage,
});

type Row = Awaited<ReturnType<typeof getDoctorReport>>["rows"][number];

function DoctorReportsPage() {
  const db = useHospitalDB();
  const { version } = useHospitalSession();
  const [range, setRange] = useState<Range>(thisMonth);
  const [specialty, setSpecialty] = useState("all");
  const [query, setQuery] = useState("");
  const [statementOf, setStatementOf] = useState<Row | null>(null);
  const pdf = usePdfExport();
  const { data } = useQuery({
    queryKey: ["doctor-report", version, range.from, range.to, specialty, query],
    queryFn: () =>
      getDoctorReport({
            data: { from: range.from, to: range.to, specialty, query },
          }),
  });
  const rows = data?.rows ?? [];
  const t = data?.totals ?? {
    doctors: 0,
    exams: 0,
    revisits: 0,
    extras: 0,
    surgeries: 0,
    total: 0,
    paid: 0,
  };
  const scope = `من ${dateLabel(range.from)} إلى ${dateLabel(range.to)}`;
  const specialtyLabel = specialty === "all" ? "كل التخصصات" : specialty || "بدون تخصص";

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="دورة الإيرادات"
        title="تقارير الأطباء"
        description="أعمال كل طبيب خلال شهر أو فترة محددة: عدد الكشوفات، الإعادات، الخدمات الإضافية، العمليات، وإجمالي الأعمال المستحقة (بدون الراتب الثابت — الراتب والصرفيات في شاشة الأطباء ومستحقاتهم)، مع طباعة كشف حساب لكل طبيب."
        actions={
          <Button
            variant="outline"
            disabled={pdf.busy}
            onClick={() =>
              pdf.run(`تقرير-الأطباء-${range.from}-${range.to}.pdf`, "تم تصدير تقرير الأطباء.")
            }
          >
            <FileDown /> {pdf.busy ? "جارٍ التجهيز..." : "تصدير PDF"}
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-4">
        <StatCard label="عدد الأطباء" value={int(t.doctors)} icon={Stethoscope} />
        <StatCard label="عدد الكشوفات" value={int(t.exams)} tone="primary" />
        <StatCard label="عدد الإعادات" value={int(t.revisits)} tone="copper" />
        <StatCard label="خدمات إضافية" value={int(t.extras)} />
        <StatCard label="عمليات جراحية" value={int(t.surgeries)} tone="expense" />
        <StatCard label="إجمالي مستحقات الأعمال" value={money(t.total)} tone="income" hint="ج.م" />
      </div>

      <FilterBar>
        <RangePicker value={range} onChange={setRange} />
        <Select value={specialty} onValueChange={setSpecialty}>
          <SelectTrigger className="bg-card sm:w-52" aria-label="التخصص">
            <SelectValue />
          </SelectTrigger>
          <SelectContent dir="rtl">
            <SelectItem value="all">كل التخصصات</SelectItem>
            {(data?.specialties ?? []).map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="اسم الطبيب أو التخصص"
          className="md:flex-1"
        />
      </FilterBar>

      <TableCard minWidth={980}>
        <thead>
          <HeadRow>
            <Th>الطبيب</Th>
            <Th num>الإيصالات</Th>
            <Th num>الكشوفات</Th>
            <Th num>الإعادات</Th>
            <Th num>خدمات إضافية</Th>
            <Th num>عمليات</Th>
            <Th num>إشراف (أيام)</Th>
            <Th num>نسبة الكشف</Th>
            <Th num>التدخلات</Th>
            <Th num>العمليات والإشراف</Th>
            <Th num>إجمالي الأعمال</Th>
            <Th num>المصروف خلال الفترة</Th>
            <Th className="w-28" />
          </HeadRow>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b last:border-0 hover:bg-muted/50">
              <Td>
                <p className="font-semibold">د. {r.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {r.specialty || "بدون تخصص"} — {r.departmentName}
                </p>
              </Td>
              <Td num>{int(r.activity.invoices)}</Td>
              <Td num>{int(r.activity.exams)}</Td>
              <Td num>{int(r.activity.revisits)}</Td>
              <Td num>{int(r.activity.extras)}</Td>
              <Td num>{int(r.activity.surgeries)}</Td>
              <Td num>{int(r.activity.supervisionDays)}</Td>
              <Td num>{money(r.activity.consult)}</Td>
              <Td num>{money(r.activity.interventions)}</Td>
              <Td num>{money(r.activity.surgery + r.activity.supervision)}</Td>
              <Td num className="font-bold text-income">
                {money(r.activity.total)}
              </Td>
              <Td num>{money(r.paid)}</Td>
              <Td>
                <Button size="sm" variant="outline" onClick={() => setStatementOf(r)}>
                  <ListChecks /> كشف الحساب
                </Button>
              </Td>
            </tr>
          ))}
          {!rows.length && (
            <EmptyRow cols={13} text="لا توجد أعمال أطباء في هذه الفترة أو التخصص." />
          )}
          {!!rows.length && (
            <tr className="border-t-2 bg-muted/40 font-bold">
              <Td>الإجمالي</Td>
              <Td num />
              <Td num>{int(t.exams)}</Td>
              <Td num>{int(t.revisits)}</Td>
              <Td num>{int(t.extras)}</Td>
              <Td num>{int(t.surgeries)}</Td>
              <Td num />
              <Td num />
              <Td num />
              <Td num />
              <Td num className="text-income">
                {money(t.total)}
              </Td>
              <Td num>{money(t.paid)}</Td>
              <Td />
            </tr>
          )}
        </tbody>
      </TableCard>

      <OfficialDocument
        ref={pdf.ref}
        settings={db.settings}
        title="تقرير أعمال الأطباء"
        subtitle={`${scope} — ${specialtyLabel}`}
        issuedOn={dateLabel(isoDate(new Date()))}
        orientation="landscape"
      >
        <table className="doc-table">
          <thead>
            <tr data-pdf-break>
              <th>الطبيب</th>
              <th>التخصص</th>
              <th>الإيصالات</th>
              <th>الكشوفات</th>
              <th>الإعادات</th>
              <th>خدمات إضافية</th>
              <th>عمليات</th>
              <th>إشراف (أيام)</th>
              <th>نسبة الكشف</th>
              <th>التدخلات</th>
              <th>العمليات والإشراف</th>
              <th>إجمالي الأعمال</th>
              <th>المصروف خلال الفترة</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-pdf-break>
                <td className="text-start">د. {r.name}</td>
                <td>{r.specialty || "—"}</td>
                <td>{int(r.activity.invoices)}</td>
                <td>{int(r.activity.exams)}</td>
                <td>{int(r.activity.revisits)}</td>
                <td>{int(r.activity.extras)}</td>
                <td>{int(r.activity.surgeries)}</td>
                <td>{int(r.activity.supervisionDays)}</td>
                <td>{money(r.activity.consult)}</td>
                <td>{money(r.activity.interventions)}</td>
                <td>{money(r.activity.surgery + r.activity.supervision)}</td>
                <td>{money(r.activity.total)}</td>
                <td>{money(r.paid)}</td>
              </tr>
            ))}
            <tr className="doc-total" data-pdf-break>
              <td colSpan={2} className="text-start">
                الإجمالي
              </td>
              <td />
              <td>{int(t.exams)}</td>
              <td>{int(t.revisits)}</td>
              <td>{int(t.extras)}</td>
              <td>{int(t.surgeries)}</td>
              <td />
              <td />
              <td />
              <td />
              <td>{money(t.total)}</td>
              <td>{money(t.paid)}</td>
            </tr>
          </tbody>
        </table>
        <SignatureBlock roles={["المحاسب", "المدير المالي", "مدير المستشفى"]} />
      </OfficialDocument>

      <DoctorRangeStatementDialog
        row={statementOf}
        range={range}
        onClose={() => setStatementOf(null)}
      />
    </div>
  );
}

function DoctorRangeStatementDialog({
  row,
  range,
  onClose,
}: {
  row: Row | null;
  range: Range;
  onClose: () => void;
}) {
  const db = useHospitalDB();
  const { version } = useHospitalSession();
  const pdf = usePdfExport();
  const { data } = useQuery({
    queryKey: ["doctor-range-statement", version, row?.id, range.from, range.to],
    queryFn: () =>
      getDoctorRangeStatement({ data: { id: row!.id, from: range.from, to: range.to } }),
    enabled: !!row,
  });
  const rows = data?.rows ?? [];
  const a = data?.activity ?? row?.activity ?? null;
  const specialties = row?.specialty || "بدون تخصص";
  const lines = rows.flatMap((r) => [
    ...r.lines.map((l, i) => ({
      key: `${r.invoice.id}-${i}`,
      inv: r.invoice,
      service: l.qty > 1 ? `${l.description} ×${int(l.qty)}` : l.description,
      how:
        l.source === "general"
          ? `نسبة الطبيب ${l.rule.mode === "percent" ? `${l.rule.value}٪` : money(l.rule.value)}`
          : l.source === "doctor"
            ? "سعر خاص للطبيب"
            : "حق الخدمة",
      amount: l.amount,
      share: l.share,
    })),
    ...(r.surgery
      ? [
          {
            key: `${r.invoice.id}-s`,
            inv: r.invoice,
            service: `عمليات ×${int(r.surgeries)}`,
            how: r.role === "anesthetist" ? "أتعاب تخدير لكل عملية" : "مبلغ لكل عملية",
            amount: null,
            share: r.surgery,
          },
        ]
      : []),
    ...(r.supervision
      ? [
          {
            key: `${r.invoice.id}-v`,
            inv: r.invoice,
            service: `إشراف ${int(r.supervisionDays)} يوم`,
            how: "إشراف عن كل يوم إقامة",
            amount: null,
            share: r.supervision,
          },
        ]
      : []),
  ]);
  const clinic = (inv: (typeof rows)[number]["invoice"]) =>
    findDepartment(db.departments, inv.clinicId || inv.department).name;
  const summary: [string, number][] = a
    ? [
        ["عدد الإيصالات", a.invoices],
        ["عدد الكشوفات", a.exams],
        ["عدد الإعادات", a.revisits],
        ["عدد الخدمات الإضافية", a.extras],
        ["عدد العمليات", a.surgeries],
        ["أيام الإشراف", a.supervisionDays],
        ["نسبة الكشف", a.consult],
        ["التدخلات والخدمات الإضافية", a.interventions],
        ["العمليات", a.surgery],
        ["الإشراف", a.supervision],
        ["إجمالي الأعمال", a.total],
      ]
    : [];
  const bold = new Set(["إجمالي الأعمال"]);
  const docTable = (doc: boolean) => (
    <>
      <thead>
        {doc ? (
          <tr data-pdf-break>
            <th>التاريخ</th>
            <th>رقم الإيصال</th>
            <th>المريض</th>
            <th>العيادة / القسم</th>
            <th>الخدمة</th>
            <th>طريقة الحساب</th>
            <th>قيمة الخدمة</th>
            <th>حق الطبيب</th>
          </tr>
        ) : (
          <HeadRow>
            <Th>التاريخ</Th>
            <Th>رقم الإيصال</Th>
            <Th>المريض</Th>
            <Th>العيادة / القسم</Th>
            <Th>الخدمة</Th>
            <Th>طريقة الحساب</Th>
            <Th num>قيمة الخدمة</Th>
            <Th num>حق الطبيب</Th>
          </HeadRow>
        )}
      </thead>
      <tbody>
        {lines.map((l) =>
          doc ? (
            <tr key={l.key} data-pdf-break>
              <td>{dateLabel(l.inv.date)}</td>
              <td dir="ltr">{l.inv.number}</td>
              <td className="text-start">{l.inv.patientName}</td>
              <td>{clinic(l.inv)}</td>
              <td className="text-start">{l.service}</td>
              <td className="text-start">{l.how}</td>
              <td>{l.amount === null ? "—" : money(l.amount)}</td>
              <td>{money(l.share)}</td>
            </tr>
          ) : (
            <tr key={l.key} className="border-b last:border-0 hover:bg-muted/50">
              <Td num className="text-right">
                {dateLabel(l.inv.date)}
              </Td>
              <Td className="font-mono text-xs">
                <span dir="ltr">{l.inv.number}</span>
              </Td>
              <Td>{l.inv.patientName}</Td>
              <Td className="text-xs">{clinic(l.inv)}</Td>
              <Td className="text-xs">{l.service}</Td>
              <Td className="text-xs text-muted-foreground">{l.how}</Td>
              <Td num>{l.amount === null ? "—" : money(l.amount)}</Td>
              <Td num className="font-semibold">
                {money(l.share)}
              </Td>
            </tr>
          ),
        )}
        {!lines.length &&
          (doc ? (
            <tr>
              <td colSpan={8}>لا توجد خدمات بحق للطبيب في هذه الفترة.</td>
            </tr>
          ) : (
            <EmptyRow cols={8} text="لا توجد خدمات بحق للطبيب في هذه الفترة." />
          ))}
      </tbody>
    </>
  );
  return (
    <>
      <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
        <DialogContent dir="rtl" className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle className="font-display text-2xl">كشف حساب د. {row?.name}</DialogTitle>
            <DialogDescription>
              {specialties} — من {dateLabel(range.from)} إلى {dateLabel(range.to)} —{" "}
              {int(rows.length)} إيصال
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
            {a && (
              <>
                <StatCard label="الكشوفات" value={int(a.exams)} />
                <StatCard label="الإعادات" value={int(a.revisits)} />
                <StatCard label="خدمات إضافية" value={int(a.extras)} />
                <StatCard label="العمليات" value={int(a.surgeries)} />
                <StatCard label="إجمالي الأعمال" value={money(a.total)} hint="ج.م" tone="income" />
              </>
            )}
          </div>
          <TableCard minWidth={980}>{docTable(false)}</TableCard>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button
              variant="outline"
              disabled={pdf.busy || !row}
              onClick={() =>
                row &&
                pdf.run(`كشف-${row.name}-${range.from}-${range.to}.pdf`, "تم تصدير كشف الطبيب.")
              }
            >
              <FileDown /> تصدير PDF
            </Button>
            <Button variant="outline" disabled={pdf.busy || !row} onClick={() => void pdf.print()}>
              <Printer /> طباعة كشف الحساب
            </Button>
            <Button variant="ghost" onClick={onClose}>
              إغلاق
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {row && (
        <OfficialDocument
          ref={pdf.ref}
          settings={db.settings}
          title={`كشف حساب د. ${row.name}`}
          subtitle={`${specialties} — من ${dateLabel(range.from)} إلى ${dateLabel(range.to)}`}
          issuedOn={dateLabel(isoDate(new Date()))}
          orientation="landscape"
        >
          <table className="doc-table" style={{ marginBottom: 14 }}>
            <tbody>
              <tr data-pdf-break>
                {[
                  ["الكشوفات", int(a?.exams ?? 0)],
                  ["الإعادات", int(a?.revisits ?? 0)],
                  ["خدمات إضافية", int(a?.extras ?? 0)],
                  ["العمليات", int(a?.surgeries ?? 0)],
                  ["إجمالي الأعمال", money(a?.total ?? 0)],
                ].map(([label, value]) => (
                  <td key={label}>
                    <b>{label}</b>
                    <br />
                    <span className="num">{value}</span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <table className="doc-table" style={{ marginBottom: 14 }}>
            {docTable(true)}
          </table>
          <table className="doc-table">
            <tbody>
              {summary.map(([label, v]) => (
                <tr
                  key={label}
                  data-pdf-break
                  className={bold.has(label) ? "doc-total" : undefined}
                >
                  <td className="text-start">{label}</td>
                  <td>{label.startsWith("عدد") || label === "أيام الإشراف" ? int(v) : money(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <SignatureBlock roles={["الطبيب", "المحاسب", "المدير المالي"]} />
        </OfficialDocument>
      )}
    </>
  );
}
