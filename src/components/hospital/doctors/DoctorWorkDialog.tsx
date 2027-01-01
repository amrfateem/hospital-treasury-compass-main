import { useQuery } from "@tanstack/react-query";
import { FileDown, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyRow, HeadRow, TableCard, Td, Th, usePdfExport } from "@/components/hospital/kit";
import { OfficialDocument, SignatureBlock } from "@/components/hospital/OfficialDocument";
import { StatCard } from "@/components/hospital/ui";
import { findDepartment } from "@/lib/hospital/constants";
import { getDoctorRangeStatement } from "@/lib/hospital/doctors.functions";
import { DOCTOR_WORK_LABELS } from "@/lib/hospital/finance";
import { dateLabel, int, isoDate, money } from "@/lib/hospital/format";
import { useHospitalDB, useHospitalSession } from "@/lib/hospital/store";

export function DoctorWorkDialog({
  doctor,
  range,
  onClose,
}: {
  doctor: { id: string; name: string; specialty?: string | undefined } | null;
  range: { from: string; to: string };
  onClose: () => void;
}) {
  const db = useHospitalDB();
  const { version } = useHospitalSession();
  const pdf = usePdfExport();
  const { data } = useQuery({
    queryKey: ["doctor-range-statement", version, doctor?.id, range.from, range.to],
    queryFn: () =>
      getDoctorRangeStatement({ data: { id: doctor!.id, from: range.from, to: range.to } }),
    enabled: !!doctor,
  });
  const lines = data?.lines ?? [];
  const a = data?.activity ?? null;
  const clinic = (inv: (typeof lines)[number]["invoice"]) =>
    findDepartment(db.departments, inv.clinicId || inv.department).name;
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
            <th>النوع</th>
            <th>العدد</th>
            <th>قيمة الخدمة</th>
          </tr>
        ) : (
          <HeadRow>
            <Th>التاريخ</Th>
            <Th>رقم الإيصال</Th>
            <Th>المريض</Th>
            <Th>العيادة / القسم</Th>
            <Th>الخدمة</Th>
            <Th>النوع</Th>
            <Th num>العدد</Th>
            <Th num>قيمة الخدمة</Th>
          </HeadRow>
        )}
      </thead>
      <tbody>
        {lines.map((l, i) =>
          doc ? (
            <tr key={`${l.invoice.id}-${i}`} data-pdf-break>
              <td>{dateLabel(l.invoice.date)}</td>
              <td dir="ltr">{l.invoice.number}</td>
              <td className="text-start">{l.invoice.patientName}</td>
              <td>{clinic(l.invoice)}</td>
              <td className="text-start">{l.description}</td>
              <td>{DOCTOR_WORK_LABELS[l.kind]}</td>
              <td>{int(l.qty)}</td>
              <td>{money(l.amount)}</td>
            </tr>
          ) : (
            <tr key={`${l.invoice.id}-${i}`} className="border-b last:border-0 hover:bg-muted/50">
              <Td num className="text-right">
                {dateLabel(l.invoice.date)}
              </Td>
              <Td className="font-mono text-xs">
                <span dir="ltr">{l.invoice.number}</span>
              </Td>
              <Td>{l.invoice.patientName}</Td>
              <Td className="text-xs">{clinic(l.invoice)}</Td>
              <Td className="text-xs">{l.description}</Td>
              <Td className="text-xs">{DOCTOR_WORK_LABELS[l.kind]}</Td>
              <Td num>{int(l.qty)}</Td>
              <Td num className="font-semibold">
                {money(l.amount)}
              </Td>
            </tr>
          ),
        )}
        {!lines.length &&
          (doc ? (
            <tr>
              <td colSpan={8}>لا توجد خدمات مسجلة على هذا الطبيب في هذه الفترة.</td>
            </tr>
          ) : (
            <EmptyRow cols={8} text="لا توجد خدمات مسجلة على هذا الطبيب في هذه الفترة." />
          ))}
      </tbody>
    </>
  );

  return (
    <>
      <Dialog open={!!doctor} onOpenChange={(o) => !o && onClose()}>
        <DialogContent dir="rtl" className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle className="font-display text-2xl">أعمال د. {doctor?.name}</DialogTitle>
            <DialogDescription>
              {doctor?.specialty || "بدون تخصص"} — من {dateLabel(range.from)} إلى{" "}
              {dateLabel(range.to)}
            </DialogDescription>
          </DialogHeader>
          {a && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
              <StatCard label="الإيصالات" value={int(a.invoices)} />
              <StatCard label="الكشوفات" value={int(a.exams)} tone="primary" />
              <StatCard label="الإعادات" value={int(a.revisits)} tone="copper" />
              <StatCard label="الخدمات والإيكو" value={int(a.extras)} />
              <StatCard label="العمليات" value={int(a.surgeries)} tone="expense" />
              <StatCard label="الإشراف (أيام)" value={int(a.supervisionDays)} />
            </div>
          )}
          <TableCard minWidth={980}>{docTable(false)}</TableCard>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button
              variant="outline"
              disabled={pdf.busy || !doctor}
              onClick={() =>
                doctor &&
                pdf.run(
                  `أعمال-${doctor.name}-${range.from}-${range.to}.pdf`,
                  "تم تصدير كشف أعمال الطبيب.",
                )
              }
            >
              <FileDown /> تصدير PDF
            </Button>
            <Button variant="outline" disabled={pdf.busy || !doctor} onClick={() => void pdf.print()}>
              <Printer /> طباعة الكشف
            </Button>
            <Button variant="ghost" onClick={onClose}>
              إغلاق
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {doctor && (
        <OfficialDocument
          ref={pdf.ref}
          settings={db.settings}
          title={`أعمال د. ${doctor.name}`}
          subtitle={`${doctor.specialty || "بدون تخصص"} — من ${dateLabel(range.from)} إلى ${dateLabel(range.to)}`}
          issuedOn={dateLabel(isoDate(new Date()))}
          orientation="landscape"
        >
          <table className="doc-table" style={{ marginBottom: 14 }}>
            <tbody>
              <tr data-pdf-break>
                {[
                  ["الإيصالات", int(a?.invoices ?? 0)],
                  ["الكشوفات", int(a?.exams ?? 0)],
                  ["الإعادات", int(a?.revisits ?? 0)],
                  ["الخدمات والإيكو", int(a?.extras ?? 0)],
                  ["العمليات", int(a?.surgeries ?? 0)],
                  ["الإشراف (أيام)", int(a?.supervisionDays ?? 0)],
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
          <table className="doc-table">{docTable(true)}</table>
          <SignatureBlock roles={["الطبيب", "المحاسب", "المدير المالي"]} />
        </OfficialDocument>
      )}
    </>
  );
}
