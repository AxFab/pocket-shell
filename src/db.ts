import type { Collection, Database } from "@axfab/pocket-db";

/** `db` as exposed inside the REPL/eval context: the real Database plus `db.<collection>` shorthand. */
export type DbProxy = Database & Record<string, Collection>;

/**
 * Property names that must never fall through to `db.collection(name)`,
 * even though they aren't declared on the `Database` instance itself.
 *
 * "then" is the classic footgun for this Proxy pattern: something checking
 * whether a value is thenable (`typeof value.then === "function"`) would
 * otherwise silently create/touch a collection literally named "then".
 */
const RESERVED_PROPS = new Set(["then"]);

/**
 * Wraps a pocket-db `Database` so `db.users` works as shorthand for
 * `db.collection("users")`, mongosh-style — see SPECS.md §3.
 *
 * Implemented as a plain `Proxy`, no dependency needed: any property that
 * already exists on the database (methods, getters, inherited members) is
 * forwarded as-is; anything else is treated as a collection name.
 */
export function wrapDatabase(db: Database): DbProxy {
  return new Proxy(db as unknown as Record<PropertyKey, unknown>, {
    get(target, prop) {
      if (typeof prop === "symbol" || RESERVED_PROPS.has(prop) || prop in target) {
        return Reflect.get(target, prop);
      }
      return (target as unknown as Database).collection(prop);
    },
  }) as DbProxy;
}

/**
 * Closes `db`, tolerating being called more than once — the REPL's `exit`
 * event, a SIGINT/SIGTERM handler, and normal end-of-eval cleanup can all
 * race to close the same database, and pocket-db's `close()` isn't
 * documented as idempotent.
 */
export function createDbCloser(db: Database): () => void {
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    try {
      db.close();
    } catch (err) {
      // A failure here shouldn't prevent the process from exiting; surface
      // it but don't throw out of a shutdown path.
      console.error(`Warning: failed to close database cleanly: ${(err as Error).message}`);
    }
  };
}
