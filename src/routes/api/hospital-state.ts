import { createFileRoute } from "@tanstack/react-router";

/**
 * First load is split: the small document arrives at once so the app is usable, and the two big
 * money collections (receipts, cash movements) follow in a second request. A device that saves
 * before they arrive would compute wrong balances, so the client blocks saves until they land.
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
      let input: { since?: number; part?: "money"; version?: number };
      try { input = await request.json() as typeof input; }
      catch { return new Response("Bad request", { status: 400 }); }
      if (!input || typeof input !== "object") return new Response("Bad request", { status: 400 });
      if (input.part !== undefined && input.part !== "money") return new Response("Bad request", { status: 400 });
      if (input.since !== undefined && (!Number.isSafeInteger(input.since) || input.since < 0)) return new Response("Bad version", { status: 400 });
      const [{ readState, changedKeysSince }, { viewFor }, { pickChunks }] = await Promise.all([
        import("@/lib/hospital/state.server"), import("@/lib/hospital/ops"), import("@/lib/hospital/chunks.view"),
      ]);
      const { db, version } = await readState();
      const headers = { "Cache-Control": "no-store", "Vary": "Cookie" };
      const viewed = viewFor(db, me);

      if (input.part === "money") {
        if (!Number.isSafeInteger(input.version) || input.version !== version)
          return Response.json({ ok: false, version }, { headers });
        return Response.json(
          { ok: true, version, patientInvoices: viewed.patientInvoices, transactions: viewed.transactions },
          { headers },
        );
      }
      if (input.since === undefined) {
        // Money collections are fetched right after; sending them here is the whole slow part.
        const { patientInvoices: _invoices, transactions: _transactions, ...core } = viewed;
        return Response.json({ ok: true, me, version, db: { ...core, patientInvoices: [], transactions: [] } }, { headers });
      }
      if (input.since === version) return Response.json({ ok: true, full: false, me, version, chunks: {} }, { headers });
      if (input.since > version) return Response.json({ ok: true, full: true, me, version }, { headers });
      const keys = await changedKeysSince(input.since);
      if (!keys) return Response.json({ ok: true, full: true, me, version }, { headers });
      return Response.json({ ok: true, full: false, me, version, chunks: pickChunks(viewed, keys) }, { headers });
    },
  } },
});
