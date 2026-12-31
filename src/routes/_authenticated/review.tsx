import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  History,
  MessageSquareWarning,
  RotateCcw,
  ScanSearch,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DeptBadge, KindBadge, PageHeader, StatCard } from "@/components/hospital/ui";
import {
  EmptyRow,
  FilterBar,
  HeadRow,
  matches,
  MonthYearPicker,
  Pager,
  SearchBox,
  TableCard,
  Td,
  Th,
  usePdfExport,
} from "@/components/hospital/kit";
import { OfficialDocument, SignatureBlock } from "@/components/hospital/OfficialDocument";
import { StatusBadge } from "@/components/hospital/orders/StatusBadge";
import { findDepartment } from "@/lib/hospital/constants";
import { getReview } from "@/lib/hospital/review.functions";
import { getInvoiceBriefs } from "@/lib/hospital/money.functions";

import { reviewState, type ReviewState } from "@/lib/hospital/review-state";
import { dateLabel, int, isoDate, money, monthLabel, periodOf } from "@/lib/hospital/format";
import {
  can,
  clearReview,
  listLabel,
  findBox,
  ROLE_LABELS,
  reviewTransaction,
  SECTIONS,
  TX_SOURCE_LABELS,
  useHospitalDB,
  useHospitalSession,
  type HospitalDB,
  type Transaction,
} from "@/lib/hospital/store";

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [
      { title: "المراجعة الداخلية | مستشفى الرحمة التخصصي" },
      {
        name: "description",
        content:
          "مراجعة كل حركة مالية وتسجيل ملاحظة، وسجل كامل لكل عملية على النظام.",
      },
      { property: "og:title", content: "المراجعة الداخلية | مستشفى الرحمة التخصصي" },
      {
        property: "og:description",
        content: "رقابة داخلية: مراجعة الحركات وسجل العمليات.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReviewPage,
});

function ReviewPage() {
  const { me } = useHospitalSession();
  const db = useHospitalDB();
  if (!me) return null;
  const seeReview = can(me, "review", "view");
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="المراجعة والرقابة"
        title="المراجعة الداخلية"
        description="المراجع يسجل ملاحظة على أي حركة مالية، وكل عملية على النظام مسجلة باسم من قام بها ووقتها."
      />
      <Tabs defaultValue={seeReview ? "tx" : "approvals"} dir="rtl">
        <TabsList className="mb-6 flex h-auto w-full justify-start gap-1 overflow-x-auto bg-muted p-1">
          {seeReview && (
            <TabsTrigger value="tx" className="flex-none gap-1.5">
              <ScanSearch className="size-4" /> مراجعة الحركات المالية
            </TabsTrigger>
          )}
          {seeReview && (
            <TabsTrigger value="log" className="flex-none gap-1.5">
              <History className="size-4" /> سجل العمليات
            </TabsTrigger>
          )}
        </TabsList>
        {seeReview && (
          <TabsContent value="tx">
            <TxReview canEdit={can(me, "review", "edit")} />
          </TabsContent>
        )}
        {seeReview && (
          <TabsContent value="log">
            <AuditLog />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

const STATE_LABELS: Record<ReviewState, string> = {
  pending: "لم تُراجع",
  approved: "معتمدة",
  flagged: "عليها ملاحظات",
  changed: "تغيّرت بعد المراجعة",
};

function TxReview({ canEdit }: { canEdit: boolean }) {
  const db = useHospitalDB();
  const [period, setPeriod] = useState(() => periodOf(new Date()));
  const [state, setState] = useState<"all" | ReviewState>("pending");
  const [query, setQuery] = useState("");
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const pdf = usePdfExport();

  const { version } = useHospitalSession();
  const [pageIndex, setPageIndex] = useState(0);
  useEffect(() => setPageIndex(0), [period, state, query]);
  const { data } = useQuery({
    queryKey: ["review", version, period, state, query, pageIndex],
    queryFn: () =>
      getReview({ data: { period, state, query, page: pageIndex } }),
  });
  const counts = data?.counts ?? { pending: 0, approved: 0, flagged: 0, changed: 0 };
  const rows = data?.rows ?? [];
  const flagged = data?.flagged ?? [];

  return (
    <div>
      <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,12.5rem),1fr))] gap-4">
        <StatCard label="لم تُراجع" value={int(counts.pending)} icon={ScanSearch} tone="copper" />
        <StatCard label="معتمدة" value={int(counts.approved)} icon={CheckCircle2} tone="income" />
        <StatCard
          label="عليها ملاحظات"
          value={int(counts.flagged)}
          icon={MessageSquareWarning}
          tone="expense"
        />
        <StatCard
          label="تغيّرت بعد المراجعة"
          value={int(counts.changed)}
          icon={AlertTriangle}
          tone="expense"
        />
      </div>
      <FilterBar>
        <MonthYearPicker period={period} onChange={setPeriod} allowAll />
        <Select value={state} onValueChange={(v) => setState(v as typeof state)}>
          <SelectTrigger className="bg-card md:w-52" aria-label="حالة المراجعة">
            <SelectValue />
          </SelectTrigger>
          <SelectContent dir="rtl">
            <SelectItem value="all">كل الحالات</SelectItem>
            {(Object.keys(STATE_LABELS) as ReviewState[]).map((s) => (
              <SelectItem key={s} value={s}>
                {STATE_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="البيان، رقم الإيصال أو الموظف"
          className="md:flex-1"
        />
        <Button
          variant="outline"
          disabled={pdf.busy}
          onClick={() =>
            pdf.run(`تقرير-ملاحظات-المراجعة-${period}.pdf`, "تم تصدير تقرير الملاحظات.")
          }
        >
          <FileDown /> تقرير الملاحظات
        </Button>
      </FilterBar>

      <TableCard minWidth={900}>
        <thead>
          <HeadRow>
            <Th>التاريخ</Th>
            <Th>رقم الإيصال</Th>
            <Th>النوع</Th>
            <Th>البيان</Th>
            <Th>الخزينة / بواسطة</Th>
            <Th num>المبلغ</Th>
            <Th>المراجعة</Th>
            <Th className="w-48" />
          </HeadRow>
        </thead>
        <tbody>
          {rows.map((t) => {
            const st = reviewState(db, t);
            const r = db.reviews[t.id];
            return (
              <tr key={t.id} className="border-b align-top last:border-0 hover:bg-muted/50">
                <Td num className="text-right">
                  {dateLabel(t.date)}
                </Td>
                <Td className="font-mono text-xs">
                  <span dir="ltr">{t.receiptId}</span>
                </Td>
                <Td>
                  <KindBadge kind={t.kind} />
                </Td>
                <Td>
                  <p>{t.description}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <DeptBadge id={t.department} />
                    <span className="text-[10px] text-muted-foreground">
                      {TX_SOURCE_LABELS[t.source]}
                    </span>
                  </div>
                </Td>
                <Td className="text-xs">
                  <p>{findBox(db, t.boxId).name}</p>
                  {t.by && <p className="text-muted-foreground">{t.by}</p>}
                </Td>
                <Td num className="font-semibold">
                  {money(t.amount)}
                </Td>
                <Td>
                  <StatusBadge
                    status={st === "approved" ? "paid" : st === "pending" ? "pending" : "rejected"}
                    label={STATE_LABELS[st]}
                  />
                  {r && (
                    <p className="mt-1 max-w-48 text-[10px] text-muted-foreground">
                      {r.by}
                      {r.note ? ` — ${r.note}` : ""}
                      {st === "changed" ? ` (كان ${money(r.amount)})` : ""}
                    </p>
                  )}
                </Td>
                <Td>
                  {canEdit &&
                    (noteFor === t.id ? (
                      <form
                        className="flex gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (reviewTransaction(t.id, "flagged", note)) {
                            toast.success("تم تسجيل الملاحظة.");
                            setNoteFor(null);
                          }
                        }}
                      >
                        <Input
                          autoFocus
                          className="h-8 text-xs"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="الملاحظة"
                          aria-label="الملاحظة"
                        />
                        <Button size="sm" type="submit" variant="destructive">
                          حفظ
                        </Button>
                      </form>
                    ) : (
                      <div className="flex flex-wrap justify-end gap-1">
                        {st !== "approved" && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => reviewTransaction(t.id, "approved")}
                          >
                            <CheckCircle2 /> اعتماد
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-expense"
                          onClick={() => {
                            setNote(r?.note ?? "");
                            setNoteFor(t.id);
                          }}
                        >
                          <MessageSquareWarning /> ملاحظة
                        </Button>
                        {r && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label="إلغاء المراجعة"
                            title="إلغاء المراجعة"
                            onClick={() => clearReview(t.id)}
                          >
                            <RotateCcw />
                          </Button>
                        )}
                      </div>
                    ))}
                </Td>
              </tr>
            );
          })}
          {!rows.length && <EmptyRow cols={8} text="لا توجد حركات بهذه الحالة في الفترة." />}
        </tbody>
      </TableCard>
      <Pager
        page={data?.page ?? 0}
        pages={data?.pages ?? 1}
        total={data?.total ?? 0}
        setPage={setPageIndex}
      />

      <OfficialDocument
        ref={pdf.ref}
        settings={db.settings}
        title="تقرير ملاحظات المراجعة الداخلية"
        subtitle={period === "all" ? "كل الفترات" : `شهر ${monthLabel(period)}`}
        issuedOn={dateLabel(isoDate(new Date()))}
        orientation="landscape"
      >
        <table className="doc-table">
          <thead>
            <tr data-pdf-break>
              <th>التاريخ</th>
              <th>رقم الإيصال</th>
              <th>البيان</th>
              <th>المبلغ</th>
              <th>الحالة</th>
              <th>الملاحظة</th>
              <th>المراجع</th>
            </tr>
          </thead>
          <tbody>
            {flagged.map((t) => (
              <tr key={t.id} data-pdf-break>
                <td>{dateLabel(t.date)}</td>
                <td dir="ltr">{t.receiptId}</td>
                <td className="text-start">{t.description}</td>
                <td>{money(t.amount)}</td>
                <td>{STATE_LABELS[reviewState(db, t)]}</td>
                <td className="text-start">{db.reviews[t.id]?.note ?? ""}</td>
                <td>{db.reviews[t.id]?.by ?? ""}</td>
              </tr>
            ))}
            {!flagged.length && (
              <tr data-pdf-break>
                <td colSpan={7}>لا توجد ملاحظات في هذه الفترة.</td>
              </tr>
            )}
          </tbody>
        </table>
        <SignatureBlock roles={["المراجع الداخلي", "المدير المالي", "مدير المستشفى"]} />
      </OfficialDocument>
    </div>
  );
}

const SECTION_LABEL: Record<string, string> = {
  ...Object.fromEntries(SECTIONS.map((s) => [s.key, s.label])),
  system: "إدارة النظام",
};
const timeFmt = new Intl.DateTimeFormat("ar-EG", { dateStyle: "short", timeStyle: "short" });

function AuditLog() {
  const db = useHospitalDB();
  const [user, setUser] = useState("all");
  const [section, setSection] = useState("all");
  const [day, setDay] = useState("");
  const [query, setQuery] = useState("");
  const users = useMemo(
    () => [...new Map(db.auditLog.map((e) => [e.byId, e.by])).entries()],
    [db.auditLog],
  );
  const rows = useMemo(
    () =>
      db.auditLog
        .filter(
          (e) =>
            (user === "all" || e.byId === user) &&
            (section === "all" || e.section === section) &&
            (!day || isoDate(new Date(e.at)) === day) &&
            matches(query, e.summary, e.by),
        )
        .slice()
        .reverse()
        .slice(0, 500),
    [db.auditLog, user, section, day, query],
  );
  return (
    <div>
      <FilterBar>
        <Select value={user} onValueChange={setUser}>
          <SelectTrigger className="bg-card md:w-48" aria-label="المستخدم">
            <SelectValue />
          </SelectTrigger>
          <SelectContent dir="rtl">
            <SelectItem value="all">كل المستخدمين</SelectItem>
            {users.map(([id, name]) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={section} onValueChange={setSection}>
          <SelectTrigger className="bg-card md:w-56" aria-label="القسم">
            <SelectValue />
          </SelectTrigger>
          <SelectContent dir="rtl">
            <SelectItem value="all">كل الأقسام</SelectItem>
            {Object.entries(SECTION_LABEL).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
          className="bg-card md:w-44"
          aria-label="اليوم"
        />
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="ابحث في العمليات"
          className="md:flex-1"
        />
      </FilterBar>
      <TableCard minWidth={860}>
        <thead>
          <HeadRow>
            <Th>الوقت</Th>
            <Th>المستخدم</Th>
            <Th>القسم</Th>
            <Th>العملية</Th>
          </HeadRow>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className="border-b last:border-0 hover:bg-muted/50">
              <Td num className="text-right text-xs">
                {timeFmt.format(new Date(e.at))}
              </Td>
              <Td>
                <p className="font-medium">{e.by}</p>
                <p className="text-[10px] text-muted-foreground">{ROLE_LABELS[e.role]}</p>
              </Td>
              <Td className="text-xs">{SECTION_LABEL[e.section] ?? e.section}</Td>
              <Td className="text-sm">{e.summary}</Td>
            </tr>
          ))}
          {!rows.length && <EmptyRow cols={4} text="لا توجد عمليات مسجلة بهذه الفلاتر." />}
        </tbody>
      </TableCard>
      <p className="mt-2 text-[11px] text-muted-foreground">
        يعرض آخر ٥٠٠ عملية مطابقة — يحتفظ النظام بآخر ٣٬٠٠٠ عملية.
      </p>
    </div>
  );
}
