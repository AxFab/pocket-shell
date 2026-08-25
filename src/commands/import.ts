import { readFileSync } from "node:fs";
import type { Database } from "@axfab/pocket-db";
import { CliArgumentError } from "../args.js";
import { createDbCloser, openReportingNewFile } from "../db.js";

export interface ImportOptions {
  dbPath: string;
  file: string;
  collection?: string;
}

export type ParsedImportArgs = { help: true } | { help: false; options: ImportOptions };

export const IMPORT_USAGE = `Usage: pocket-shell import <path> <file.json> [--collection <name>]

Loads JSON documents from <file.json> into the pocket-db file at <path>, creating <path> if it doesn't
exist yet (same auto-create behavior as opening the REPL).

  --collection <name>   <file.json> must be a JSON array of documents (a bare object is also accepted and
                         treated as a single document). Every item is loaded into this one collection.

  (omitted)              <file.json> must be a JSON object mapping collection name to an array of
                         documents, e.g. { "users": [...], "posts": [...] } — each key is imported into the
                         matching collection. This is exactly the shape "pocket-shell export" (without
                         --collection) produces, so export/import round-trip a whole database.

Examples:
  pocket-shell import ./data.pdb ./seed.json
  pocket-shell import ./data.pdb ./users-only.json --collection users`;

/**
 * Parses `import <path> <file.json> [--collection <name>]`. `argv` excludes
 * the leading "import" token itself — callers strip that before calling in.
 */
export function parseImportArgs(argv: readonly string[]): ParsedImportArgs {
  let dbPath: string | undefined;
  let file: string | undefined;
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
    } else if (file === undefined) {
      file = arg;
    } else {
      throw new CliArgumentError(`Unexpected argument: ${arg}`);
    }
  }

  if (dbPath === undefined || file === undefined) {
    throw new CliArgumentError("Missing arguments: <path> and <file.json> are required.");
  }

  const options: ImportOptions = { dbPath, file };
  if (collection !== undefined) options.collection = collection;
  return { help: false, options };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Normalizes one collection's raw JSON value into an array of documents, validating along the way. */
function toDocumentArray(value: unknown, collectionName: string): Record<string, unknown>[] {
  const items = Array.isArray(value) ? value : [value];
  for (const item of items) {
    if (!isPlainObject(item)) {
      throw new Error(`"${collectionName}" must be a JSON array of plain objects (documents).`);
    }
  }
  return items as Record<string, unknown>[];
}

/**
 * Turns the parsed JSON payload into `{ collectionName: documents[] }`,
 * honoring the two shapes described in {@link IMPORT_USAGE}.
 */
export function normalizeImportPayload(
  payload: unknown,
  collection: string | undefined,
): Record<string, Record<string, unknown>[]> {
  if (collection !== undefined) {
    return { [collection]: toDocumentArray(payload, collection) };
  }

  if (!isPlainObject(payload)) {
    throw new Error(
      "Without --collection, the JSON file must be an object mapping collection name to an array of " +
        'documents, e.g. { "users": [...] }. Pass --collection <name> to import a plain array into a ' +
        "single collection instead.",
    );
  }

  const result: Record<string, Record<string, unknown>[]> = {};
  for (const [name, value] of Object.entries(payload)) {
    result[name] = toDocumentArray(value, name);
  }
  return result;
}

/**
 * Runs `pocket-shell import` (SPECS.md §6): loads the JSON at `options.file`
 * into `options.dbPath`, printing one line per collection and a final total.
 *
 * Each collection is loaded with a single `insertMany`, which pocket-db
 * validates (ids, unique indexes) for the whole batch before writing
 * anything — so a failing collection leaves nothing partially inserted for
 * itself, though collections already imported earlier in the same run stay
 * committed (each is its own transaction).
 */
export function runImport(options: ImportOptions): number {
  let raw: string;
  try {
    raw = readFileSync(options.file, "utf8");
  } catch (err) {
    console.error(`Could not read "${options.file}": ${(err as Error).message}`);
    return 1;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch (err) {
    console.error(`"${options.file}" is not valid JSON: ${(err as Error).message}`);
    return 1;
  }

  let byCollection: Record<string, Record<string, unknown>[]>;
  try {
    byCollection = normalizeImportPayload(payload, options.collection);
  } catch (err) {
    console.error((err as Error).message);
    return 1;
  }

  let db: Database;
  try {
    db = openReportingNewFile(options.dbPath);
  } catch (err) {
    console.error(`Could not open "${options.dbPath}": ${(err as Error).message}`);
    return 1;
  }

  const close = createDbCloser(db);
  try {
    let total = 0;
    for (const [name, documents] of Object.entries(byCollection)) {
      const { insertedCount } = db.collection(name).insertMany(documents);
      total += insertedCount;
      console.log(`Imported ${insertedCount} document(s) into "${name}".`);
    }
    console.log(`Done — ${total} document(s) imported.`);
    return 0;
  } catch (err) {
    console.error(`Import failed: ${(err as Error).message}`);
    return 1;
  } finally {
    close();
  }
}
