import { existsSync } from "node:fs";
import type { Database, VerifyOptions, VerifyResult } from "@axfab/pocket-db";
import { CliArgumentError } from "../args.js";
import { createDbCloser, openDatabase, reportRecovery } from "../db.js";

export interface VerifyCommandOptions {
  dbPath: string;
  /** Collections to check; all of them when empty. */
  collections: string[];
  maxErrors?: number;
}

export type ParsedVerifyArgs = { help: true } | { help: false; options: VerifyCommandOptions };

export const VERIFY_USAGE = `Usage: pocket-shell verify <path> [--collection <name>]... [--max-errors <n>]

Reads and decodes every live document of <path> and reports the ones that are invalid (bad CRC, unexpected
record, undecodable body, _id/collection mismatch). Read-only, and never creates <path>. One exception:
like any open, it repairs a file left unfinished by a crash. Copy the file first if you need it untouched.

Opening a database only checks record CRCs and decodes the documents of indexed collections: a corrupt
document elsewhere would otherwise surface only when it is read. Exit code 0 when every document is valid,
1 otherwise — usable as a CI or backup sanity check.

  --collection <name>   Only check this collection. Repeat to check several. Default: all collections.
  --max-errors <n>      List at most <n> invalid documents (default 100). All are still counted.

Examples:
  pocket-shell verify ./data.pdb
  pocket-shell verify ./data.pdb --collection users --collection posts`;

/**
 * Parses `verify <path> [--collection <name>]... [--max-errors <n>]`. `argv`
 * excludes the leading "verify" token itself.
 */
export function parseVerifyArgs(argv: readonly string[]): ParsedVerifyArgs {
  let dbPath: string | undefined;
  const collections: string[] = [];
  let maxErrors: number | undefined;

  const parseMaxErrors = (value: string): number => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0) {
      throw new CliArgumentError(`--max-errors must be a non-negative integer, got: ${value}`);
    }
    return n;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;

    if (arg === "-h" || arg === "--help") {
      return { help: true };
    } else if (arg === "--collection") {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new CliArgumentError("--collection requires a name, e.g. --collection users");
      }
      collections.push(value);
      i++;
    } else if (arg.startsWith("--collection=")) {
      collections.push(arg.slice("--collection=".length));
    } else if (arg === "--max-errors") {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new CliArgumentError("--max-errors requires a number, e.g. --max-errors 20");
      }
      maxErrors = parseMaxErrors(value);
      i++;
    } else if (arg.startsWith("--max-errors=")) {
      maxErrors = parseMaxErrors(arg.slice("--max-errors=".length));
    } else if (arg.startsWith("-")) {
      throw new CliArgumentError(`Unknown option: ${arg}`);
    } else if (dbPath === undefined) {
      dbPath = arg;
    } else {
      throw new CliArgumentError(`Unexpected argument: ${arg}`);
    }
  }

  if (dbPath === undefined) {
    throw new CliArgumentError("Missing arguments: <path> is required.");
  }

  const options: VerifyCommandOptions = { dbPath, collections };
  if (maxErrors !== undefined) options.maxErrors = maxErrors;
  return { help: false, options };
}

/** Human-readable report of a pocket-db `VerifyResult`. */
export function formatVerifyReport(result: VerifyResult): string {
  const lines: string[] = [];
  for (const c of result.collections) {
    lines.push(`  ${c.name}: ${c.documentCount} document(s), ${c.errorCount} invalid`);
  }
  if (result.errors.length > 0) {
    lines.push("", "Invalid documents:");
    for (const e of result.errors) {
      lines.push(`  ${e.collection} ${e.id} @${e.offset}: ${e.message}`);
    }
    if (result.truncated) {
      lines.push(`  ... ${result.errorCount - result.errors.length} more not listed (see --max-errors)`);
    }
  }
  lines.push(
    "",
    result.ok
      ? `OK — ${result.documentCount} document(s) verified.`
      : `FAILED — ${result.errorCount} invalid document(s) out of ${result.documentCount}.`,
  );
  return lines.join("\n");
}

/**
 * Runs `pocket-shell verify`: a thin CLI over pocket-db's `db.verify()`
 * (added in 0.2.1). Like `export`, never creates a database.
 */
export function runVerify(options: VerifyCommandOptions): number {
  if (!existsSync(options.dbPath)) {
    console.error(`Could not verify "${options.dbPath}": no such file. (verify never creates a database.)`);
    return 1;
  }

  let db: Database;
  try {
    db = openDatabase(options.dbPath);
  } catch (err) {
    console.error(`Could not open "${options.dbPath}": ${(err as Error).message}`);
    return 1;
  }
  reportRecovery(db, options.dbPath);

  const close = createDbCloser(db);
  try {
    const verifyOptions: VerifyOptions = {};
    if (options.collections.length > 0) verifyOptions.collections = options.collections;
    if (options.maxErrors !== undefined) verifyOptions.maxErrors = options.maxErrors;
    const result = db.verify(verifyOptions);
    console.log(formatVerifyReport(result));
    return result.ok ? 0 : 1;
  } catch (err) {
    console.error(`Verify failed: ${(err as Error).message}`);
    return 1;
  } finally {
    close();
  }
}
