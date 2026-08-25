import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pocketDb } from "@axfab/pocket-db";
import { run } from "../src/main.js";

let dir: string;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "pocket-shell-import-export-test-"));
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

function captureOutput(fn: () => number): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const originalStdoutWrite = process.stdout.write.bind(process.stdout);
  const originalStderrWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += chunk.toString();
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    stderr += chunk.toString();
    return true;
  }) as typeof process.stderr.write;

  try {
    const code = fn();
    return { code, stdout, stderr };
  } finally {
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;
  }
}

test("import: without --collection, loads a { collection: documents[] } seed file", () => {
  const dbPath = join(dir, "seeded.pdb");
  const seedPath = join(dir, "seed.json");
  writeFileSync(
    seedPath,
    JSON.stringify({
      users: [{ name: "Ada" }, { name: "Bob" }],
      posts: [{ title: "hello" }],
    }),
  );

  const { code, stdout } = captureOutput(() => run(["import", dbPath, seedPath]));
  assert.equal(code, 0);
  assert.match(stdout, /Imported 2 document\(s\) into "users"/);
  assert.match(stdout, /Imported 1 document\(s\) into "posts"/);
  assert.match(stdout, /Done — 3 document\(s\) imported\./);

  const db = pocketDb(dbPath);
  assert.deepEqual(db.getCollections().sort(), ["posts", "users"]);
  assert.equal(db.collection("users").countDocuments(), 2);
  assert.equal(db.collection("posts").countDocuments(), 1);
  db.close();
});

test("import: with --collection, loads a flat array into that one collection", () => {
  const dbPath = join(dir, "flat.pdb");
  const seedPath = join(dir, "flat.json");
  writeFileSync(seedPath, JSON.stringify([{ sku: "A1" }, { sku: "A2" }]));

  const { code, stdout } = captureOutput(() => run(["import", dbPath, seedPath, "--collection", "products"]));
  assert.equal(code, 0);
  assert.match(stdout, /Imported 2 document\(s\) into "products"/);

  const db = pocketDb(dbPath);
  assert.equal(db.collection("products").countDocuments(), 2);
  db.close();
});

test("import: --collection also accepts a single bare object", () => {
  const dbPath = join(dir, "single.pdb");
  const seedPath = join(dir, "single.json");
  writeFileSync(seedPath, JSON.stringify({ sku: "SOLO" }));

  const { code } = captureOutput(() => run(["import", dbPath, seedPath, "--collection", "products"]));
  assert.equal(code, 0);

  const db = pocketDb(dbPath);
  assert.equal(db.collection("products").countDocuments(), 1);
  db.close();
});

test("import: creates a missing db file and reports so, same as the REPL", () => {
  const dbPath = join(dir, "fresh-import.pdb");
  const seedPath = join(dir, "fresh-seed.json");
  writeFileSync(seedPath, JSON.stringify({ users: [{ name: "Ada" }] }));
  assert.equal(existsSync(dbPath), false);

  const { code, stdout } = captureOutput(() => run(["import", dbPath, seedPath]));
  assert.equal(code, 0);
  assert.match(stdout, /created a new one/);
  assert.equal(existsSync(dbPath), true);
});

test("import: a flat array without --collection is a clean error, not a crash", () => {
  const dbPath = join(dir, "bad1.pdb");
  const seedPath = join(dir, "bad1.json");
  writeFileSync(seedPath, JSON.stringify([{ sku: "A1" }]));

  const { code, stderr } = captureOutput(() => run(["import", dbPath, seedPath]));
  assert.equal(code, 1);
  assert.match(stderr, /--collection/);
  assert.equal(existsSync(dbPath), false, "a failed import should not leave behind a newly created db file... ");
});

test("import: invalid JSON is a clean error, not a crash", () => {
  const dbPath = join(dir, "bad2.pdb");
  const seedPath = join(dir, "bad2.json");
  writeFileSync(seedPath, "{ not json");

  const { code, stderr } = captureOutput(() => run(["import", dbPath, seedPath]));
  assert.equal(code, 1);
  assert.match(stderr, /not valid JSON/);
});

test("import: a missing seed file is a clean error, not a crash", () => {
  const dbPath = join(dir, "bad3.pdb");
  const { code, stderr } = captureOutput(() => run(["import", dbPath, join(dir, "does-not-exist.json")]));
  assert.equal(code, 1);
  assert.match(stderr, /Could not read/);
});

test("import --help / -h prints usage and does not require path/file", () => {
  const { code, stdout } = captureOutput(() => run(["import", "--help"]));
  assert.equal(code, 0);
  assert.match(stdout, /Usage: pocket-shell import/);
});

test("export: a single collection prints a JSON array to stdout", () => {
  const dbPath = join(dir, "export1.pdb");
  const db = pocketDb(dbPath);
  db.collection("users").insertMany([{ name: "Ada" }, { name: "Bob" }]);
  db.close();

  const { code, stdout } = captureOutput(() => run(["export", dbPath, "--collection", "users"]));
  assert.equal(code, 0);
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.length, 2);
  assert.deepEqual(
    parsed.map((d: { name: string }) => d.name).sort(),
    ["Ada", "Bob"],
  );
});

test("export: without --collection, prints every collection keyed by name", () => {
  const dbPath = join(dir, "export2.pdb");
  const db = pocketDb(dbPath);
  db.collection("users").insertOne({ name: "Ada" });
  db.collection("posts").insertOne({ title: "hi" });
  db.close();

  const { code, stdout } = captureOutput(() => run(["export", dbPath]));
  assert.equal(code, 0);
  const parsed = JSON.parse(stdout);
  assert.deepEqual(Object.keys(parsed).sort(), ["posts", "users"]);
  assert.equal(parsed.users.length, 1);
  assert.equal(parsed.posts.length, 1);
});

test("export: a missing db file is a clean error and never creates one", () => {
  const dbPath = join(dir, "does-not-exist-export.pdb");
  const { code, stderr } = captureOutput(() => run(["export", dbPath]));
  assert.equal(code, 1);
  assert.match(stderr, /no such file/);
  assert.equal(existsSync(dbPath), false);
});

test("export: an unknown --collection is a clean error", () => {
  const dbPath = join(dir, "export3.pdb");
  pocketDb(dbPath).close();

  const { code, stderr } = captureOutput(() => run(["export", dbPath, "--collection", "ghost"]));
  assert.equal(code, 1);
  assert.match(stderr, /does not exist/);
});

test("export --help / -h prints usage and does not require a path", () => {
  const { code, stdout } = captureOutput(() => run(["export", "--help"]));
  assert.equal(code, 0);
  assert.match(stdout, /Usage: pocket-shell export/);
});

test("round trip: export (no --collection) followed by import (no --collection) reproduces the data", () => {
  const sourcePath = join(dir, "roundtrip-source.pdb");
  const targetPath = join(dir, "roundtrip-target.pdb");
  const dumpPath = join(dir, "roundtrip-dump.json");

  const source = pocketDb(sourcePath);
  source.collection("users").insertMany([{ name: "Ada" }, { name: "Bob" }]);
  source.collection("posts").insertOne({ title: "hello" });
  source.close();

  const { stdout } = captureOutput(() => run(["export", sourcePath]));
  writeFileSync(dumpPath, stdout);

  const { code } = captureOutput(() => run(["import", targetPath, dumpPath]));
  assert.equal(code, 0);

  const target = pocketDb(targetPath);
  assert.deepEqual(target.getCollections().sort(), ["posts", "users"]);
  assert.equal(target.collection("users").countDocuments(), 2);
  assert.equal(target.collection("posts").countDocuments(), 1);
  target.close();
});

test("run: --help output mentions the import/export subcommands", () => {
  const { stdout } = captureOutput(() => run(["--help"]));
  assert.match(stdout, /pocket-shell import <path>/);
  assert.match(stdout, /pocket-shell export <path>/);
});
