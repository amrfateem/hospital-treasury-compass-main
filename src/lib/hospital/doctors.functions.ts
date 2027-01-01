import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/hospital/auth-middleware";
import { requireLevel } from "@/lib/hospital/access";
import { board } from "@/lib/hospital/board.server";
import { int, money } from "./format";

type Board = Awaited<ReturnType<typeof board>>["db"];

/** Invoices after refunds, the base of every doctor figure. */
async function nets(db: Board) {
  const { netOfRefunds } = await import("./refunds");
  return db.patientInvoices.map((i) => netOfRefunds(i, db.refunds));
}

function labelRule(rule: { mode: "percent" | "fixed"; value: number }, source: string) {
  const how =
    rule.mode === "percent" ? `${rule.value}٪ من السعر` : `${money(rule.value)} ج.م لكل مرة`;
  return source === "general"
    ? `نسبة الطبيب ${how}`
    : source === "doctor"
      ? `سعر خاص بالطبيب: ${how}`
      : `حق الخدمة: ${how}`;
}

const period = z.string().max(10);

/** Every doctor's dues and running account for a period, plus the month's share log. */
/** The period's doctors' dues, account and share log, built once per person and period. */
type DoctorPeriod = {
  rows: {
    id: string;
    active: boolean;
    name: string;
    specialty: string;
    departmentName: string;
    dues: Awaited<ReturnType<(typeof import("./finance"))["doctorDues"]>>;
    account: Awaited<ReturnType<(typeof import("./finance"))["doctorAccount"]>>;
    activity: Awaited<ReturnType<(typeof import("./finance"))["doctorActivity"]>>;
  }[];
  totals: { total: number; paid: number; remaining: number; arrears: number; balance: number };
  shareLog: {
    key: string;
    date: string;
    number: string;
    patient: string;
    doctor: string;
    service: string;
    how: string;
    amount: number | null;
    share: number;
  }[];
};
let periodCache: { key: string; value: DoctorPeriod } | null = null;

type DoctorReportRow = {
  id: string;
  name: string;
  specialty: string;
  departmentName: string;
  active: boolean;
  activity: ReturnType<(typeof import("./finance"))["doctorActivity"]>;
  paid: number;
};
let reportCache: {
  key: string;
  rows: DoctorReportRow[];
  specialties: string[];
} | null = null;

export const getDoctorDues = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z.object({ period, query: z.string().max(100), logQuery: z.string().max(100) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "doctors", "view");
    const [{ doctorDues, doctorAccount, doctorStatement, doctorActivity }, { matches }, { findDepartment }] =
      await Promise.all([import("./finance"), import("./search"), import("./constants")]);
    const { db, version } = await board(context.me);
    const key = `${context.me.id}|${version}|${data.period}`;
    let periodData = periodCache?.key === key ? periodCache.value : null;
    if (!periodData) {
      const invoices = await nets(db);
      const services = db.lists.services;
      const from = data.period.length === 4 ? `${data.period}-01-01` : `${data.period}-01`;
      const to = data.period.length === 4 ? `${data.period}-12-31` : `${data.period}-31`;
      const rows = db.doctors
        .map((d) => ({
          id: d.id,
          active: d.active,
          name: d.name,
          specialty: d.specialty,
          departmentName: findDepartment(db.departments, d.department).name,
          dues: doctorDues(d, invoices, db.doctorPayouts, data.period, services),
          account: doctorAccount(d, invoices, db.doctorPayouts, data.period, services),
          activity: doctorActivity(d, invoices, from, to, services),
        }))
        .filter(
          (r) => r.active || r.dues.total || r.dues.paid || Math.abs(r.account.balance) > 0.004,
        );
      const totals = rows.reduce(
        (s, r) => ({
          total: s.total + r.dues.total,
          paid: s.paid + r.dues.paid,
          remaining: s.remaining + r.dues.remaining,
          arrears: s.arrears + r.account.arrears,
          balance: s.balance + r.account.balance,
        }),
        { total: 0, paid: 0, remaining: 0, arrears: 0, balance: 0 },
      );
      const shareLog = db.doctors
        .flatMap((d) =>
          doctorStatement(d, invoices, data.period, services).flatMap((r) => [
            ...r.lines.map((l, i) => ({
              key: `${r.invoice.id}-${d.id}-${i}`,
              date: r.invoice.date,
              number: r.invoice.number,
              patient: r.invoice.patientName,
              doctor: d.name,
              service: l.qty > 1 ? `${l.description} ×${int(l.qty)}` : l.description,
              how: labelRule(l.rule, l.source),
              amount: l.amount as number | null,
              share: l.share,
            })),
            ...(r.surgery
              ? [
                  {
                    key: `${r.invoice.id}-${d.id}-s`,
                    date: r.invoice.date,
                    number: r.invoice.number,
                    patient: r.invoice.patientName,
                    doctor: d.name,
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
                    key: `${r.invoice.id}-${d.id}-v`,
                    date: r.invoice.date,
                    number: r.invoice.number,
                    patient: r.invoice.patientName,
                    doctor: d.name,
                    service: `إشراف ${int(r.supervisionDays)} يوم`,
                    how: "إشراف عن كل يوم إقامة",
                    amount: null,
                    share: r.supervision,
                  },
                ]
              : []),
          ]),
        )
        .sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number));
      periodData = { rows, totals, shareLog };
      periodCache = { key, value: periodData };
    }
    return {
      rows: periodData.rows
        .filter((r) => matches(data.query, r.name, r.specialty, r.departmentName))
        .map(({ id, active, dues, account, activity }) => ({
          id,
          active,
          dues,
          account,
          activity,
        })),
      totals: periodData.totals,
      shareLog: periodData.shareLog.filter((l) =>
        matches(data.logQuery, l.doctor, l.patient, l.service, l.number),
      ),
    };
  });

/** Each doctor's shares for one day (paid at the end of the shift). */
export const getDoctorDay = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ day: period }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "doctors", "view");
    const { doctorDay, doctorActivity } = await import("./finance");
    const { db } = await board(context.me);
    const invoices = await nets(db);
    return db.doctors
      .map((d) => ({
        id: d.id,
        day: doctorDay(d, invoices, db.doctorPayouts, data.day, db.lists.services),
        activity: doctorActivity(d, invoices, data.day, data.day, db.lists.services),
      }))
      .filter(
        (r) =>
          r.day.today > 0.004 ||
          r.day.due > 0.004 ||
          r.day.paidToday > 0.004 ||
          r.day.receipts > 0,
      )
      .sort((a, b) => b.day.due - a.day.due);
  });

/** One doctor's account for the pay dialog. */
export const getDoctorAccount = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().max(60), period }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "doctors", "view");
    const { doctorAccount, doctorDues } = await import("./finance");
    const { db } = await board(context.me);
    const doctor = db.doctors.find((d) => d.id === data.id);
    if (!doctor) return null;
    const invoices = await nets(db);
    return {
      account: doctorAccount(doctor, invoices, db.doctorPayouts, data.period, db.lists.services),
      current: doctorDues(doctor, invoices, db.doctorPayouts, data.period, db.lists.services),
    };
  });

/** Doctors' work report for an arbitrary date range and specialty (exams, revisits, extras, surgeries). */
export const getDoctorReport = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        from: z.string().max(10),
        to: z.string().max(10),
        specialty: z.string().max(100),
        query: z.string().max(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "doctors", "view");
    const [{ doctorActivity }, { matches }, { findDepartment }] = await Promise.all([
      import("./finance"),
      import("./search"),
      import("./constants"),
    ]);
    const { db, version } = await board(context.me);
    const key = `${context.me.id}|${version}|${data.from}|${data.to}`;
    let report = reportCache?.key === key ? reportCache : null;
    if (!report) {
      const invoices = await nets(db);
      const services = db.lists.services;
      const rows = db.doctors
        .map((d) => ({
          id: d.id,
          name: d.name,
          specialty: d.specialty,
          departmentName: findDepartment(db.departments, d.department).name,
          active: d.active,
          activity: doctorActivity(d, invoices, data.from, data.to, services),
          paid:
            Math.round(
              db.doctorPayouts
                .filter((p) => p.doctorId === d.id && p.date >= data.from && p.date <= data.to)
                .reduce((s, p) => s + p.amount, 0) * 100,
            ) / 100,
        }))
        .filter((r) => r.active || r.activity.invoices > 0 || r.activity.total > 0 || r.paid > 0);
      report = {
        key,
        rows,
        specialties: [...new Set(db.doctors.map((d) => d.specialty).filter(Boolean))].sort((a, b) =>
          a.localeCompare(b, "ar"),
        ),
      };
      reportCache = report;
    }
    const rows = report.rows.filter(
      (r) =>
        (data.specialty === "all" || r.specialty === data.specialty) &&
        matches(data.query, r.name, r.specialty),
    );
    const totals = rows.reduce(
      (s, r) => ({
        doctors: s.doctors + 1,
        exams: s.exams + r.activity.exams,
        revisits: s.revisits + r.activity.revisits,
        extras: s.extras + r.activity.extras,
        surgeries: s.surgeries + r.activity.surgeries,
        total: s.total + r.activity.total,
        paid: s.paid + r.paid,
      }),
      { doctors: 0, exams: 0, revisits: 0, extras: 0, surgeries: 0, total: 0, paid: 0 },
    );
    return { rows, totals, specialties: report.specialties };
  });

/** One doctor's statement and work counts for an arbitrary date range. */
export const getDoctorRangeStatement = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().max(60), from: z.string().max(10), to: z.string().max(10) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context, "doctors", "view");
    const { doctorActivity, doctorStatementRange } = await import("./finance");
    const { db } = await board(context.me);
    const doctor = db.doctors.find((d) => d.id === data.id);
    if (!doctor) return { rows: [], activity: null };
    const invoices = await nets(db);
    return {
      rows: doctorStatementRange(doctor, invoices, data.from, data.to, db.lists.services),
      activity: doctorActivity(doctor, invoices, data.from, data.to, db.lists.services),
    };
  });

/** One doctor's statement for a month (its printable report too). */
export const getDoctorStatement = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().max(60), period }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context, "doctors", "view");
    const { doctorStatement, doctorDues, doctorAccount } = await import("./finance");
    const { db } = await board(context.me);
    const doctor = db.doctors.find((d) => d.id === data.id);
    if (!doctor) return { rows: [], dues: null, account: null };
    const invoices = await nets(db);
    return {
      rows: doctorStatement(doctor, invoices, data.period, db.lists.services),
      dues: doctorDues(doctor, invoices, db.doctorPayouts, data.period, db.lists.services),
      account: doctorAccount(doctor, invoices, db.doctorPayouts, data.period, db.lists.services),
    };
  });
