import { createFileRoute } from "@tanstack/react-router";
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";

const MAX_BYTES = 200 * 1024 * 1024;

/**
 * Internal ".rahma" update upload. Owner only: the package signature and every file hash are
 * checked before any file is replaced; a rollback backup is kept. In service mode the server
 * exits with a failure code so WinSW restarts it with the new files.
 */
export const Route = createFileRoute("/api/update")({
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
        const { originAllowed } = await import("@/lib/hospital/origin");
        if (!originAllowed(request.headers.get("origin"), request.headers.get("host")))
          return new Response("Forbidden", { status: 403 });
        const { dataDir, isTestMode } = await import("@/lib/local/paths.server");
        if (isTestMode()) return new Response("Test mode", { status: 409 });
        if (Number(request.headers.get("content-length") || 0) > MAX_BYTES)
          return new Response("Too large", { status: 413 });
        if (!request.body) return new Response("Empty", { status: 400 });

        const upload = join(dataDir(), `update-upload-${randomBytes(6).toString("hex")}.rahma`);
        try {
          const out = await open(upload, "w");
          let size = 0;
          try {
            const reader = request.body.getReader();
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!value) continue;
              size += value.byteLength;
              if (size > MAX_BYTES) return new Response("Too large", { status: 413 });
              await out.write(value);
            }
          } finally {
            await out.close().catch(() => undefined);
          }
          if (size < 100) return new Response("Empty", { status: 400 });
          try {
            const { applyRahmaUpdate } = await import("@/lib/local/update.server");
            const result = applyRahmaUpdate(upload);
            const restarting = process.env["ALRAHMA_SERVICE"] === "1";
            if (restarting) setTimeout(() => process.exit(1), 1500);
            return Response.json({ ok: true, ...result, restarting });
          } catch (e) {
            return Response.json(
              { ok: false, error: e instanceof Error ? e.message : "تعذّر تطبيق التحديث." },
              { status: 400 },
            );
          }
        } finally {
          rmSync(upload, { force: true });
        }
      },
    },
  },
});
