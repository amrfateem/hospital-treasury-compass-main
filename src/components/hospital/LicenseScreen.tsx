import { KeyRound, Loader2, ShieldCheck, ShieldX } from "lucide-react";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { activateLicense } from "@/lib/license/license.functions";
import type { LicenseStatus } from "@/lib/license/license.server";

const REASON: Record<LicenseStatus["reason"], { title: string; body: string }> = {
  licensed: { title: "النسخة مفعّلة", body: "" },
  trial: { title: "نسخة تجريبية", body: "" },
  "trial-expired": {
    title: "انتهت فترة التجربة",
    body: "انتهت أيام التجربة السبعة. أرسل رقم الجهاز الظاهر بالأسفل إلى المورّد لتصلك نسخة التفعيل، ثم الصق الرقم هنا.",
  },
  tampered: {
    title: "بيانات الترخيص غير صالحة",
    body: "ملف الجهاز على هذه الفلاشة تم تعديله أو تلف. أرسل رقم الجهاز إلى المورّد لإصدار رقم تفعيل جديد.",
  },
  clock: {
    title: "تاريخ الجهاز غير صحيح",
    body: "تاريخ الويندوز يسبق آخر تشغيل للبرنامج بكثير. صحّح التاريخ من إعدادات ويندوز ثم أعد تشغيل البرنامج.",
  },
  none: {
    title: "البرنامج غير مفعّل",
    body: "أرسل رقم الجهاز الظاهر بالأسفل إلى المورّد لتصلك نسخة التفعيل.",
  },
};

/**
 * Shown instead of the app when the trial is over and no valid serial is stored. Data and backups
 * stay untouched; only the interface is locked until a serial is entered.
 */
export function LicenseScreen({
  status,
  canActivate,
}: {
  status: LicenseStatus;
  canActivate: boolean;
}) {
  const [serial, setSerial] = useState("");
  const [busy, setBusy] = useState(false);
  const activate = useServerFn(activateLicense);
  const text = REASON[status.reason];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await activate({ data: { serial } });
      toast.success("تم تفعيل النسخة.");
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذّر التفعيل.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div className="ledger-card w-full max-w-lg p-6 text-center">
        <ShieldX className="mx-auto size-12 text-destructive" />
        <h1 className="mt-3 font-display text-2xl font-bold">{text.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text.body}</p>

        <div className="mt-5 rounded-xl border bg-muted/40 p-4">
          <p className="text-xs text-muted-foreground">رقم هذا الجهاز</p>
          <p dir="ltr" className="num mt-1 select-all font-mono text-lg font-bold tracking-widest">
            {status.deviceId}
          </p>
        </div>

        {canActivate ? (
          <form onSubmit={submit} className="mt-5 space-y-3 text-start">
            <label htmlFor="license-serial" className="text-sm font-semibold">
              رقم التفعيل
            </label>
            <Input
              id="license-serial"
              value={serial}
              onChange={(e) => setSerial(e.target.value)}
              placeholder="الصق رقم التفعيل هنا"
              autoComplete="off"
              dir="ltr"
              className="font-mono text-xs"
            />
            <Button type="submit" className="w-full" disabled={busy || serial.trim().length < 20}>
              {busy ? <Loader2 className="animate-spin" /> : <KeyRound />} تفعيل النسخة
            </Button>
          </form>
        ) : (
          <p className="mt-5 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="size-4" /> التفعيل يتم من حساب مدير المستشفى.
          </p>
        )}
      </div>
    </div>
  );
}
