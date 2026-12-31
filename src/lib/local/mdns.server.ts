/**
 * Advertises the hospital name on the local network (mDNS) so devices can type
 * http://alrahma.local instead of an IP address.
 *
 * Only routable IPv4 addresses are published: a Windows PC also has link-local 169.254
 * adapters, IPv6 link-local addresses and virtual switches (Hyper-V/WSL/VMware). Publishing
 * those makes a client pick one that cannot be reached, so the name appears broken. The
 * address is re-read on every answer, so a DHCP change needs no restart.
 */
import { networkInterfaces } from "node:os";

/** Interfaces that are never the hospital LAN. */
const VIRTUAL =
  /v-?ethernet|virtual|vmware|hyper-?v|loopback|wsl|docker|tailscale|zerotier|bluetooth|npcap|tap/i;

/** LAN IPv4 addresses, best first; empty when the PC is offline. */
export function lanAddresses(): string[] {
  const good: string[] = [];
  const rest: string[] = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    if (VIRTUAL.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      if (a.address.startsWith("169.254.")) continue;
      // 192.168/10 are LAN; 172.16-31 is usually a virtual switch, so it goes last.
      (/^192\.168\.|^10\./.test(a.address) ? good : rest).push(a.address);
    }
  }
  return [...new Set([...good, ...rest])];
}

type Record = { name: string; type: "A"; ttl: number; data: string };
type Rinfo = { address: string; port: number };
type Mdns = {
  on(
    event: "query",
    cb: (query: { questions?: { name: string; type: string }[] }, rinfo: Rinfo) => void,
  ): void;
  respond(packet: { answers: Record[] }, rinfo?: Rinfo): void;
  destroy(cb?: () => void): void;
};

/** Starts answering A queries for `host`; returns the stop function. */
export async function startMdns(host: string, port: number): Promise<() => void> {
  const name = host.toLowerCase().replace(/\.$/, "");
  const mod = await import("multicast-dns");
  const createMdns = (mod.default ?? mod) as unknown as (opts?: object) => Mdns;
  // Multi-homed Windows (Wi-Fi + Hyper-V/WSL) otherwise sends multicast on the wrong interface.
  const lan = lanAddresses();
  const server = createMdns(
    lan.length ? { bind: "0.0.0.0", interface: lan[0] } : { bind: "0.0.0.0" },
  );
  const answers = (): Record[] =>
    lanAddresses().map((ip) => ({ name, type: "A", ttl: 120, data: ip }));
  const announce = () => {
    const list = answers();
    if (list.length) server.respond({ answers: list });
  };
  server.on("query", (query, rinfo) => {
    const asked = (query.questions ?? []).some(
      (q) => q.name.toLowerCase().replace(/\.$/, "") === name,
    );
    if (!asked) return;
    const list = answers();
    if (!list.length) return;
    server.respond({ answers: list });
    if (rinfo?.port && rinfo.port !== 5353) server.respond({ answers: list }, rinfo);
  });
  announce();
  const timer = setInterval(announce, 60_000);
  timer.unref?.();
  const addresses = lanAddresses();
  console.log(
    addresses.length
      ? `[alrahma] http://${host} resolves here on ${addresses.join(", ")} (port ${port})`
      : `[alrahma] no LAN network found — http://${host} is not reachable from other devices yet`,
  );
  return () => {
    clearInterval(timer);
    server.destroy();
  };
}
