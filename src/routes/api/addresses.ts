import { createFileRoute } from "@tanstack/react-router";

/**
 * Addresses other PCs can use to reach this server. The handler runs on the server,
 * so the LAN IPs are the server's own, not the browser's (clients call it through the server).
 */
export const Route = createFileRoute("/api/addresses")({
  server: {
    handlers: {
      GET: async () => {
        const { existsSync, readFileSync } = await import("node:fs");
        const { join } = await import("node:path");
        const { lanAddresses } = await import("@/lib/local/mdns.server");
        const host = process.env["ALRAHMA_HOST"] || "alrahma.local";
        const tls = !!process.env["NITRO_SSL_CERT"];
        const port = Number(process.env["PORT"] || (tls ? 443 : 80));
        const suffix = port === 80 || port === 443 ? "" : `:${port}`;
        const scheme = tls ? "https" : "http";
        const ips = lanAddresses();
        const https = [`${scheme}://${host}${suffix}`, ...ips.map((ip) => `${scheme}://${ip}${suffix}`)];
        let urls = https;
        const dataDir = process.env["ALRAHMA_DATA_DIR"];
        if (dataDir) {
          try {
            const marker = join(dataDir, "server-http-port.json");
            if (existsSync(marker)) {
              const httpPort = Number(JSON.parse(readFileSync(marker, "utf8")).port) || 80;
              const httpSuffix = httpPort === 80 ? "" : `:${httpPort}`;
              urls = ips.length
                ? [
                    // Direct IP works with no DNS at all; the nip.io name resolves through public
                    // DNS for phones. Android cannot resolve .local/mDNS names at all.
                    ...ips.map((ip) => `http://${ip}${httpSuffix}`),
                    ...ips.map((ip) => `http://alrahma.${ip}.nip.io${httpSuffix}`),
                  ]
                : [`http://${host}${httpSuffix}`];
            }
          } catch {
            /* keep HTTPS list */
          }
        }
        return Response.json({ host, port, urls });
      },
    },
  },
});
