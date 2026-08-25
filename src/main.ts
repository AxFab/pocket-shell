import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pocketDb } from "@axfab/pocket-db";
import { CliArgumentError, parseArgs, USAGE } from "./args.js";
import { runEval } from "./eval.js";
import { startRepl } from "./repl.js";
import { getVersion } from "./version.js";

/** Default filename when no path is given — .pdb to match this package's own file extension convention (pocket-db itself defaults to "pocket.db" when used as a library). */
const DEFAULT_DATABASE_PATH = "pocket.pdb";

/**
 * Entry point shared by the `pocket-shell` bin and by tests — kept separate
 * from `cli.ts` so it can be called with an explicit `argv` and observed
 * without spawning a process.
 *
 * Returns the process exit code the caller should use.
 */
export function run(argv: readonly string[]): number {
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    if (err instanceof CliArgumentError) {
      console.error(err.message);
      console.error("");
      console.error(USAGE);
      return 1;
    }
    throw err;
  }

  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  if (options.version) {
    console.log(getVersion());
    return 0;
  }

  const dbPath = options.path ?? DEFAULT_DATABASE_PATH;
  // pocket-db creates the file silently if it's missing (see
  // FileStorage.open) rather than erroring — SPECS.md §4.4 asks that this be
  // surfaced explicitly instead of happening invisibly, sqlite3-CLI style,
  // without requiring an interactive confirmation that would break --eval/CI use.
  const isNewFile = !existsSync(dbPath);

  let db;
  try {
    db = pocketDb(dbPath);
  } catch (err) {
    console.error(`Could not open "${dbPath}": ${(err as Error).message}`);
    return 1;
  }

  if (isNewFile) {
    console.log(`No existing database at ${resolve(dbPath)} — created a new one.`);
  }

  if (options.eval !== undefined) {
    return runEval(db, options.eval);
  }

  startRepl({ db, dbPath });
  return 0;
}
