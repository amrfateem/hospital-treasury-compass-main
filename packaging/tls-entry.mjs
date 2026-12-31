/**
 * Server entry for the packaged app. Picks the first free port (443 preferred, then 8443-8462 so
 * another running program on 443 never stops the hospital system), writes the chosen port for the
 * desktop shell, starts HTTPS and a tiny HTTP-to-HTTPS redirector when port 80 is free.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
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
  try {
    rmSync(join(dataDir, "server-http-port.json"), { force: true });
  } catch {
    /* ignore stale marker */
  }
  // Phones and other LAN devices usually reject the internal root certificate, so plain HTTP on
  // port 80 serves the app through this proxy instead of redirecting to HTTPS.
  const lanCookie = (cookie) =>
    cookie
      .replace(/;\s*Secure\b/gi, "")
      .replace(/;\s*SameSite=None\b/gi, "; SameSite=Lax")
      .replace(/;\s*Partitioned\b/gi, "");
  const proxy = createServer((req, res) => {
    const headers = { ...req.headers, host: req.headers.host || "alrahma.local" };
    // The upstream server is HTTPS, so its CSRF check expects https:// origins; the browser on
    // LAN HTTP sends http:// origins. Rewrite only the origin/referer scheme.
    for (const key of ["origin", "referer"]) {
      if (typeof headers[key] === "string" && headers[key].startsWith("http://"))
        headers[key] = headers[key].replace(/^http:\/\//, "https://");
    }
    const upstream = httpsRequest(
      {
        host: "127.0.0.1",
        port,
        method: req.method,
        path: req.url || "/",
        rejectUnauthorized: false,
        headers,
      },
      (ures) => {
        const headers = { ...ures.headers };
        if (typeof headers.location === "string" && headers.location.startsWith("https://"))
          headers.location = headers.location.replace(/^https:\/\//, "http://");
        if (headers["set-cookie"])
          headers["set-cookie"] = headers["set-cookie"].map(lanCookie);
        res.writeHead(ures.statusCode || 502, headers);
        ures.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end("تعذّر الوصول للسيرفر الداخلي.");
    });
    req.pipe(upstream);
  });
  proxy.on("error", () => {});
  const httpFallbacks = Array.from({ length: 20 }, (_, i) => 8080 + i);
  const httpPort = await pickFreePort(80, httpFallbacks);
  proxy.listen(httpPort, "0.0.0.0", () => {
    try {
      writeFileSync(
        join(dataDir, "server-http-port.json"),
        JSON.stringify({ port: httpPort, at: Date.now() }),
      );
    } catch {
      /* addresses endpoint falls back to HTTPS */
    }
  });
}

await import("./index.mjs");
