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
 * Builds the REPL/eval output formatter described in SPECS.md §4.2:
 *  - a `Cursor` (e.g. a bare `db.users.find(...)`) is materialized with
 *    `.toArray()` before display, so it reads like mongosh's implicit
 *    cursor printing instead of dumping internal cursor state;
 *  - an array of plain documents renders as a table;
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
