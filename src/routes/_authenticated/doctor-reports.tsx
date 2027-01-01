import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileDown, ListChecks, Stethoscope } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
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
import { DoctorWorkDialog } from "@/components/hospital/doctors/DoctorWorkDialog";
import { RangePicker, thisMonth, type Range } from "@/components/hospital/accounting/RangePicker";
import { getDoctorReport } from "@/lib/hospital/doctors.functions";
import { dateLabel, int, isoDate } from "@/lib/hospital/format";
import { useHospitalDB, useHospitalSession } from "@/lib/hospital/store";

export const Route = createFileRoute("/_authenticated/doctor-reports")({
  head: () => ({
    meta: [
      { title: "تقارير الأطباء | مستشفى الرحمة التخصصي" },
      {
        name: "description",
        content:
          "تقرير أعمال كل طبيب خلال شهر أو فترة: عدد الكشوفات والإعادات والخدمات الإضافية والعمليات، مع كشف تفصيلي لكل طبيب.",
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
  };
  const scope = `من ${dateLabel(range.from)} إلى ${dateLabel(range.to)}`;
  const specialtyLabel = specialty === "all" ? "كل التخصصات" : specialty || "بدون تخصص";

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="دورة الإيرادات"
        title="تقارير الأطباء"
        description="أعمال كل طبيب خلال شهر أو فترة محددة: عدد الكشوفات، الإعادات، الخدمات الإضافية، العمليات، والإشراف، مع كشف تفصيلي لكل طبيب للمراجعة والطباعة."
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
            <Th num>إيصالات</Th>
            <Th num>كشوفات</Th>
            <Th num>إعادات</Th>
            <Th num>خدمات إضافية</Th>
            <Th num>عمليات</Th>
            <Th num>إشراف (أيام)</Th>
            <Th className="w-32" />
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
              <Td>
                <Button size="sm" variant="outline" onClick={() => setStatementOf(r)}>
                  <ListChecks /> كشف الأعمال
                </Button>
              </Td>
            </tr>
          ))}
          {!rows.length && (
            <EmptyRow cols={8} text="لا توجد أعمال أطباء في هذه الفترة أو التخصص." />
          )}
          {!!rows.length && (
            <tr className="border-t-2 bg-muted/40 font-bold">
              <Td>الإجمالي</Td>
              <Td num>{int(rows.reduce((s, r) => s + r.activity.invoices, 0))}</Td>
              <Td num>{int(t.exams)}</Td>
              <Td num>{int(t.revisits)}</Td>
              <Td num>{int(t.extras)}</Td>
              <Td num>{int(t.surgeries)}</Td>
              <Td num />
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
              </tr>
            ))}
            <tr className="doc-total" data-pdf-break>
              <td colSpan={2} className="text-start">
                الإجمالي
              </td>
              <td>{int(rows.reduce((s, r) => s + r.activity.invoices, 0))}</td>
              <td>{int(t.exams)}</td>
              <td>{int(t.revisits)}</td>
              <td>{int(t.extras)}</td>
              <td>{int(t.surgeries)}</td>
              <td />
            </tr>
          </tbody>
        </table>
        <SignatureBlock roles={["المحاسب", "المدير المالي", "مدير المستشفى"]} />
      </OfficialDocument>

      <DoctorWorkDialog
        doctor={statementOf}
        range={range}
        onClose={() => setStatementOf(null)}
      />
    </div>
  );
}
