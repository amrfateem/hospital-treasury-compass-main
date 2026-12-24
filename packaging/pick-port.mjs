import { createServer } from "node:net";

/** True when we can bind the port ourselves (so another program is not using it). */
export function portFree(port, host = "0.0.0.0") {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.unref();
    probe.once("error", () => resolve(false));
    probe.listen({ port, host, exclusive: true }, () => probe.close(() => resolve(true)));
  });
}

/** Ordered fallback ports inside the firewall range opened by the installer (8443-8462). */
export const HTTPS_FALLBACKS = Array.from({ length: 20 }, (_, i) => 8443 + i);

/** First free port: the usual one first, then the fallback range. */
export async function pickFreePort(preferred, fallbacks = HTTPS_FALLBACKS) {
  const seen = new Set();
  for (const port of [preferred, ...fallbacks]) {
    const n = Number(port);
    if (!Number.isInteger(n) || n < 1 || n > 65535 || seen.has(n)) continue;
    seen.add(n);
    if (await portFree(n)) return n;
  }
  throw new Error("لا يوجد منفذ شبكة متاح لتشغيل السيرفر.");
}
