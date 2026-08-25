import { existsSync } from "node:fs";
import { pocketDb, type Database } from "@axfab/pocket-db";
import { CliArgumentError } from "../args.js";
import { createDbCloser } from "../db.js";

export interface ExportOptions {
  dbPath: string;
  collection?: string;
}

export type ParsedExportArgs = { help: true } | { help: false; options: ExportOptions };

export const EXPORT_USAGE = `Usage: pocket-shell export <path> [--collection <name>]

Prints JSON to stdout — redirect it with your shell, e.g. "> out.json". Never creates <path>: errors if it
doesn't exist yet, since exporting is read-only by nature.

  --collection <name>   A JSON array of that collection's documents.

  (omitted)              A JSON object with one array per collection, e.g. { "users": [...], "posts": [...] }
                         — the same shape "pocket-shell import" (without --collection) accepts, so
                         export/import round-trip a whole database.

Examples:
  pocket-shell export ./data.pdb --collection users > users.json
  pocket-shell export ./data.pdb > full-backup.json`;

/**
 * Parses `export <path> [--collection <name>]`. `argv` excludes the leading
 * "export" token itself — callers strip that before calling in.
 */
export function parseExportArgs(argv: readonly string[]): ParsedExportArgs {
  let dbPath: string | undefined;
  let collection: string | undefined;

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
      collection = value;
      i++;
    } else if (arg.startsWith("--collection=")) {
      collection = arg.slice("--collection=".length);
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

  const options: ExportOptions = { dbPath };
  if (collection !== undefined) options.collection = collection;
  return { help: false, options };
}

/**
 * Runs `pocket-shell export` (SPECS.md §6): prints `options.dbPath`'s data
 * as JSON to stdout, either one collection (`--collection <name>`) or every
 * collection keyed by name.
 *
 * Deliberately does not use {@link openReportingNewFile}: unlike the REPL,
 * `--eval`, and `import`, export never creates a database — a typo'd path
 * should fail loudly instead of silently exporting an empty file.
 */
export function runExport(options: ExportOptions): number {
  if (!existsSync(options.dbPath)) {
    console.error(
      `Could not export from "${options.dbPath}": no such file. ` +
        "(export never creates a database — there's nothing to export from a file that doesn't exist yet.)",
    );
    return 1;
  }

  let db: Database;
  try {
    db = pocketDb(options.dbPath);
  } catch (err) {
    console.error(`Could not open "${options.dbPath}": ${(err as Error).message}`);
    return 1;
  }

  const close = createDbCloser(db);
  try {
    if (options.collection !== undefined) {
      if (!db.existsCollection(options.collection)) {
        console.error(`Collection "${options.collection}" does not exist in "${options.dbPath}".`);
        return 1;
      }
      const documents = db.collection(options.collection).find().toArray();
      process.stdout.write(`${JSON.stringify(documents, null, 2)}\n`);
    } else {
      const out: Record<string, Record<string, unknown>[]> = {};
      for (const name of db.getCollections()) {
        out[name] = db.collection(name).find().toArray();
      }
      process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    }
    return 0;
  } catch (err) {
    console.error(`Export failed: ${(err as Error).message}`);
    return 1;
  } finally {
    close();
  }
}
