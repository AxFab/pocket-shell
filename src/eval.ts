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
    // Base the sandbox on Object.create(globalThis) rather than a bare object
    // literal: any property the eval'd code reads that isn't set directly on
    // the sandbox (process, Buffer, setTimeout, console, ...) falls through
    // the prototype chain to the real global, matching what code typed into
    // the interactive REPL already sees. Only "db" needs to be set directly.
    // (The `typeof globalThis` cast just gives Object.create's otherwise-`any`
    // result a concrete type — it's already what's at runtime, nothing new.)
    const sandbox = Object.assign(Object.create(globalThis) as typeof globalThis, { db: wrapDatabase(db) });
    const context = vm.createContext(sandbox);
    const script = new vm.Script(code, { filename: "pocket-shell-eval" });
    const result: unknown = script.runInContext(context);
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
