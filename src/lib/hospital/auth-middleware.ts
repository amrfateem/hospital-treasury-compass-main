/**
 * Every protected server function runs through this: the cookie must be a live session, and a
 * browser request that names another origin is refused (cross-site POST with the session cookie).
 */
import { createMiddleware } from "@tanstack/react-start";
import { getCookie, getRequestHeader } from "@tanstack/react-start/server";
import { originAllowed } from "./origin";

export const requireAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const origin = getRequestHeader("origin");
  if (!originAllowed(origin ?? null, getRequestHeader("host"))) {
    console.error("[alrahma] origin refused", { origin, host: getRequestHeader("host") });
    throw new Error("طلب من مصدر غير معروف.");
  }
  const { SESSION_COOKIE, userForSession } = await import("./auth.server");
  const me = userForSession(getCookie(SESSION_COOKIE));
  if (!me) throw new Error("Unauthorized");
  return next({ context: { me, userId: me.id } });
});
