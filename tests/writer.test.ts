import assert from "node:assert/strict";
import { test } from "node:test";
import { formatValue, MAX_STRING_LENGTH } from "../src/writer.js";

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
