/** Minimal shape of `multicast-dns` (no published types); we only answer A queries. */
declare module "multicast-dns" {
  interface Query {
    questions?: { name: string; type: string }[];
  }
  interface Server {
    on(event: "query", cb: (query: Query) => void): void;
    respond(packet: {
      answers: { name: string; type: string; ttl: number; data: unknown }[];
    }): void;
    destroy(cb?: () => void): void;
  }
  function multicastDns(opts?: object): Server;
  export default multicastDns;
}
