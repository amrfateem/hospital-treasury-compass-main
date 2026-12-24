/** Same-host check for raw API routes and server functions (the session cookie is sent cross-site over https). */

function hostName(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().split(":")[0] ?? "";
}

export function originAllowed(
  origin: string | null,
  hostHeader: string | null | undefined,
): boolean {
  if (!origin) return true;
  let originName = "";
  try {
    originName = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  const host = hostName(hostHeader);
  const configured = (process.env["ALRAHMA_HOST"] ?? "alrahma.local").toLowerCase().split(":")[0];
  const local = new Set(["127.0.0.1", "localhost", "::1", configured]);
  return (
    !!originName && (originName === host || (local.has(originName) && (local.has(host) || !host)))
  );
}
