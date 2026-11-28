import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { HeartPulse, Loader2, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/hospital/AppShell";
import { LicenseScreen } from "@/components/hospital/LicenseScreen";
import { getLicense } from "@/lib/license/license.functions";
import type { LicenseStatus } from "@/lib/license/license.server";
import { getSession, signOut as endSession } from "@/lib/hospital/session.functions";
import { setCurrentUserId } from "@/lib/hospital/current-user";
import {
  clearHospital,
  currentMe,
  loadHospital,
  startLiveSync,
  unsentCount,
  useHospitalSession,
} from "@/lib/hospital/store";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // The session is verified once per sign-in. Checking again on every tab showed an empty page
    // for the length of a server round trip; the server still re-checks every request.
    if (sessionVerified && currentMe()) return;
    const { user } = await getSession();
    if (!user) {
      sessionVerified = false;
      throw redirect({ to: "/auth", search: { redirect: location.href } });
    }
    setCurrentUserId(user.id);
    sessionVerified = true;
  },
  component: AuthedLayout,
});

let sessionVerified = false;

function FullScreen({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div className="max-w-sm text-center">{children}</div>
    </div>
  );
}

function AuthedLayout() {
  const session = useHospitalSession();
  const navigate = useNavigate();
  const [license, setLicense] = useState<LicenseStatus | null>(null);

  useEffect(() => {
    // Licence state comes from the local server; a failed check must not hide the app.
    void getLicense()
      .then(setLicense)
      .catch(() => setLicense(null));
  }, []);

  useEffect(() => {
    void loadHospital();
    return startLiveSync();
  }, []);

  async function signOut() {
    if (
      unsentCount() > 0 &&
      !window.confirm(
        "توجد تغييرات لم تصل للسيرفر بعد. ستبقى محفوظة على هذا الجهاز وتُرسل عند تسجيل دخولك مرة أخرى. هل تريد تسجيل الخروج؟",
      )
    )
      return;
    clearHospital();
    sessionVerified = false;
    await endSession();
    void navigate({ to: "/auth", search: { redirect: undefined }, replace: true });
  }

  if (session.status === "no-access")
    return (
      <FullScreen>
        <ShieldAlert className="mx-auto size-10 text-destructive" />
        <h1 className="mt-3 font-display text-2xl font-bold">لا توجد صلاحية دخول</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          حسابك غير مفعّل أو لم يُحدَّد له دور. تواصل مع مدير النظام.
        </p>
        <Button className="mt-5" variant="outline" onClick={signOut}>
          <LogOut /> تسجيل الخروج
        </Button>
      </FullScreen>
    );

  if (session.status === "error")
    return (
      <FullScreen>
        <p className="font-semibold">تعذّر الاتصال بسيرفر المستشفى.</p>
        <p className="mt-1 text-sm text-muted-foreground">
          تأكد من تشغيل السيرفر والشبكة ثم أعد المحاولة.
        </p>
        <Button className="mt-4" onClick={() => void loadHospital()}>
          <RefreshCw /> إعادة المحاولة
        </Button>
      </FullScreen>
    );

  if (session.status !== "ready")
    return (
      <FullScreen>
        <HeartPulse className="mx-auto size-10 text-primary" />
        <p className="mt-3 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> جارٍ تحميل بيانات المستشفى...
        </p>
      </FullScreen>
    );

  return (
    <>
      {license && !license.active && (
        <LicenseScreen status={license} canActivate={session.me?.role === "admin"} />
      )}
      {license?.active && license.reason === "trial" && license.trialDaysLeft <= 3 && (
        <div className="fixed bottom-3 left-3 z-50 rounded-lg bg-copper px-3 py-2 text-xs font-semibold text-white shadow-lg">
          نسخة تجريبية — باقٍ {license.trialDaysLeft} يوم
        </div>
      )}
      {(!license || license.active) && (
        <AppShell onSignOut={signOut}>
          <Outlet />
        </AppShell>
      )}
    </>
  );
}
