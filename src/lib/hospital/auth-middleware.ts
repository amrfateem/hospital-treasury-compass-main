/**
 * Every protected server function runs through this: the cookie must be a live session, and a
 * browser request that names another origin is refused (cross-site POST with the session cookie).
 */
import { createMiddleware } from "@tanstack/react-start";
import { getCookie, getRequestHeader } from "@tanstack/react-start/server";

/** Names that all mean "this installation" on the hospital network. */
function localNames() {
  const host = (process.env["ALRAHMA_HOST"] ?? "alrahma.local").toLowerCase();
  return new Set(["127.0.0.1", "localhost", "::1", host]);
}

function hostName(value: string | undefined) {
  return (value ?? "").toLowerCase().split(":")[0] ?? "";
}

export const requireAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const origin = getRequestHeader("origin");
  if (origin) {
    // Compare names, not host:port: the desktop window and the browser serialize the default port
    // differently, and 127.0.0.1 / localhost / alrahma.local all reach the same server. A request
    // from any other site is still refused.
    let originName = "";
    try {
      originName = new URL(origin).hostname.toLowerCase();
    } catch {
      originName = "";
    }
    const host = hostName(getRequestHeader("host"));
    const local = localNames();
    const same =
      !!originName &&
      (originName === host || (local.has(originName) && (local.has(host) || !host)));
    if (!same) {
      console.error("[alrahma] origin refused", { origin, host: getRequestHeader("host") });
      throw new Error("طلب من مصدر غير معروف.");
    }
  }
  const { SESSION_COOKIE, userForSession } = await import("./auth.server");
  const me = userForSession(getCookie(SESSION_COOKIE));
  if (!me) throw new Error("Unauthorized");
  return next({ context: { me, userId: me.id } });
});
