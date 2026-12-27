import { existsSync } from "node:fs";
import type { Database } from "@axfab/pocket-db";
import { CliArgumentError } from "../args.js";
import { createDbCloser, openDatabase, reportRecovery } from "../db.js";

export interface ExportOptions {
  dbPath: string;
  collection?: string;
}

export type ParsedExportArgs = { help: true } | { help: false; options: ExportOptions };

export const EXPORT_USAGE = `Usage: pocket-shell export <path> [--collection <name>]

Prints JSON to stdout — redirect it with your shell, e.g. "> out.json". Never creates <path>: errors if it
doesn't exist yet, since exporting is read-only by nature. Documents are ordered by _id, so the same data
always produces the same output.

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
 * Reads every document of `name`, ordered by `_id`.
 *
 * Since pocket-db 0.2.1, the order of an unsorted `find()` is unspecified
 * (file order: an updated document moves to the end). Sorting by `_id` keeps
 * exports deterministic — the same data always produces the same JSON, so
 * backups diff cleanly — and pocket-db answers `sort({ _id: 1 })` straight
 * from its primary index, streaming, without a full read-then-sort.
 */
function exportCollection(db: Database, name: string): Record<string, unknown>[] {
  return db.collection(name).find().sort({ _id: 1 }).toArray();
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
    db = openDatabase(options.dbPath);
  } catch (err) {
    console.error(`Could not open "${options.dbPath}": ${(err as Error).message}`);
    return 1;
  }
  reportRecovery(db, options.dbPath);

  const close = createDbCloser(db);
  try {
    if (options.collection !== undefined) {
      if (!db.existsCollection(options.collection)) {
        console.error(`Collection "${options.collection}" does not exist in "${options.dbPath}".`);
        return 1;
      }
      const documents = exportCollection(db, options.collection);
      process.stdout.write(`${JSON.stringify(documents, null, 2)}\n`);
    } else {
      const out: Record<string, Record<string, unknown>[]> = {};
      for (const name of db.getCollections()) {
        out[name] = exportCollection(db, name);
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
