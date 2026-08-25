import assert from "node:assert/strict";
import { test } from "node:test";
import { CliArgumentError, parseArgs } from "../src/args.js";

test("parseArgs: no arguments", () => {
  const options = parseArgs([]);
  assert.equal(options.path, undefined);
  assert.equal(options.eval, undefined);
  assert.equal(options.help, false);
  assert.equal(options.version, false);
});

test("parseArgs: positional path", () => {
  const options = parseArgs(["./data.pdb"]);
  assert.equal(options.path, "./data.pdb");
});

test("parseArgs: --eval with a following argument", () => {
  const options = parseArgs(["./data.pdb", "--eval", "db.getCollections()"]);
  assert.equal(options.path, "./data.pdb");
  assert.equal(options.eval, "db.getCollections()");
});

test("parseArgs: --eval=<code> form", () => {
  const options = parseArgs(["--eval=db.users.find()"]);
  assert.equal(options.eval, "db.users.find()");
});

test("parseArgs: --eval without a value throws", () => {
  assert.throws(() => parseArgs(["./data.pdb", "--eval"]), CliArgumentError);
});

test("parseArgs: -h and --version flags", () => {
  assert.equal(parseArgs(["-h"]).help, true);
  assert.equal(parseArgs(["--help"]).help, true);
  assert.equal(parseArgs(["-v"]).version, true);
  assert.equal(parseArgs(["--version"]).version, true);
});

test("parseArgs: unknown option throws", () => {
  assert.throws(() => parseArgs(["--nope"]), CliArgumentError);
});

test("parseArgs: a second positional argument throws", () => {
  assert.throws(() => parseArgs(["a.pdb", "b.pdb"]), CliArgumentError);
});
