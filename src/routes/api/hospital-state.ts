import { createFileRoute } from "@tanstack/react-router";

/**
 * The first load: the small document arrives at once so the app is usable. The receipts and cash
 * movements stay on the server (every screen reads them through a server function), so they are
 * stripped here and their chunk keys are never sent to a device.
 */
export const Route = createFileRoute("/api/hospital-state")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { SESSION_COOKIE, userForSession } = await import("@/lib/hospital/auth.server");
        const part = (request.headers.get("cookie") ?? "")
          .split(/;\s*/)
          .find((c) => c.startsWith(`${SESSION_COOKIE}=`));
        const me = userForSession(
          part ? decodeURIComponent(part.slice(SESSION_COOKIE.length + 1)) : undefined,
        );
        if (!me) return new Response("Unauthorized", { status: 401 });
        const { originAllowed } = await import("@/lib/hospital/origin");
        if (!originAllowed(request.headers.get("origin"), request.headers.get("host")))
          return new Response("Forbidden", { status: 403 });
        let input: { since?: number; version?: number };
        try {
          input = (await request.json()) as typeof input;
        } catch {
          return new Response("Bad request", { status: 400 });
        }
        if (!input || typeof input !== "object")
          return new Response("Bad request", { status: 400 });
        if (input.since !== undefined && (!Number.isSafeInteger(input.since) || input.since < 0))
          return new Response("Bad version", { status: 400 });
        const [
          { readState, changedKeysSince },
          { viewFor },
          { pickChunks },
          { parseKey, SERVER_ONLY_SET },
        ] = await Promise.all([
          import("@/lib/hospital/state.server"),
          import("@/lib/hospital/ops"),
          import("@/lib/hospital/chunks.view"),
          import("@/lib/hospital/chunks"),
        ]);
        const { db, version } = await readState();
        const headers = { "Cache-Control": "no-store", Vary: "Cookie" };
        const viewed = viewFor(db, me);
        const { patientInvoices: _invoices, transactions: _transactions, ...core } = viewed;
        const { isTestMode } = await import("@/lib/local/paths.server");
        const { get } = await import("@/lib/local/db.server");
        const test = isTestMode();
        // Changes when the database file is replaced (a restore); devices drop their cached copy.
        const epoch = String(
          get<{ value: string }>("SELECT value FROM meta WHERE key = 'epoch'")?.value ?? "0",
        );

        if (input.since === undefined) {
          return Response.json(
            {
              ok: true,
              me,
              version,
              test,
              epoch,
              db: { ...core, patientInvoices: [], transactions: [] },
            },
            { headers },
          );
        }
        if (input.since === version)
          return Response.json(
            { ok: true, full: false, me, version, test, epoch, chunks: {} },
            { headers },
          );
        if (input.since > version)
          return Response.json({ ok: true, full: true, me, version, test, epoch }, { headers });
        const keys = (await changedKeysSince(input.since))?.filter(
          (k) => !SERVER_ONLY_SET.has(parseKey(k).name),
        );
        if (!keys)
          return Response.json({ ok: true, full: true, me, version, test, epoch }, { headers });
        return Response.json(
          { ok: true, full: false, me, version, test, epoch, chunks: pickChunks(viewed, keys) },
          { headers },
        );
      },
    },
  },
});
