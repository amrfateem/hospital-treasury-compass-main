/**
 * Nitro plugin: runs when the server process starts, before any request. The window in the
 * desktop app triggers the app normally, but the Windows service mode never gets a request —
 * without this the name was not advertised until someone opened the page by IP.
 */
export default function alrahmaRuntime() {
  if (process.env["ALRAHMA_APP"] !== "1") return;
  void import("../lib/local/runtime.server")
    .then((m) => m.initRuntime())
    .then(() => import("../lib/hospital/state.server"))
    // The first device otherwise waits for the document to be read and parsed off the USB.
    .then((m) => m.readState())
    .catch((e) => console.error("[alrahma] runtime init failed", e));
}
