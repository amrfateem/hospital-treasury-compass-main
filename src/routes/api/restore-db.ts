import { createFileRoute } from "@tanstack/react-router";
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";

/** Bigger than any dump we expect, small enough that a wrong file cannot fill the disk. */
const MAX_BYTES = 4 * 1024 * 1024 * 1024;

/**
 * Replaces the whole database with an uploaded `.sql` dump or `.db` file of the same structure.
 * Owner only, streamed to disk (never buffered), built into a separate database and checked
 * before the live file is swapped. The current database is backed up first.
 */
export const Route = createFileRoute("/api/restore-db")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { SESSION_COOKIE, userForSession } = await import("@/lib/hospital/auth.server");
        const cookie = (request.headers.get("cookie") ?? "")
          .split(/;\s*/)
          .find((c) => c.startsWith(`${SESSION_COOKIE}=`));
        const token = cookie
          ? decodeURIComponent(cookie.slice(SESSION_COOKIE.length + 1))
          : undefined;
        const me = userForSession(token);
        if (!me) return new Response("Unauthorized", { status: 401 });
        if (me.role !== "admin") return new Response("Forbidden", { status: 403 });
        const origin = request.headers.get("origin");
        if (origin && origin !== new URL(request.url).origin)
          return new Response("Forbidden", { status: 403 });

        const [{ licenseStatus }, { dataDir, isTestMode }] = await Promise.all([
          import("@/lib/license/license.server"),
          import("@/lib/local/paths.server"),
        ]);
        if (!licenseStatus().active) return new Response("Inactive licence", { status: 403 });
        // The sandbox is a copy of the live file; replacing it would look like a real restore.
        if (isTestMode()) return new Response("Test mode", { status: 409 });

        const declared = Number(request.headers.get("content-length") || 0);
        if (declared > MAX_BYTES) return new Response("Too large", { status: 413 });
        if (!request.body) return new Response("Empty", { status: 400 });

        const upload = join(dataDir(), `restore-upload-${randomBytes(6).toString("hex")}`);
        const out = await open(upload, "w");
        let size = 0;
        try {
          const reader = request.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            size += value.byteLength;
            if (size > MAX_BYTES) {
              await out.close();
              rmSync(upload, { force: true });
              return new Response("Too large", { status: 413 });
            }
            await out.write(value);
          }
        } finally {
          await out.close().catch(() => undefined);
        }
        if (size < 1000) {
          rmSync(upload, { force: true });
          return new Response("Empty", { status: 400 });
        }

        try {
          const { importDatabase } = await import("@/lib/local/sql-restore.server");
          const summary = await importDatabase(upload, { token });
          return Response.json({ ok: true, ...summary });
        } catch (e) {
          return Response.json(
            { ok: false, error: e instanceof Error ? e.message : "تعذّرت الاستعادة." },
            { status: 400 },
          );
        } finally {
          rmSync(upload, { force: true });
        }
      },
    },
  },
});
