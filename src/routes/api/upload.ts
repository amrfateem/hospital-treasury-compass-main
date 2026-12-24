import { createFileRoute } from "@tanstack/react-router";
import { mkdirSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname } from "node:path";
import { get, run } from "@/lib/local/db.server";
import { SESSION_COOKIE, userForSession } from "@/lib/hospital/auth.server";
import { safeFilePath } from "@/lib/hospital/files.server";
import { can, type Section } from "@/lib/hospital/permissions";

const MAX_BYTES = 15 * 1024 * 1024;
const MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

async function removeFile(path: string) {
  const { unlink } = await import("node:fs/promises");
  await unlink(path).catch(() => undefined);
}

function cookieToken(request: Request): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  const part = header.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  return part ? decodeURIComponent(part.slice(SESSION_COOKIE.length + 1)) : undefined;
}

export const Route = createFileRoute("/api/upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const me = userForSession(cookieToken(request));
        if (!me) return new Response("Unauthorized", { status: 401 });
        const { originAllowed } = await import("@/lib/hospital/origin");
        if (!originAllowed(request.headers.get("origin"), request.headers.get("host")))
          return new Response("Forbidden", { status: 403 });
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const row = get<{ path: string; user_id: string; expires_at: number }>(
          "SELECT path, user_id, expires_at FROM upload_tokens WHERE token = ?",
          token,
        );
        if (!row || row.user_id !== me.id || row.expires_at < Date.now())
          return new Response("Upload expired", { status: 401 });
        const [kind, ownerId] = row.path.split("/");
        const section: Section = kind === "employee" ? "hr" : "patients";
        if (!ownerId || !can(me, section, "add")) return new Response("Forbidden", { status: 403 });
        const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
        if (!MIME.includes(type)) return new Response("Unsupported type", { status: 415 });
        if (Number(request.headers.get("content-length") || 0) > MAX_BYTES)
          return new Response("Bad size", { status: 413 });
        if (!request.body) return new Response("Bad size", { status: 413 });
        const full = safeFilePath(row.path);
        mkdirSync(dirname(full), { recursive: true });
        // Stream to disk: buffering the body first let an oversized upload exhaust memory before
        // the size check ran.
        const out = await open(full, "w");
        let size = 0;
        let completed = false;
        try {
          const reader = request.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            size += value.byteLength;
            if (size > MAX_BYTES) return new Response("Bad size", { status: 413 });
            await out.write(value);
          }
          if (size < 1) return new Response("Bad size", { status: 413 });
          run("DELETE FROM upload_tokens WHERE token = ?", token);
          completed = true;
          return Response.json({ ok: true, path: row.path, size });
        } finally {
          await out.close().catch(() => undefined);
          if (!completed) {
            await removeFile(full);
            run("DELETE FROM upload_tokens WHERE token = ?", token);
          }
        }
      },
    },
  },
});
