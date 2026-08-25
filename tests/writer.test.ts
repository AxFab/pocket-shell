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
