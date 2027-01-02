import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  BedDouble,
  BookOpen,
  CalendarDays,
  FlaskConical,
  FolderHeart,
  Loader2,
  Plus,
  Receipt,
  Scissors,
  ShieldAlert,
  Stethoscope,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DeptBadge, KindBadge } from "@/components/hospital/ui";
import { MoneyAtAGlance } from "@/components/hospital/dashboard/MoneyAtAGlance";
import { HOSPITAL } from "@/lib/hospital/constants";
import { dateLabel, int, isoDate, money, monthLabel, periodOf } from "@/lib/hospital/format";
import { getDashboard } from "@/lib/hospital/dashboard.functions";

import type { DashboardData } from "@/lib/hospital/dashboard.server";
import { can, isDeskRole } from "@/lib/hospital/permissions";
import { computeMonthlyPayroll, isEmployedInPeriod, sumPayroll } from "@/lib/hospital/payroll-tax";
import { useHospitalDB, useHospitalSession } from "@/lib/hospital/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "لوحة التحكم المالية | مستشفى الرحمة التخصصي" },
      {
        name: "description",
        content:
          "نظام محاسبة وضرائب وحركة خزينة مستشفى الرحمة التخصصي موزعًا على خمسة مراكز تكلفة.",
      },
      { property: "og:title", content: "لوحة التحكم المالية | مستشفى الرحمة التخصصي" },
      {
        property: "og:description",
        content: "الإيرادات والمصروفات والأجور والضرائب لأقسام المستشفى في مكان واحد.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const START_STEPS = [
  {
    to: "/settings",
    title: "بيانات المستشفى والأقسام",
    hint: "العنوان والرقم الضريبي ومراجعة الأقسام والبنود",
  },
  { to: "/treasury", title: "الرصيد الافتتاحي", hint: "سجّل رصيد الخزينة الحالي كقيد إيراد" },
  { to: "/payroll", title: "إضافة الموظفين", hint: "الأجر الثابت والمتغير لكل موظف" },
  { to: "/billing", title: "أول فاتورة مريض", hint: "تُسجَّل تلقائيًا في الخزينة" },
] as const;

const hourGreeting = (h: number) => (h < 12 ? "صباح الخير" : "مساء الخير");
const todayFmt = new Intl.DateTimeFormat("ar-EG", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** Simple daily home: today's work, quick receipt entry, and shortcuts for ICU / operations. */
function TodayBanner({
  period,
  today: stats,
  month,
  cash,
}: {
  period: string;
  today: DashboardData["today"];
  month: DashboardData["month"];
  cash: DashboardData["cash"];
}) {
  const { me } = useHospitalSession();
  const canAddBill = !!me && can(me, "billing", "add");
  const canSeeBill = !!me && can(me, "billing", "view");
  const canPatients = !!me && can(me, "patients", "view");
  const canTreasury = !!me && can(me, "treasury", "view");
  return (
    <>
      <section className="hero-banner mb-6 p-6 md:p-8">
        <div className="relative z-10 grid gap-6 lg:grid-cols-[1.1fr_minmax(0,25rem)] lg:items-center">
          <div>
            <span className="hero-chip">
              <CalendarDays className="size-3.5" /> {todayFmt.format(new Date())}
            </span>
            <h1 className="mt-4 text-3xl font-bold tracking-tight md:text-4xl">
              {hourGreeting(new Date().getHours())}
              {me ? `، ${me.name.split(" ")[0]}` : ""}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed opacity-85">
              {HOSPITAL.name} — سجّل إيصال المريض في ثوانٍ، وتابع شغل اليوم والشهر من مكان واحد.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            {canAddBill && (
              <Link
                to="/billing"
                search={{ new: "clinics" }}
                className="flex items-center gap-4 rounded-2xl bg-card p-4 text-foreground shadow-lg transition-transform hover:-translate-y-0.5"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                  <Plus className="size-7" />
                </span>
                <span className="min-w-0">
                  <span className="block text-lg font-bold">إيصال مريض جديد</span>
                  <span className="block text-xs text-muted-foreground">
                    اضغط للبدء — اختر القسم والخدمة ثم اطبع
                  </span>
                </span>
              </Link>
            )}
            {canAddBill && (
              <div className="grid grid-cols-3 gap-2">
                <Link
                  to="/billing"
                  search={{ new: "clinics" }}
                  className="hero-action justify-center"
                >
                  <Stethoscope className="size-4 shrink-0" />
                  <span>العيادات</span>
                </Link>
                <Link to="/billing" search={{ new: "lab" }} className="hero-action justify-center">
                  <FlaskConical className="size-4 shrink-0" />
                  <span>المعمل</span>
                </Link>
                <Link
                  to="/billing"
                  search={{ new: "surgery" }}
                  className="hero-action justify-center"
                >
                  <Scissors className="size-4 shrink-0" />
                  <span>العمليات</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      {canTreasury && (
        <Link
          to="/treasury"
          className="ledger-card lift group mb-6 flex flex-col gap-4 border-primary/25 bg-primary/5 p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-center gap-4">
            <span className="stat-icon size-12 shrink-0 text-primary">
              <Wallet className="size-6" />
            </span>
            <div className="min-w-0">
              <p className="text-lg font-bold">الخزينة وحركة النقدية</p>
              <p className="text-xs text-muted-foreground">
                الرصيد الحالي والإيراد والمصروف اليومي — أهم صفحة يومية
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {!(me && isDeskRole(me.role)) && (
              <>
                <div className="rounded-lg border bg-card px-3 py-2">
                  <span className="block text-[11px] text-muted-foreground">الخزينة الرئيسية</span>
                  <b className="num block text-base">{money(cash.main)}</b>
                </div>
                <div className="rounded-lg border bg-card px-3 py-2">
                  <span className="block text-[11px] text-muted-foreground">خزنة العناية</span>
                  <b className="num block text-base">{money(cash.icu)}</b>
                </div>
              </>
            )}
            <span className="inline-flex items-center gap-1 px-1 text-sm font-semibold text-primary">
              فتح
              <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" />
            </span>
          </div>
        </Link>
      )}

      <section className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {canSeeBill && (
          <Link to="/billing" search={{ view: "today" }} className="block">
            <WorkCard
              icon={Receipt}
              label="إيصالات اليوم"
              value={`${int(stats.receipts)} إيصال`}
              hint={`محصّل اليوم ${money(stats.paid)}`}
            />
          </Link>
        )}
        {canSeeBill && (
          <Link to="/billing" search={{ view: "month" }} className="block">
            <WorkCard
              icon={CalendarDays}
              label="شغل هذا الشهر"
              value={`${int(month.receipts)} إيصال`}
              hint={`محصّل الشهر ${money(month.paid)} — ${monthLabel(period)}`}
            />
          </Link>
        )}
        {canPatients && (
          <Link to="/patients" className="block">
            <WorkCard
              icon={FolderHeart}
              label="ملفات المرضى"
              value="المتابعة والتحصيل"
              hint="كل مريض وإيصالاته والمتبقي عليه"
            />
          </Link>
        )}
        {canSeeBill && (
          <Link to="/admissions" className="block">
            <WorkCard
              icon={BedDouble}
              label="المرضى المقيمون"
              value={`${int(stats.inpatients)} مريض الآن`}
              hint="دخول وخروج وحساب الإقامة"
            />
          </Link>
        )}
      </section>
    </>
  );
}

function WorkCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="ledger-card lift group flex h-full flex-col gap-4 p-5">
      <div className="flex items-center gap-3">
        <span className="stat-icon shrink-0 text-primary">
          <Icon className="size-5" />
        </span>
        <span className="break-normal text-sm font-semibold text-foreground">{label}</span>
      </div>
      <div className="min-w-0">
        <p className="break-normal font-display text-xl font-bold leading-snug">{value}</p>
        <p className="mt-1 break-normal text-xs leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-primary">
        فتح
        <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" />
      </span>
    </div>
  );
}

/** Tells the director / finance manager when this month has money movements to look at. */
function ControlNotice({ alerts }: { alerts: DashboardData["alerts"] }) {
  if (!alerts.length) return null;
  return (
    <Link
      to="/control"
      className="ledger-card lift mb-8 flex items-center gap-3 border-expense/30 bg-expense/5 p-5"
    >
      <span className="stat-icon bg-expense/10 text-expense">
        <ShieldAlert className="size-5" />
      </span>
      <span className="flex-1">
        <span className="block font-semibold">{int(alerts.length)} تنبيه رقابة مهم الشهر ده</span>
        <span className="block text-xs text-muted-foreground">
          {alerts
            .slice(0, 2)
            .map((a) => a.title)
            .join(" • ")}
        </span>
      </span>
      <span className="text-sm font-semibold text-primary">افتح صفحة الرقابة</span>
    </Link>
  );
}

function Dashboard() {
  const { me, version } = useHospitalSession();
  const db = useHospitalDB();
  const period = periodOf(new Date());
  const today = isoDate(new Date());
  // Only the payroll strip still needs the small document; everything money-related comes from
  // the server, which owns the ledger.
  const staff = db.employees.filter((e) => isEmployedInPeriod(e.hireDate, period));
  const payroll = sumPayroll(
    staff.map((e) => computeMonthlyPayroll(e.fixedSalary, e.variableSalary, db.settings)),
  );
  const { data, isError, error, refetch } = useQuery({
    queryKey: ["dashboard", version, today],
    queryFn: () =>
      getDashboard(),
    enabled: !!me,
  });
  if (!data)
    return (
      <div className="mx-auto max-w-7xl py-24 text-center">
        {isError ? (
          <>
            <p className="text-sm font-semibold">تعذّر تحميل الملخص.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {error instanceof Error ? error.message : ""}
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
              إعادة المحاولة
            </Button>
          </>
        ) : (
          <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> جارٍ تجهيز الملخص…
          </p>
        )}
      </div>
    );
  const deptStats = data.depts;
  const maxDept = Math.max(1, ...deptStats.map((x) => Math.max(x.inn, x.out)));
  const isEmpty = data.empty;
  const canSetup = !!me && can(me, "settings", "edit");
  const showPayroll = !!me && can(me, "payroll", "view");
  const showDetails =
    !!me &&
    (can(me, "treasury", "view") ||
      can(me, "accounting", "view") ||
      can(me, "reports", "view") ||
      showPayroll);

  return (
    <div className="mx-auto max-w-7xl">
      <TodayBanner period={period} today={data.today} month={data.month} cash={data.cash} />
      <ControlNotice alerts={data.alerts} />

      {isEmpty && canSetup && (
        <section className="ledger-card mb-8 p-5">
          <h2 className="text-xl font-bold">ابدأ تشغيل النظام</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            النظام فارغ وجاهز. ابدأ بهذه الخطوات بالترتيب:
          </p>
          <ol className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {START_STEPS.map((step, i) => (
              <li key={step.to}>
                <Link
                  to={step.to}
                  className="flex h-full items-start gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-primary hover:bg-secondary/40"
                >
                  <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                    {int(i + 1)}
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{step.title}</span>
                    <span className="block text-xs text-muted-foreground">{step.hint}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {showDetails && (
        <section>
          <div className="ledger-card flex items-center justify-between gap-4 p-5">
            <span className="flex items-center gap-3">
              <span className="stat-icon shrink-0 text-primary">
                <BookOpen className="size-5" />
              </span>
              <span>
                <span className="block font-bold">ملخص مالي وتفاصيل أكثر</span>
                <span className="block text-xs text-muted-foreground">
                  الخزينة، الإيرادات والمصروفات، مراكز التكلفة، آخر الحركات والأجور
                </span>
              </span>
            </span>
          </div>

          <div className="mt-6">
            <MoneyAtAGlance
              today={today}
              showTreasury={!!me && can(me, "treasury", "view")}
              showTotals={!!me && (can(me, "accounting", "view") || can(me, "expenses", "view"))}
              cash={data.cash}
              totals={data.totals}
              hasBanks={data.hasBanks}
            />

            <div className="grid gap-6 lg:grid-cols-5">
              <section className="ledger-card p-5 lg:col-span-3">
                <div className="mb-5 flex items-center justify-between">
                  <h2 className="text-xl font-bold">مراكز التكلفة هذا الشهر</h2>
                  <div className="flex gap-3 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <span className="size-2 rounded-full bg-income" /> داخل
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="size-2 rounded-full bg-expense" /> خارج
                    </span>
                  </div>
                </div>
                <div className="space-y-5">
                  {!deptStats.length && (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      لا توجد حركات على الأقسام هذا الشهر.
                    </p>
                  )}
                  {deptStats.map(({ id, inn, out, net }) => {
                    return (
                      <div key={id}>
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                          <DeptBadge id={id} />
                          <span
                            className={cn(
                              "num font-bold",
                              net >= 0 ? "text-income" : "text-expense",
                            )}
                          >
                            {money(net)}
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-income"
                              style={{ width: `${(inn / maxDept) * 100}%` }}
                            />
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-expense"
                              style={{ width: `${(out / maxDept) * 100}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="ledger-card p-5 lg:col-span-2">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-xl font-bold">آخر الحركات</h2>
                  <Link
                    to="/treasury"
                    className="flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    الخزينة <ArrowLeft className="size-3.5" />
                  </Link>
                </div>
                <ul className="divide-y">
                  {data.recent.slice(0, 7).map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="break-normal text-sm font-medium">{t.description}</p>
                        <p className="num text-[11px] text-muted-foreground">{dateLabel(t.date)}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={cn(
                            "num text-sm font-bold",
                            t.kind === "in" ? "text-income" : "text-expense",
                          )}
                        >
                          {t.kind === "in" ? "+" : "−"}
                          {money(t.amount)}
                        </span>
                        <KindBadge kind={t.kind} />
                      </div>
                    </li>
                  ))}
                  {!data.recent.length && (
                    <li className="py-8 text-center text-sm text-muted-foreground">
                      لا توجد حركات بعد.
                    </li>
                  )}
                </ul>
              </section>
            </div>

            {showPayroll && (
              <section className="ledger-card mt-6 flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
                <div>
                  <h2 className="text-xl font-bold">أجور الشهر والضريبة والتأمينات المستحقة</h2>
                  <p className="num mt-1 text-sm text-muted-foreground">
                    صافي الأجور: {money(payroll.net)} ج.م ({int(staff.length)} موظف) • ضريبة كسب
                    العمل: {money(payroll.incomeTax)} ج.م • تأمينات (عامل + صاحب عمل):{" "}
                    {money(payroll.socialInsurance + payroll.employerInsurance)} ج.م
                  </p>
                </div>
                <Link
                  to="/payroll"
                  className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  بيان الأجور <ArrowLeft className="size-4" />
                </Link>
              </section>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
