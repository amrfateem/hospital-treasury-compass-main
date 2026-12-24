/**
 * Server entry for the packaged app. Picks the first free port (443 preferred, then 8443-8462 so
 * another running program on 443 never stops the hospital system), writes the chosen port for the
 * desktop shell, starts HTTPS and a tiny HTTP-to-HTTPS redirector when port 80 is free.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { HTTPS_FALLBACKS, pickFreePort } from "./pick-port.mjs";

const serverDir = dirname(fileURLToPath(import.meta.url));
const tlsDir = join(serverDir, "..", "tls");
const certPath = join(tlsDir, "server.crt");
const keyPath = join(tlsDir, "server.key");
const tls = existsSync(certPath) && existsSync(keyPath);

if (tls) {
  process.env["NITRO_SSL_CERT"] = readFileSync(certPath, "utf8");
  process.env["NITRO_SSL_KEY"] = readFileSync(keyPath, "utf8");
}

const preferred = Number(process.env["PORT"]) || (tls ? 443 : 80);
const fallbacks = tls
  ? HTTPS_FALLBACKS
  : preferred === 80
    ? Array.from({ length: 20 }, (_, i) => 8080 + i)
    : HTTPS_FALLBACKS;
const port = await pickFreePort(preferred, fallbacks);
process.env["PORT"] = String(port);

// The desktop shell and the internal updater read this file to know the live port.
const dataDir = process.env["ALRAHMA_DATA_DIR"] || join(serverDir, "..", "data");
try {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(
    join(dataDir, "server-port.json"),
    JSON.stringify({ port, secure: tls, pid: process.pid, at: Date.now() }),
  );
} catch {
  /* the shell can still fall back to the default port */
}

if (tls) {
  const targetPort = port === 443 ? "" : `:${port}`;
  const redirect = createServer((req, res) => {
    const host = (req.headers.host || "alrahma.local").split(":")[0];
    res.writeHead(301, { Location: `https://${host}${targetPort}${req.url || "/"}` });
    res.end();
  });
  redirect.on("error", () => {});
  redirect.listen(80);
}

await import("./index.mjs");
