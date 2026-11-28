/**
 * The redacted board for one signed-in user, shared by every server screen: the same `viewFor`
 * the client used to apply, plus the document version for cache keys.
 */
type Me = Parameters<(typeof import("./ops"))["viewFor"]>[1];

export async function board(me: Me) {
  const [{ readState }, { viewFor }] = await Promise.all([
    import("./state.server"),
    import("./ops"),
  ]);
  const { db, version } = await readState();
  return { db: viewFor(db, me), version };
}
