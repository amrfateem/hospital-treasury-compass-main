import { createFileRoute } from "@tanstack/react-router";

/**
 * The first load: the small document arrives at once so the app is usable. The receipts and cash
 * movements stay on the server (every screen reads them through a server function), so they are
 * stripped here and their chunk keys are never sent to a device.
 */
export const Route = createFileRoute("/api/hospital-state")({
  server: { handlers: {
    POST: async ({ request }) => {
      const { SESSION_COOKIE, userForSession } = await import("@/lib/hospital/auth.server");
      const part = (request.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
      const me = userForSession(part ? decodeURIComponent(part.slice(SESSION_COOKIE.length + 1)) : undefined);
      if (!me) return new Response("Unauthorized", { status: 401 });
      const origin = request.headers.get("origin");
      if (origin && origin !== new URL(request.url).origin) return new Response("Forbidden", { status: 403 });
      let input: { since?: number; version?: number };
      try { input = await request.json() as typeof input; }
      catch { return new Response("Bad request", { status: 400 }); }
      if (!input || typeof input !== "object") return new Response("Bad request", { status: 400 });
      if (input.since !== undefined && (!Number.isSafeInteger(input.since) || input.since < 0)) return new Response("Bad version", { status: 400 });
      const [{ readState, changedKeysSince }, { viewFor }, { pickChunks }, { parseKey, SERVER_ONLY_SET }] = await Promise.all([
        import("@/lib/hospital/state.server"), import("@/lib/hospital/ops"), import("@/lib/hospital/chunks.view"),
        import("@/lib/hospital/chunks"),
      ]);
      const { db, version } = await readState();
      const headers = { "Cache-Control": "no-store", "Vary": "Cookie" };
      const viewed = viewFor(db, me);
      const { patientInvoices: _invoices, transactions: _transactions, ...core } = viewed;
      const { isTestMode } = await import("@/lib/local/paths.server");
      const test = isTestMode();

      if (input.since === undefined) {
        return Response.json({ ok: true, me, version, test, db: { ...core, patientInvoices: [], transactions: [] } }, { headers });
      }
      if (input.since === version) return Response.json({ ok: true, full: false, me, version, test, chunks: {} }, { headers });
      if (input.since > version) return Response.json({ ok: true, full: true, me, version, test }, { headers });
      const keys = (await changedKeysSince(input.since))?.filter((k) => !SERVER_ONLY_SET.has(parseKey(k).name));
      if (!keys) return Response.json({ ok: true, full: true, me, version, test }, { headers });
      return Response.json({ ok: true, full: false, me, version, test, chunks: pickChunks(viewed, keys) }, { headers });
    },
  } },
});
