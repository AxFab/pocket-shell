import { Console } from "node:console";
import { Writable } from "node:stream";
import { inspect } from "node:util";
import type { Cursor } from "@axfab/pocket-db";

/** Strings longer than this are truncated in REPL output, table cells included. */
export const MAX_STRING_LENGTH = 200;

/** Duck-types a pocket-db `Cursor` — no class export to `instanceof` against. */
function isCursorLike(value: unknown): value is Cursor {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate["toArray"] === "function" &&
    typeof candidate["next"] === "function" &&
    typeof candidate["limit"] === "function" &&
    typeof candidate["skip"] === "function"
  );
}

function isTabularArray(value: unknown): value is Record<string, unknown>[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => item !== null && typeof item === "object" && !Array.isArray(item))
  );
}

/**
 * Field names that hold a byte count on `Database.stats()` / `Collection.stats()`
 * results (see pocket-db's `StorageStatsCore`/`DatabaseStats`/`CollectionStats`).
 * Used to annotate those fields with a human-readable size, mongosh-style.
 */
const BYTE_FIELD_NAMES = new Set(["sizeOnDisk", "liveBytes", "deadBytes"]);

/**
 * The exact property sets of pocket-db's two stats() result shapes (see
 * `StorageStatsCore`/`DatabaseStats`/`CollectionStats`) — confirmed against
 * the actual runtime output of `db.stats()` / `collection.stats()`, not just
 * the type declarations.
 *
 * Matching the whole shape (not just "has a byte-count field") is what keeps
 * an ordinary document from ever being mistaken for a stats() result: it
 * would need to have exactly these 7 or 8 field names, and no others, to
 * match. The trade-off is that a future pocket-db version adding a field to
 * either shape would stop matching here — but that fails safe, falling back
 * to the plain `util.inspect` rendering below rather than misrendering.
 */
const DATABASE_STATS_KEYS = [
  "collectionCount",
  "deadBytes",
  "documentCount",
  "liveBytes",
  "operationCount",
  "path",
  "sizeOnDisk",
  "tombstoneCount",
];
const COLLECTION_STATS_KEYS = [
  "deadBytes",
  "documentCount",
  "indexCount",
  "liveBytes",
  "name",
  "operationCount",
  "tombstoneCount",
];
const KNOWN_STATS_SIGNATURES = new Set(
  [DATABASE_STATS_KEYS, COLLECTION_STATS_KEYS].map((keys) => JSON.stringify(keys)),
);

/** A plain object whose keys exactly match one of pocket-db's stats() shapes. */
function isStatsLike(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  // Cheap pre-filter before the precise (and slightly more work) check below:
  // every stats() shape has at least one byte-count field, so this rejects
  // most ordinary objects immediately.
  if (!keys.some((key) => BYTE_FIELD_NAMES.has(key))) return false;
  return KNOWN_STATS_SIGNATURES.has(JSON.stringify([...keys].sort()));
}

function humanizeBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return String(bytes);
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.abs(bytes);
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  const magnitude = unitIndex === 0 ? `${value}` : value.toFixed(value < 10 ? 2 : 1);
  const sign = bytes < 0 ? "-" : "";
  return `${sign}${magnitude} ${units[unitIndex]}`;
}

function truncateString(value: string): string {
  if (value.length <= MAX_STRING_LENGTH) return value;
  const omitted = value.length - MAX_STRING_LENGTH;
  return `${value.slice(0, MAX_STRING_LENGTH)}... ${omitted} more character${omitted === 1 ? "" : "s"}`;
}

/** Recursively truncates long strings so a single huge field can't flood the table/inspect output. */
function truncateDeep(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return truncateString(value);
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => truncateDeep(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = truncateDeep(val, depth + 1);
  }
  return out;
}

/**
 * Renders rows with `console.table`'s own formatting, captured to a string
 * instead of written straight to stdout — same native layout, just routed
 * through the REPL's writer so it composes with everything else.
 */
function renderTable(rows: Record<string, unknown>[]): string {
  let captured = "";
  const sink = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      captured += chunk.toString();
      callback();
    },
  });
  new Console(sink).table(rows);
  return captured.replace(/\n$/, "");
}

/**
 * Renders a `db.stats()` / `db.<collection>.stats()` result (SPECS.md §5)
 * mongosh-style: one field per line, with byte-count fields annotated with
 * a human-readable size next to the raw number. Deliberately hand-formatted
 * rather than routed through `util.inspect` so the annotation reads as part
 * of the value instead of a quoted string next to it.
 */
function renderStats(stats: Record<string, unknown>): string {
  const useColors = process.stdout.isTTY;
  const lines = Object.entries(stats).map(([key, value]) => {
    if (BYTE_FIELD_NAMES.has(key) && typeof value === "number") {
      return `  ${key}: ${value} (${humanizeBytes(value)})`;
    }
    return `  ${key}: ${inspect(value, { colors: useColors, depth: null })}`;
  });
  return `{\n${lines.join(",\n")}\n}`;
}

/**
 * Builds the REPL/eval output formatter described in SPECS.md §4.2 and §5:
 *  - a `Cursor` (e.g. a bare `db.users.find(...)`) is materialized with
 *    `.toArray()` before display, so it reads like mongosh's implicit
 *    cursor printing instead of dumping internal cursor state;
 *  - an array of plain documents renders as a table;
 *  - a `stats()` result (has a byte-count field) renders with human-readable
 *    sizes alongside the raw byte counts, mongosh-`db.stats()`-style;
 *  - everything else falls back to `util.inspect` with colors and a
 *    depth of null, matching the spec's "native Node, no chalk" choice;
 *  - long strings are truncated everywhere so one bloated field can't
 *    flood the terminal.
 */
export function formatValue(output: unknown): string {
  const value = isCursorLike(output) ? output.toArray() : output;

  if (isTabularArray(value)) {
    return renderTable(truncateDeep(value) as Record<string, unknown>[]);
  }

  if (isStatsLike(value)) {
    return renderStats(truncateDeep(value) as Record<string, unknown>);
  }

  return inspect(truncateDeep(value), {
    colors: process.stdout.isTTY,
    depth: null,
    maxArrayLength: 100,
  });
}

/** Node `repl.ReplOptions["writer"]` signature. */
export function replWriter(output: unknown): string {
  return formatValue(output);
}
