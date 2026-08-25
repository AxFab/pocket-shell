import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pocketDb } from "@axfab/pocket-db";
import { formatValue, MAX_STRING_LENGTH } from "../src/writer.js";

let dir: string;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "pocket-shell-writer-test-"));
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("formatValue: array of plain documents renders as a table", () => {
  const output = formatValue([
    { _id: "a1", name: "Ada", role: "admin" },
    { _id: "b2", name: "Bob", role: "user" },
  ]);
  // console.table draws a box; just assert the substance made it through.
  assert.match(output, /name/);
  assert.match(output, /Ada/);
  assert.match(output, /Bob/);
  assert.match(output, /role/);
});

test("formatValue: non-tabular values fall back to util.inspect", () => {
  const output = formatValue({ acknowledged: true, insertedId: "abc123" });
  assert.match(output, /acknowledged: true/);
  assert.match(output, /insertedId: 'abc123'/);
});

test("formatValue: empty array does not crash and is not treated as tabular", () => {
  const output = formatValue([]);
  assert.match(output, /\[\]/);
});

test("formatValue: a cursor-like object is materialized via toArray()", () => {
  let toArrayCalls = 0;
  const cursor = {
    toArray: () => {
      toArrayCalls++;
      return [{ _id: "1", name: "Ada" }];
    },
    next: () => null,
    limit: () => cursor,
    skip: () => cursor,
  };

  const output = formatValue(cursor);
  assert.equal(toArrayCalls, 1);
  assert.match(output, /Ada/);
});

test("formatValue: long strings are truncated", () => {
  const longValue = "x".repeat(MAX_STRING_LENGTH + 50);
  const output = formatValue({ blob: longValue });
  assert.ok(!output.includes(longValue), "the full untruncated string should not appear");
  assert.match(output, /50 more characters/);
});

test("formatValue: long strings inside a table row are truncated too", () => {
  const longValue = "y".repeat(MAX_STRING_LENGTH + 10);
  const output = formatValue([{ _id: "1", blob: longValue }]);
  assert.ok(!output.includes(longValue));
});

test("formatValue: a db.stats()-shaped object gets human-readable byte sizes (Lot 2)", () => {
  const output = formatValue({
    path: "/tmp/data.pdb",
    sizeOnDisk: 2048,
    collectionCount: 1,
    documentCount: 3,
    operationCount: 4,
    tombstoneCount: 1,
    liveBytes: 1024,
    deadBytes: 512,
  });
  assert.match(output, /sizeOnDisk: 2048 \(2(\.00)? KB\)/);
  assert.match(output, /liveBytes: 1024 \(1(\.00)? KB\)/);
  assert.match(output, /deadBytes: 512 \(512 B\)/);
  // Non-byte fields still render as plain values, not annotated.
  assert.match(output, /documentCount: 3/);
  assert.doesNotMatch(output, /documentCount: 3 \(/);
});

test("formatValue: a collection.stats()-shaped object (no sizeOnDisk) is still recognized", () => {
  const output = formatValue({
    name: "users",
    documentCount: 2,
    indexCount: 0,
    operationCount: 2,
    tombstoneCount: 0,
    liveBytes: 128,
    deadBytes: 0,
  });
  assert.match(output, /liveBytes: 128 \(128 B\)/);
  assert.match(output, /deadBytes: 0 \(0 B\)/);
});

test("formatValue: an ordinary document is not mistaken for a stats object", () => {
  const output = formatValue({ name: "Ada", role: "admin" });
  assert.match(output, /name: 'Ada'/);
  assert.doesNotMatch(output, /\(\d/);
});

test("formatValue: a document that merely has a byte-count-named field is not mistaken for stats", () => {
  // Has one of the byte-count field names but none of the surrounding stats()
  // shape — the old "any recognized byte field present" check would have
  // wrongly annotated this; matching the whole shape must not.
  const output = formatValue({ label: "cache entry", liveBytes: 42, owner: "ada" });
  assert.match(output, /liveBytes: 42/);
  assert.doesNotMatch(output, /liveBytes: 42 \(/);
});

test("formatValue: a near-miss stats shape (one field missing) is not mistaken for stats", () => {
  const almostCollectionStats = {
    name: "users",
    documentCount: 2,
    indexCount: 0,
    operationCount: 2,
    tombstoneCount: 0,
    liveBytes: 128,
    // deadBytes deliberately omitted
  };
  const output = formatValue(almostCollectionStats);
  assert.doesNotMatch(output, /liveBytes: 128 \(/);
});

test("formatValue: a stats shape plus one extra field is not mistaken for stats", () => {
  const output = formatValue({
    name: "users",
    documentCount: 2,
    indexCount: 0,
    operationCount: 2,
    tombstoneCount: 0,
    liveBytes: 128,
    deadBytes: 0,
    extra: "unexpected field",
  });
  assert.doesNotMatch(output, /liveBytes: 128 \(/);
});

test("formatValue: real db.stats()/collection.stats() output from pocket-db is still recognized (API drift guard)", () => {
  // Every other stats() test above renders hand-built fixtures shaped like
  // DatabaseStats/CollectionStats — useful for pinning down formatting
  // behavior, but they'd stay green even if pocket-db's actual stats() shape
  // drifted out from under isStatsLike()'s hardcoded key lists. This test
  // calls the real @axfab/pocket-db package and checks its real output is
  // still byte-annotated: if a future pocket-db version adds, removes, or
  // renames a stats() field, this is the test that catches it — the fix is
  // to update DATABASE_STATS_KEYS/COLLECTION_STATS_KEYS in src/writer.ts.
  const dbPath = join(dir, "stats-api-check.pdb");
  const db = pocketDb(dbPath);
  db.collection("users").insertMany([{ name: "Ada" }, { name: "Bob" }]);
  db.collection("users").createIndex("name", { type: "string" });

  const dbStatsOutput = formatValue(db.stats());
  assert.match(dbStatsOutput, /sizeOnDisk: \d+ \(/, "db.stats() was not recognized as stats-like — did pocket-db change DatabaseStats's fields?");
  assert.match(dbStatsOutput, /liveBytes: \d+ \(/);
  assert.match(dbStatsOutput, /deadBytes: \d+ \(/);

  const collectionStatsOutput = formatValue(db.collection("users").stats());
  assert.match(
    collectionStatsOutput,
    /liveBytes: \d+ \(/,
    "collection.stats() was not recognized as stats-like — did pocket-db change CollectionStats's fields?",
  );
  assert.match(collectionStatsOutput, /deadBytes: \d+ \(/);

  db.close();
});
