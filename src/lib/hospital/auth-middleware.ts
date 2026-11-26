import { createMiddleware } from "@tanstack/react-start";
import { getCookie, getRequestHeader } from "@tanstack/react-start/server";

/**
 * Every protected server function runs through this: the cookie must be a live session, and a
 * browser request that names another origin is refused (cross-site POST with the session cookie).
 */
export const requireAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const origin = getRequestHeader("origin");
  if (origin) {
    let host: string | null = null;
    try {
      host = new URL(origin).host;
    } catch {
      host = null;
    }
    if (!host || host !== getRequestHeader("host")) throw new Error("طلب من مصدر غير معروف.");
  }
  const { SESSION_COOKIE, userForSession } = await import("./auth.server");
  const me = userForSession(getCookie(SESSION_COOKIE));
  if (!me) throw new Error("Unauthorized");
  return next({ context: { me, userId: me.id } });
});
