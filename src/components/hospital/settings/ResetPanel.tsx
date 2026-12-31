import {
  CalendarX2,
  Database,
  Download,
  FlaskConical,
  Loader2,
  RotateCcw,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { int, isoDate } from "@/lib/hospital/format";
import { getDataCounts } from "@/lib/hospital/money.functions";

import { clearPeriodRange, previewClearPeriod } from "@/lib/hospital/clear-period.functions";
import { setTestModeNow } from "@/lib/hospital/test-mode.functions";
import { RestorePoints } from "./RestorePoints";
import {
  resetSystem,
  resetSystemParts,
  useHospitalDB,
  useHospitalSession,
  type ResetMode,
  type ResetPart,
} from "@/lib/hospital/store";
import { RESET_PARTS } from "@/lib/hospital/ops";
import { loadHospital } from "@/lib/hospital/store";

const CONFIRM_WORD = "تصفير";
const CLEAR_WORD = "حذف";

/** "YYYY-MM-DD" for today and n days back, in the same Cairo day the server uses. */
function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDate(d);
}

interface Preview {
  groups: { name: string; label: string; count: number; amount: number }[];
  count: number;
  amount: number;
  closedYear: number | null;
}

export function ResetPanel() {
  const db = useHospitalDB();
  const { me, version, test } = useHospitalSession();
  const { data: totals } = useQuery({
    queryKey: ["data-counts", version],
    queryFn: () =>
      getDataCounts(),
  });
  const owner = me?.role === "admin";
  const [mode, setMode] = useState<ResetMode | "parts" | null>(null);
  const [parts, setParts] = useState<ResetPart[]>(RESET_PARTS.map((p) => p.id));
  const [typed, setTyped] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [range, setRange] = useState({ from: daysAgo(6), to: isoDate(new Date()) });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewTyped, setPreviewTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const restoreDbRef = useRef<HTMLInputElement>(null);
  const [dbUpload, setDbUpload] = useState<{ file: File; typed: string; progress: number } | null>(
    null,
  );
  const updateRef = useRef<HTMLInputElement>(null);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);

  const counts: [string, number][] = [
    ["موظف", db.employees.length],
    ["قيد خزينة", totals?.transactions ?? 0],
    ["فاتورة مريض", totals?.patientInvoices ?? 0],
    ["فاتورة مورد", db.supplierInvoices.length],
    ["أصل", db.assets.length],
  ];

  async function download() {
    let blob: Blob;
    {
      const res = await fetch("/api/backup", { credentials: "include" });
      if (!res.ok) {
        toast.error("تعذّر تنزيل النسخة الاحتياطية — هذه الصفحة لمدير المستشفى.");
        return;
      }
      blob = await res.blob();
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `نسخة-احتياطية-المستشفى-${isoDate(new Date())}.json`;
    a.click();
    // Some WebView builds cancel the download if the blob URL is revoked in the same task.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("تم تنزيل النسخة الاحتياطية.");
  }

  async function upload(file: File) {
    try {
      const text = await file.text();
      {
        const res = await fetch("/api/backup", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: text,
        });
        const body = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !body.ok) throw new Error(body.error ?? "تعذّرت الاستعادة.");
      }
      await loadHospital();
      toast.success("تمت استعادة النسخة الاحتياطية.");
    } catch (e) {
      toast.error(
        e instanceof Error && e.message ? e.message : "الملف ليس نسخة احتياطية صحيحة لهذا النظام.",
      );
    }
  }

  async function openPreview() {
    if (range.from > range.to) {
      toast.error("تاريخ البداية بعد تاريخ النهاية.");
      return;
    }
    setBusy(true);
    try {
      const p = (
        await previewClearPeriod({ data: range })
      ) as Preview;
      if (!p.count) {
        toast.info("لا توجد بيانات في هذه الفترة.");
        return;
      }
      setPreviewTyped("");
      setPreview(p);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذّرت المعاينة.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmClear() {
    setBusy(true);
    try {
      const r = (
        await clearPeriodRange({ data: range })
      ) as { removedFile: string | null };
      setPreview(null);
      await loadHospital();
      toast.success(
        r.removedFile
          ? "تم حذف الفترة، ونسخة بما حُذف محفوظة في مجلد النسخ الاحتياطي."
          : "تم حذف الفترة.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذّر الحذف.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleTestMode(next: boolean) {
    if (
      !next &&
      !window.confirm("سيتم حذف كل ما سُجّل في وضع التجربة والرجوع للبيانات الحقيقية. متابعة؟")
    )
      return;
    setBusy(true);
    try {
      await (setTestModeNow({ data: next }));
      toast.success(
        next
          ? "وضع التجربة يعمل — كل ما يُسجَّل الآن مؤقت."
          : "تم إيقاف وضع التجربة وحذف بياناتها.",
      );
      window.location.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذّر تغيير الوضع.");
      setBusy(false);
    }
  }

  /** Uploads with progress: the file is usually hundreds of megabytes. */
  function sendDatabase(file: File) {
    return new Promise<{
      ok?: boolean;
      error?: string;
      invoices?: number;
      movements?: number;
      patients?: number;
    }>(async (resolve, reject) => {
      
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/restore-db");
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable)
          setDbUpload((s) => (s ? { ...s, progress: Math.round((e.loaded / e.total) * 100) } : s));
      };
      xhr.onload = () => {
        try {
          resolve(JSON.parse(xhr.responseText) as never);
        } catch {
          reject(new Error("تعذّرت قراءة رد السيرفر."));
        }
      };
      xhr.onerror = () => reject(new Error("انقطع الاتصال أثناء الرفع."));
      xhr.send(file);
    });
  }

  function applyUpdate(file: File) {
    
    if (
      !window.confirm(
        "سيتم تطبيق تحديث النظام على هذا الجهاز وعلى كل الأجهزة المتصلة. هل تريد المتابعة؟",
      )
    )
      return;
    setUpdateProgress(0);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/update");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setUpdateProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      try {
        const r = JSON.parse(xhr.responseText) as {
          ok?: boolean;
          error?: string;
          version?: string;
          restarting?: boolean;
        };
        if (!r.ok) throw new Error(r.error ?? "تعذّر تطبيق التحديث.");
        toast.success(
          r.restarting
            ? `تم تثبيت الإصدار ${r.version}. جارٍ إعادة تشغيل الخدمة… ستتحدث الصفحة تلقائيًا.`
            : `تم تثبيت الإصدار ${r.version}. أعد تشغيل البرنامج لاستخدامه.`,
        );
        setTimeout(() => window.location.reload(), r.restarting ? 18000 : 1500);
      } catch (e) {
        setUpdateProgress(null);
        toast.error(e instanceof Error ? e.message : "تعذّر تطبيق التحديث.");
      }
    };
    xhr.onerror = () => {
      setUpdateProgress(null);
      toast.error("انقطع الاتصال أثناء رفع ملف التحديث.");
    };
    xhr.send(file);
  }

  async function restoreDatabase() {
    const pending = dbUpload;
    if (!pending) return;
    try {
      const r = await sendDatabase(pending.file);
      if (!r.ok) throw new Error(r.error ?? "تعذّرت الاستعادة.");
      toast.success(
        `تم استبدال البيانات: ${int(r.invoices ?? 0)} إيصال، ${int(r.movements ?? 0)} حركة، ${int(r.patients ?? 0)} ملف مريض.`,
      );
      setDbUpload(null);
      // Every cached screen belongs to the old database.
      window.location.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذّرت الاستعادة.");
      setDbUpload((s) => (s ? { ...s, progress: 0 } : s));
    }
  }

  return (
    <div className="space-y-4">
      <section className="ledger-card p-5">
        <h2 className="text-xl font-bold">النسخ الاحتياطي</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          البيانات محفوظة على سيرفر المستشفى وتظهر لحظيًا على كل الأجهزة. نزّل نسخة احتياطية دورية
          وقبل أي تصفير.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={download}>
            <Download /> تنزيل نسخة احتياطية
          </Button>
          {owner && (
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload /> استعادة من ملف
            </Button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f && window.confirm("سيتم استبدال كل البيانات الحالية بمحتوى الملف. متابعة؟"))
                void upload(f);
              e.target.value = "";
            }}
          />
        </div>
        {!owner && (
          <p className="mt-3 text-xs text-muted-foreground">
            الاستعادة والتصفير متاحان للمالك / مدير النظام فقط.
          </p>
        )}
      </section>

      {owner && <RestorePoints />}

      {owner && (
        <section className="ledger-card p-5">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <Upload className="size-5 text-primary" /> تحديث النظام
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {"اختر ملف تحديث رسمي بصيغة .rahma. يتحقق النظام من صحة الملف وتوقيعه، ثم يستبدل الملفات المتغيرة تلقائيًا ويحتفظ بنسخة من الملفات القديمة للرجوع عند الحاجة."}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={updateProgress !== null}
              onClick={() => updateRef.current?.click()}
            >
              {updateProgress !== null ? <Loader2 className="animate-spin" /> : <Upload />} اختيار
              ملف تحديث (.rahma)
            </Button>
            <input
              ref={updateRef}
              type="file"
              accept=".rahma"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) applyUpdate(f);
              }}
            />
          </div>
          {updateProgress !== null && (
            <div className="mt-3 grid gap-1 text-xs text-muted-foreground">
              <span>
                {updateProgress < 100
                  ? `جارٍ رفع ملف التحديث… ${updateProgress}%`
                  : "جارٍ التحقق والتطبيق…"}
              </span>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${updateProgress}%` }}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {owner && (
        <section className="ledger-card p-5">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <Database className="size-5 text-primary" /> استعادة قاعدة بيانات كاملة
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            يستبدل كل البيانات بملف <span className="font-mono text-xs">.sql</span> أو{" "}
            <span className="font-mono text-xs">.db</span> بنفس تركيب النظام (نسخة مصحّحة من بيانات
            المستشفى). لا يحتاج أي تحويل: الملف يُبنى في قاعدة منفصلة ويُفحص، وتُؤخذ نسخة احتياطية
            من الحالة الحالية قبل الاستبدال، وإن كان الملف غير سليم لا يتغيّر شيء.
          </p>
          <div className="mt-4">
            <Button variant="outline" onClick={() => restoreDbRef.current?.click()}>
              <Upload /> اختر ملف SQL أو قاعدة بيانات
            </Button>
            <input
              ref={restoreDbRef}
              type="file"
              accept=".sql,.db,.sqlite,application/sql,application/octet-stream"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) setDbUpload({ file: f, typed: "", progress: 0 });
              }}
            />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            الملف الأكبر من بضع مئات من الميجابايت قد يحتاج دقائق. لا تغلق النافذة أثناء الاستعادة.
          </p>
        </section>
      )}

      {owner && (
        <section className="ledger-card border-destructive/30 p-5">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <CalendarX2 className="size-5 text-destructive" /> حذف فترة زمنية
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            يحذف كل ما سُجِّل بين التاريخين فقط — الإيصالات والحركات والفواتير والورديات والحالات
            والزيارات والتحاليل والملفات المرفوعة — ويحتفظ بالأقسام والخدمات والموظفين وملفات المرضى
            المسجّلين قبل الفترة.
          </p>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="clear-from">من</Label>
              <Input
                id="clear-from"
                type="date"
                dir="ltr"
                value={range.from}
                onChange={(e) => setRange({ ...range, from: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="clear-to">إلى</Label>
              <Input
                id="clear-to"
                type="date"
                dir="ltr"
                value={range.to}
                onChange={(e) => setRange({ ...range, to: e.target.value })}
              />
            </div>
            <Button
              variant="outline"
              className="text-destructive"
              disabled={busy}
              onClick={openPreview}
            >
              {busy ? <Loader2 className="animate-spin" /> : <CalendarX2 />} معاينة ما سيُحذف
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            تُؤخذ نسخة احتياطية تلقائيًا قبل الحذف، وتُحفظ قائمة بما حُذف في مجلد النسخ الاحتياطي.
            الفترات التي تحتوي سنة مالية مقفلة مرفوضة.
          </p>
        </section>
      )}

      {owner && (
        <section className="ledger-card border-copper/40 p-5">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <FlaskConical className="size-5 text-copper" /> وضع التجربة
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            يشغّل البرنامج على نسخة من البيانات. كل ما تسجّله (إيصالات، مرضى، صرف) يظهر في كل
            الشاشات كالمعتاد لكنه في نسخة مؤقتة، وعند إيقاف الوضع تُحذف النسخة وحدها وتبقى البيانات
            الحقيقية كما هي. لا تُؤخذ نسخ احتياطية أثناء وضع التجربة.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              variant={test ? "destructive" : "outline"}
              disabled={busy}
              onClick={() => void toggleTestMode(!test)}
            >
              {busy ? <Loader2 className="animate-spin" /> : <FlaskConical />}
              {test ? "إيقاف وضع التجربة وحذف بياناتها" : "تشغيل وضع التجربة"}
            </Button>
            {test && (
              <span className="text-xs font-semibold text-copper">
                الوضع يعمل الآن على هذه الأجهزة.
              </span>
            )}
          </div>
        </section>
      )}

      {owner && (
        <section className="ledger-card border-destructive/40 p-5">
          <h2 className="text-xl font-bold text-destructive">تصفير النظام</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            البيانات الحالية: {counts.map(([label, n]) => `${int(n)} ${label}`).join(" • ")}
          </p>
          <div className="mt-4 rounded-lg border p-4">
            <p className="font-semibold">تصفير البيانات بالاختيارات</p>
            <p className="mt-1 text-xs text-muted-foreground">
              اختر الأجزاء التي تريد تصفيرها. الأطباء والخدمات وأسعارها والأقسام وأصناف المخزن
              وإعدادات المستشفى لا تُمسح أبدًا.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {RESET_PARTS.map((p) => (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm"
                >
                  <Checkbox
                    checked={parts.includes(p.id)}
                    onCheckedChange={(checked) =>
                      setParts((cur) =>
                        checked ? [...new Set([...cur, p.id])] : cur.filter((x) => x !== p.id),
                      )
                    }
                  />
                  <span>{p.label}</span>
                </label>
              ))}
            </div>
            <Button
              variant="outline"
              className="mt-3 text-destructive"
              disabled={!parts.length}
              onClick={() => setMode("parts")}
            >
              <RotateCcw /> تصفير المحدد
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            التصفير يُطبَّق على كل أجهزة المستشفى في نفس اللحظة، والأطباء والخدمات وأسعارهم محفوظون
            دائمًا.
          </p>
        </section>
      )}

      <AlertDialog
        open={!!dbUpload}
        onOpenChange={(o) => {
          if (!o && dbUpload?.progress === 0) setDbUpload(null);
        }}
      >
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader className="text-right sm:text-right">
            <AlertDialogTitle>استبدال كل البيانات بالملف؟</AlertDialogTitle>
            <AlertDialogDescription>
              {dbUpload?.file.name} — {(dbUpload ? dbUpload.file.size / 1024 / 1024 : 0).toFixed(1)}{" "}
              ميجابايت. تُؤخذ نسخة احتياطية من الوضع الحالي أولًا، ثم يستبدل الملف كل البيانات على
              كل الأجهزة.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="restore-word">
              للتأكيد اكتب كلمة <span className="font-bold text-destructive">استعادة</span>
            </Label>
            <Input
              id="restore-word"
              value={dbUpload?.typed ?? ""}
              disabled={!!dbUpload && dbUpload.progress > 0}
              onChange={(e) => setDbUpload((s) => (s ? { ...s, typed: e.target.value } : s))}
              autoComplete="off"
            />
          </div>
          {dbUpload && dbUpload.progress > 0 && (
            <div className="grid gap-1 text-xs text-muted-foreground">
              <span>
                {dbUpload.progress < 100
                  ? `جارٍ رفع الملف… ${dbUpload.progress}%`
                  : "جارٍ الفحص والاستبدال…"}
              </span>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${dbUpload.progress}%` }}
                />
              </div>
            </div>
          )}
          <AlertDialogFooter className="gap-2 sm:justify-start">
            <AlertDialogAction
              disabled={!dbUpload || dbUpload.typed.trim() !== "استعادة" || dbUpload.progress > 0}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                // The dialog stays open (with the progress bar) until the upload answers.
                e.preventDefault();
                void restoreDatabase();
              }}
            >
              {dbUpload && dbUpload.progress > 0 ? <Loader2 className="animate-spin" /> : null}{" "}
              استبدال البيانات
            </AlertDialogAction>
            <AlertDialogCancel disabled={!!dbUpload && dbUpload.progress > 0}>
              تراجع
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!preview}
        onOpenChange={(o) => {
          if (!o) {
            setPreview(null);
            setPreviewTyped("");
          }
        }}
      >
        <AlertDialogContent dir="rtl" className="max-h-[85vh] overflow-y-auto">
          <AlertDialogHeader className="text-right sm:text-right">
            <AlertDialogTitle>
              ما سيُحذف من {range.from} إلى {range.to}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {int(preview?.count ?? 0)} سجل
              {(preview?.amount ?? 0) !== 0 ? ` بإجمالي ${int(preview?.amount ?? 0)} ج.م` : ""}
              {preview?.closedYear != null
                ? ` — سنة ${preview.closedYear} مقفلة، لذلك سيُرفض الحذف. أعد فتح السنة أولًا.`
                : " — راجع القائمة قبل التأكيد."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th className="py-2 text-right font-medium">النوع</th>
                  <th className="py-2 text-left font-medium">العدد</th>
                  <th className="py-2 text-left font-medium">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {(preview?.groups ?? []).map((g) => (
                  <tr key={g.name} className="border-b last:border-0">
                    <td className="py-1.5">{g.label}</td>
                    <td className="num py-1.5 text-left">{int(g.count)}</td>
                    <td className="num py-1.5 text-left">{g.amount ? int(g.amount) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="clear-word">
              للتأكيد اكتب كلمة <span className="font-bold text-destructive">{CLEAR_WORD}</span>
            </Label>
            <Input
              id="clear-word"
              value={previewTyped}
              onChange={(e) => setPreviewTyped(e.target.value)}
              autoComplete="off"
            />
          </div>
          <AlertDialogFooter className="gap-2 sm:justify-start">
            <AlertDialogAction
              disabled={
                busy || previewTyped.trim() !== CLEAR_WORD || (preview?.closedYear ?? null) !== null
              }
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void confirmClear()}
            >
              {busy ? <Loader2 className="animate-spin" /> : null} حذف الفترة نهائيًا
            </AlertDialogAction>
            <AlertDialogCancel>تراجع</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!mode}
        onOpenChange={(o) => {
          if (!o) {
            setMode(null);
            setTyped("");
          }
        }}
      >
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader className="text-right sm:text-right">
            <AlertDialogTitle>
              {mode === "parts" ? "تصفير الأجزاء المحددة؟" : "تصفير كل البيانات؟"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              لا يمكن التراجع عن هذه الخطوة. الأطباء والخدمات وأسعارها سيظلون محفوظين. يُنصح بتنزيل
              نسخة احتياطية أولًا.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="reset-word">
              للتأكيد اكتب كلمة <span className="font-bold text-destructive">{CONFIRM_WORD}</span>
            </Label>
            <Input
              id="reset-word"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
            />
          </div>
          <AlertDialogFooter className="gap-2 sm:justify-start">
            <AlertDialogAction
              disabled={typed.trim() !== CONFIRM_WORD}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                const ok =
                  mode === "parts" ? resetSystemParts(parts) : mode ? resetSystem(mode) : false;
                if (ok) toast.success("تم تصفير الأجزاء المحددة مع حفظ الأطباء والأسعار.");
                setMode(null);
                setTyped("");
              }}
            >
              تأكيد التصفير
            </AlertDialogAction>
            <AlertDialogCancel>تراجع</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
