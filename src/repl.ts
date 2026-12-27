import repl from "node:repl";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Database } from "@axfab/pocket-db";
import { createDbCloser, wrapDatabase } from "./db.js";
import { replWriter } from "./writer.js";

export interface StartReplOptions {
  db: Database;
  dbPath: string;
}

const HISTORY_FILE = join(homedir(), ".pocket_shell_history");

/**
 * Starts the interactive REPL described in SPECS.md §3-4: a real Node
 * `repl`, not a custom command language, with `db` injected in scope
 * (mongo-shorthand courtesy of {@link wrapDatabase}) and a writer that
 * pretty-prints query results (§4.2).
 */
export function startRepl({ db, dbPath }: StartReplOptions): repl.REPLServer {
  const close = createDbCloser(db);

  console.log(`pocket-shell — connected to ${dbPath}`);
  console.log('"db" is ready. Try: db.getCollections(), db.<collection>.find(), db.stats(), db.verify(), .help, .exit\n');

  // Process-level signal handlers are registered BEFORE repl.start() prints
  // the first prompt: without a listener, Node leaves SIGINT/SIGTERM to their
  // default action and the kernel kills the process on the spot, without
  // close(). Registering them after the prompt left a window where a signal
  // sent as soon as the prompt appeared (scripts, tests) killed the process
  // and left the lock file behind.
  //
  // In a non-TTY session (input piped or redirected, e.g. in a script or a
  // test harness), there's no raw-mode interception, so a SIGINT reaches the
  // process directly and — without a handler — kills it before `close()` can
  // run, same as an unhandled SIGTERM would (verified empirically: without
  // this, bash reports the child "Interrupt"ed rather than exiting cleanly).
  // Registering both this and the server-level handler below covers
  // interactive and piped sessions alike; createDbCloser()'s idempotence
  // means it's safe even on the rare TTY where both end up firing.
  process.on("SIGINT", () => {
    close();
    process.exit(0);
  });

  // SIGTERM (e.g. `kill`) always reaches the process normally, TTY or not.
  process.on("SIGTERM", () => {
    close();
    process.exit(0);
  });

  const server = repl.start({
    prompt: "pocket-shell> ",
    useGlobal: false,
    ignoreUndefined: true,
    writer: replWriter,
  });

  server.context["db"] = wrapDatabase(db);

  server.setupHistory(HISTORY_FILE, (err) => {
    if (err) {
      console.error(`Warning: could not persist REPL history (${HISTORY_FILE}): ${err.message}`);
    }
  });

  // ".exit", or Ctrl+D closing stdin: the "exit" event fires either way.
  // Always close the database first (SPECS.md §7) so a clean shutdown never
  // leaves a stale lock file behind.
  server.on("exit", () => {
    close();
    process.exit(0);
  });

  // In an interactive TTY session, the REPL's own raw-mode terminal handling
  // intercepts Ctrl+C and re-emits it as this "SIGINT" event on the server
  // instance instead of letting it reach the process as a real OS signal.
  // Kept deliberately simple: a single Ctrl+C closes the database and exits,
  // same as ".exit" — no mongosh-style "press twice" affordance, since
  // SPECS.md only asks for a clean shutdown.
  server.on("SIGINT", () => {
    close();
    process.exit(0);
  });

  return server;
}
