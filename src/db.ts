import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pocketDb, type Collection, type Database } from "@axfab/pocket-db";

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
 * Environment variable holding the key of an encrypted database. An
 * environment variable rather than an option: command-line arguments end up in
 * the shell history and are visible to other users through `ps`.
 */
export const KEY_ENV = "POCKET_SHELL_KEY";

/** A raw 32-byte key, as it is written in {@link KEY_ENV}. */
const RAW_KEY_PATTERN = /^[0-9a-f]{64}$/i;

/**
 * Opens `path` with pocket-db, using the key in {@link KEY_ENV} when it is set
 * (an empty value counts as not set).
 *
 * The key is first given to pocket-db as a passphrase. An existing file knows
 * which kind of key it needs, and pocket-db says so when it is a raw one: the
 * value is then decoded from hexadecimal. A new file is therefore always
 * created with a passphrase.
 *
 * pocket-db errors have no code, so they are told apart by message (covered by
 * tests/pocket-db-0.3.test.ts). They are rephrased because they name the
 * `encryptionKey` option, which a shell user cannot set.
 */
export function openDatabase(path: string): Database {
  const key = process.env[KEY_ENV];
  try {
    return key ? pocketDb(path, { encryptionKey: key }) : pocketDb(path);
  } catch (err) {
    const message = (err as Error).message;
    if (message.includes("is encrypted: pass the encryptionKey option")) {
      throw new Error(`the file is encrypted. Set ${KEY_ENV} to its key (see pocket-shell --help).`);
    }
    if (message.includes("is not encrypted but an encryption key was given")) {
      throw new Error(`the file is not encrypted, but ${KEY_ENV} is set. Unset it to open this file.`);
    }
    if (message.includes("invalid encryption key")) {
      throw new Error(`the key in ${KEY_ENV} is not the key of this file (or its header was modified).`);
    }
    if (key && message.includes("is encrypted with a raw key")) {
      if (RAW_KEY_PATTERN.test(key)) {
        return openWithRawKey(path, key);
      }
      throw new Error(`the file is encrypted with a raw key. Set ${KEY_ENV} to its 64 hexadecimal characters.`);
    }
    throw err;
  }
}

function openWithRawKey(path: string, key: string): Database {
  try {
    return pocketDb(path, { encryptionKey: Buffer.from(key, "hex") });
  } catch (err) {
    if ((err as Error).message.includes("invalid encryption key")) {
      throw new Error(`the key in ${KEY_ENV} is not the key of this file (or its header was modified).`);
    }
    throw err;
  }
}

/**
 * Opens `path` with pocket-db, printing a note if doing so created a new
 * file — pocket-db creates a missing file silently rather than erroring, and
 * SPECS.md §4.4 asks that this be surfaced instead of happening invisibly.
 *
 * Shared by every entry point that's allowed to create a database (the REPL,
 * `--eval`, and `import`). `export` deliberately does NOT use this — export
 * is read-only by nature, so it should never conjure an empty database out
 * of a typo'd path (see `runExport`).
 */
export function openReportingNewFile(path: string): Database {
  const isNewFile = !existsSync(path);
  const db = openDatabase(path);
  if (isNewFile) {
    console.log(`No existing database at ${resolve(path)} — created a new ${db.encrypted ? "encrypted " : ""}one.`);
  }
  reportRecovery(db, path);
  return db;
}

/**
 * Prints a warning when pocket-db had to repair `path` while opening it
 * (`db.recovered`): a previous process crashed mid-write, and what it left
 * unfinished at the end of the file was discarded — a torn record (since
 * 0.2.0) or a whole uncommitted `insertMany`/`updateMany`/`deleteMany`
 * (since 0.3.0). Comes on top of pocket-db's own `console.warn`. Goes to
 * stderr so it never pollutes `export`'s JSON on stdout.
 */
export function reportRecovery(db: Database, path: string): void {
  if (db.recovered) {
    console.error(
      `Warning: ${resolve(path)} ended with an incomplete write (a previous process likely crashed mid-write). ` +
        "pocket-db discarded that unfinished record or batch and opened the database normally.",
    );
  }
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
