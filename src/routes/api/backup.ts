import { createFileRoute } from "@tanstack/react-router";

/**
 * The full document as a JSON file. This does not go through the server-function serializer:
 * the ledger is far bigger than that ceiling, so the director's backup uses a plain HTTP
 * response/body, authenticated by the session cookie like /api/hospital-state.
 */
export const Route = createFileRoute("/api/backup")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { SESSION_COOKIE, userForSession } = await import("@/lib/hospital/auth.server");
        const part = (request.headers.get("cookie") ?? "")
          .split(/;\s*/)
          .find((c) => c.startsWith(`${SESSION_COOKIE}=`));
        const me = userForSession(
          part ? decodeURIComponent(part.slice(SESSION_COOKIE.length + 1)) : undefined,
        );
        if (!me) return new Response("Unauthorized", { status: 401 });
        if (me.role !== "admin") return new Response("Forbidden", { status: 403 });
        const { readState } = await import("@/lib/hospital/state.server");
        const { db } = await readState();
        return new Response(JSON.stringify(db), {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          },
        });
      },
      POST: async ({ request }) => {
        const { SESSION_COOKIE, userForSession } = await import("@/lib/hospital/auth.server");
        const part = (request.headers.get("cookie") ?? "")
          .split(/;\s*/)
          .find((c) => c.startsWith(`${SESSION_COOKIE}=`));
        const me = userForSession(
          part ? decodeURIComponent(part.slice(SESSION_COOKIE.length + 1)) : undefined,
        );
        if (!me) return new Response("Unauthorized", { status: 401 });
        if (me.role !== "admin") return new Response("Forbidden", { status: 403 });
        const { licenseStatus } = await import("@/lib/license/license.server");
        if (!licenseStatus().active)
          return Response.json(
            { ok: false, error: "النسخة غير مفعّلة — أدخل رقم التفعيل من شاشة البرنامج." },
            { status: 403 },
          );
        const { originAllowed } = await import("@/lib/hospital/origin");
        if (!originAllowed(request.headers.get("origin"), request.headers.get("host")))
          return new Response("Forbidden", { status: 403 });
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(await request.text()) as Record<string, unknown>;
        } catch {
          return Response.json(
            { ok: false, error: "الملف ليس نسخة احتياطية صحيحة لهذا النظام." },
            { status: 400 },
          );
        }
        if (
          !parsed ||
          typeof parsed !== "object" ||
          !Array.isArray(parsed["transactions"]) ||
          !Array.isArray(parsed["patientInvoices"])
        )
          return Response.json(
            { ok: false, error: "الملف ليس نسخة احتياطية صحيحة لهذا النظام." },
            { status: 400 },
          );
        const [{ runOp }, { isoDate }, { readState, saveState }] = await Promise.all([
          import("@/lib/hospital/ops"),
          import("@/lib/hospital/format"),
          import("@/lib/hospital/state.server"),
        ]);
        const now = Date.now();
        for (let attempt = 0; attempt < 6; attempt++) {
          const { db, version } = await readState();
          let next;
          try {
            next = runOp(
              db,
              "replaceAll",
              { db: parsed as unknown as typeof db },
              {
                now,
                today: isoDate(new Date(now)),
                actor: me,
              },
            );
          } catch (e) {
            return Response.json(
              { ok: false, error: e instanceof Error ? e.message : "تعذّرت الاستعادة." },
              { status: 400 },
            );
          }
          const saved = await saveState(version, db, next);
          if (saved !== null) return Response.json({ ok: true, version: saved });
        }
        return Response.json(
          { ok: false, error: "السيرفر مشغول بالحفظ — جرّب الاستعادة بعد قليل." },
          { status: 503 },
        );
      },
    },
  },
});
