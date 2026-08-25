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
  console.log('"db" is ready. Try: db.getCollections(), db.<collection>.find(), db.stats(), .help, .exit\n');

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

  // The REPL's own raw-mode terminal handling intercepts Ctrl+C before it
  // becomes an OS SIGINT, so it has to be handled on the server instance
  // rather than via process.on("SIGINT"). Kept deliberately simple: a single
  // Ctrl+C closes the database and exits, same as ".exit" — no mongosh-style
  // "press twice" affordance, since SPECS.md only asks for a clean shutdown.
  server.on("SIGINT", () => {
    close();
    process.exit(0);
  });

  // Unlike Ctrl+C, SIGTERM (e.g. `kill`) still reaches the process normally.
  process.on("SIGTERM", () => {
    close();
    process.exit(0);
  });

  return server;
}
