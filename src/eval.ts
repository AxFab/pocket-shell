import vm from "node:vm";
import type { Database } from "@axfab/pocket-db";
import { createDbCloser, wrapDatabase } from "./db.js";
import { formatValue } from "./writer.js";

/**
 * Non-interactive mode (`pocket-shell ./data.pdb --eval "..."`, SPECS.md §7):
 * runs `code` with `db` in scope, prints its completion value the same way
 * the REPL would, and always closes the database before returning — this is
 * meant for CI checks and for generating reproducible demo captures, so it
 * has to be as predictable and side-effect-clean as a single REPL statement.
 *
 * Returns the process exit code to use: 0 on success, 1 if `code` threw.
 */
export function runEval(db: Database, code: string): number {
  const close = createDbCloser(db);
  try {
    const context = vm.createContext({ db: wrapDatabase(db), console });
    const script = new vm.Script(code, { filename: "pocket-shell-eval" });
    const result = script.runInContext(context);
    if (result !== undefined) {
      process.stdout.write(`${formatValue(result)}\n`);
    }
    return 0;
  } catch (err) {
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error(message);
    return 1;
  } finally {
    close();
  }
}
