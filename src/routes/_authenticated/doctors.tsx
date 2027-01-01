import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ListChecks, Pencil, ReceiptText, Stethoscope, Trash2, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
import { PageHeader, StatCard } from "@/components/hospital/ui";
import {
  DeptSelect,
  EmptyRow,
  FieldRow,
  FilterBar,
  HeadRow,
  MonthYearPicker,
  SearchBox,
  TableCard,
  Td,
  Th,
} from "@/components/hospital/kit";
import { DoctorWorkDialog } from "@/components/hospital/doctors/DoctorWorkDialog";
import { GENERAL_DEPT_ID } from "@/lib/hospital/constants";
import { getDoctorReport } from "@/lib/hospital/doctors.functions";
import { int, periodOf } from "@/lib/hospital/format";
import {
  deleteDoctor,
  newId,
  saveDoctor,
  useCan,
  useHospitalDB,
  useHospitalSession,
  type Doctor,
} from "@/lib/hospital/store";

export const Route = createFileRoute("/_authenticated/doctors")({
  head: () => ({
    meta: [
      { title: "الأطباء وأعمالهم | مستشفى الرحمة التخصصي" },
      {
        name: "description",
        content:
          "بيانات الأطباء ومتابعة أعمال كل طبيب: الكشوفات والإعادات والخدمات والعمليات والإشراف.",
      },
      { property: "og:title", content: "الأطباء وأعمالهم | مستشفى الرحمة التخصصي" },
      { property: "og:description", content: "أعمال الأطباء خلال الشهر مع كشف تفصيلي." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DoctorsPage,
});

type DoctorWorkRow = Awaited<ReturnType<typeof getDoctorReport>>["rows"][number];

function DoctorsPage() {
  const db = useHospitalDB();
  const { version } = useHospitalSession();
  const canAdd = useCan("doctors", "add");
  const canEdit = useCan("doctors");
  const [period, setPeriod] = useState(() => periodOf(new Date()));
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Doctor | "new" | null>(null);
  const [statementOf, setStatementOf] = useState<DoctorWorkRow | null>(null);
  const range = {
    from: period.length === 4 ? `${period}-01-01` : `${period}-01`,
    to: period.length === 4 ? `${period}-12-31` : `${period}-31`,
  };
  const { data } = useQuery({
    queryKey: ["doctor-work", version, range.from, range.to, query],
    queryFn: () =>
      getDoctorReport({
        data: { from: range.from, to: range.to, specialty: "all", query },
      }),
  });
  const rows = (data?.rows ?? []).filter((r) => r.active || r.activity.invoices > 0);
  const totals = rows.reduce(
    (s, r) => ({
      invoices: s.invoices + r.activity.invoices,
      exams: s.exams + r.activity.exams,
      revisits: s.revisits + r.activity.revisits,
      extras: s.extras + r.activity.extras,
      surgeries: s.surgeries + r.activity.surgeries,
    }),
    { invoices: 0, exams: 0, revisits: 0, extras: 0, surgeries: 0 },
  );

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="دورة الإيرادات"
        title="الأطباء وأعمالهم"
        description="متابعة أعمال كل طبيب من الإيصالات: الكشوفات، الإعادات، الخدمات والإيكو، العمليات، والإشراف. نسبة الطبيب تُحدد وتُسجل كمصروف من صفحة المصروفات آخر الشهر."
        actions={
          <>
            {canAdd && (
              <Button variant="outline" onClick={() => setEditing("new")}>
                <UserPlus /> طبيب جديد
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to="/doctor-reports">
                <ListChecks /> تقارير الأطباء
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/expenses">
                <ReceiptText /> تسجيل مصروف
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-4">
        <StatCard
          label="أطباء نشطون"
          value={int(db.doctors.filter((d) => d.active).length)}
          icon={Stethoscope}
        />
        <StatCard label="الإيصالات" value={int(totals.invoices)} icon={ReceiptText} />
        <StatCard label="الكشوفات" value={int(totals.exams)} tone="primary" />
        <StatCard label="الإعادات" value={int(totals.revisits)} tone="copper" />
        <StatCard label="الخدمات والإيكو" value={int(totals.extras)} />
        <StatCard label="العمليات" value={int(totals.surgeries)} tone="expense" />
      </div>

      <div className="mb-6 rounded-xl border bg-card p-4 text-sm text-muted-foreground">
        الأطباء هنا لمتابعة الأعمال فقط. نسبة الطبيب تُحسب خارجيًا وتُسجل كمصروف من صفحة{" "}
        <Link to="/expenses" className="font-semibold text-primary hover:underline">
          إدارة المصروفات
        </Link>{" "}
        آخر الشهر.
      </div>

      <FilterBar>
        <MonthYearPicker period={period} onChange={setPeriod} />
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="اسم الطبيب أو التخصص"
          className="md:flex-1"
        />
      </FilterBar>

      <TableCard minWidth={960}>
        <thead>
          <HeadRow>
            <Th>الطبيب</Th>
            <Th num>إيصالات</Th>
            <Th num>كشوفات</Th>
            <Th num>إعادات</Th>
            <Th num>خدمات إضافية</Th>
            <Th num>عمليات</Th>
            <Th num>إشراف (أيام)</Th>
            <Th className="w-36" />
          </HeadRow>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b last:border-0 hover:bg-muted/50">
              <Td>
                <p className="font-semibold">
                  د. {r.name}{" "}
                  {!r.active && (
                    <span className="text-[11px] font-normal text-muted-foreground">(موقوف)</span>
                  )}
                </p>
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
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="outline" onClick={() => setStatementOf(r)}>
                    <ListChecks /> كشف الأعمال
                  </Button>
                  {canEdit && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="تعديل"
                        onClick={() => {
                          const d = db.doctors.find((x) => x.id === r.id);
                          if (d) setEditing(d);
                        }}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="حذف"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          window.confirm(`حذف ${r.name}؟`) &&
                          deleteDoctor(r.id) &&
                          toast.success("تم الحذف.")
                        }
                      >
                        <Trash2 />
                      </Button>
                    </>
                  )}
                </div>
              </Td>
            </tr>
          ))}
          {!rows.length && <EmptyRow cols={8} text="لا يوجد أطباء أو أعمال في هذه الفترة." />}
        </tbody>
      </TableCard>

      <DoctorDialog value={editing} onClose={() => setEditing(null)} />
      <DoctorWorkDialog
        doctor={
          statementOf
            ? {
                id: statementOf.id,
                name: statementOf.name,
                specialty: statementOf.specialty,
              }
            : null
        }
        range={range}
        onClose={() => setStatementOf(null)}
      />
    </div>
  );
}

const blankDoctor = (): Doctor => ({
  id: newId(),
  name: "",
  specialty: "",
  department: GENERAL_DEPT_ID,
  phone: "",
  active: true,
  monthlySalary: 0,
  consultPercent: 0,
  surgeryFee: 0,
  supervisionPerDay: 0,
});

function DoctorDialog({ value, onClose }: { value: Doctor | "new" | null; onClose: () => void }) {
  const [d, setD] = useState<Doctor>(blankDoctor);
  useEffect(() => {
    if (value) setD(value === "new" ? blankDoctor() : { ...value });
  }, [value]);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!d.name.trim()) {
      toast.error("اكتب اسم الطبيب.");
      return;
    }
    if (
      saveDoctor({
        ...d,
        name: d.name.trim(),
        specialty: d.specialty.trim(),
      })
    ) {
      toast.success("تم حفظ بيانات الطبيب.");
      onClose();
    }
  }
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle className="font-display text-2xl">
            {value === "new" ? "طبيب جديد" : "تعديل بيانات الطبيب"}
          </DialogTitle>
          <DialogDescription>
            بيانات الطبيب للاختيار في الإيصالات ومتابعة الأعمال. لا توجد نسب أو مستحقات تلقائية.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <FieldRow label="اسم الطبيب" htmlFor="dr-name">
            <Input
              id="dr-name"
              value={d.name}
              onChange={(e) => setD({ ...d, name: e.target.value })}
            />
          </FieldRow>
          <FieldRow label="التخصص" htmlFor="dr-spec">
            <Input
              id="dr-spec"
              value={d.specialty}
              onChange={(e) => setD({ ...d, specialty: e.target.value })}
            />
          </FieldRow>
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldRow label="القسم / العيادة">
              <DeptSelect value={d.department} onChange={(v) => setD({ ...d, department: v })} />
            </FieldRow>
            <FieldRow label="الموبايل (اختياري)" htmlFor="dr-phone">
              <Input
                id="dr-phone"
                dir="ltr"
                value={d.phone ?? ""}
                onChange={(e) => setD({ ...d, phone: e.target.value })}
              />
            </FieldRow>
          </div>
          <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
            الطبيب يعمل حاليًا
            <Switch checked={d.active} onCheckedChange={(active) => setD({ ...d, active })} />
          </label>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="submit">حفظ</Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              إلغاء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
