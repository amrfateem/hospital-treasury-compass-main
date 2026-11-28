import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

if (process.env["ALRAHMA_APP"] === "1") {
  void import("./lib/local/runtime.server")
    .then((m) => m.initRuntime())
    .then(() => import("./lib/hospital/state.server"))
    // The first device otherwise waits for the document to be read and parsed off the USB.
    .then((m) => m.readState())
    .catch((e) => console.error("[alrahma] runtime init failed", e));
}

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/** The packaged LAN server has no compression edge; gzip the large state snapshot. */
async function compressState(request: Request, response: Response): Promise<Response> {
  if (process.env["ALRAHMA_APP"] !== "1") return response;
  if (!request.url.includes("/api/hospital-state")) return response;
  if (!(request.headers.get("accept-encoding") ?? "").includes("gzip")) return response;
  if (response.status !== 200 || !response.body || response.headers.has("content-encoding"))
    return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-encoding", "gzip");
  headers.append("vary", "Accept-Encoding");
  // Level 1: the 100MB snapshot compresses about twice as fast as the default level, and the
  // difference in size is a few MB on a LAN. The server PC is the weak machine, not the network.
  const { createGzip } = await import("node:zlib");
  const { Readable } = await import("node:stream");
  const gzip = createGzip({ level: 1 });
  const body = Readable.toWeb(
    Readable.fromWeb(response.body as never).pipe(gzip),
  ) as ReadableStream;
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

/** Basic browser hardening for every response (the LAN app has no CDN in front of it). */
function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("x-content-type-options")) headers.set("x-content-type-options", "nosniff");
  if (!headers.has("x-frame-options")) headers.set("x-frame-options", "SAMEORIGIN");
  if (!headers.has("referrer-policy")) headers.set("referrer-policy", "same-origin");
  if (!headers.has("permissions-policy"))
    headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const stateResponse = await compressState(request, response);
      return withSecurityHeaders(await normalizeCatastrophicSsrResponse(stateResponse));
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
