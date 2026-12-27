import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pocketDb, type VerifyResult } from "@axfab/pocket-db";
import { CliArgumentError } from "../src/args.js";
import { formatVerifyReport, parseVerifyArgs } from "../src/commands/verify.js";
import { run } from "../src/main.js";

// Behaviour that depends on pocket-db >= 0.2.x: deterministic export order
// (unsorted find() order is unspecified since 0.2.1), torn-tail recovery
// reporting (db.recovered, 0.2.0) and the verify command (db.verify(), 0.2.1).

let dir: string;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "pocket-shell-pdb02-test-"));
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

function captureOutput(fn: () => number): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const originalStdoutWrite = process.stdout.write.bind(process.stdout);
  const originalStderrWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk: string | Uint8Array) => {
    stdout += chunk.toString();
    return true;
  };
  process.stderr.write = (chunk: string | Uint8Array) => {
    stderr += chunk.toString();
    return true;
  };
  try {
    const code = fn();
    return { code, stdout, stderr };
  } finally {
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;
  }
}

function seed(path: string): void {
  const db = pocketDb(path);
  const users = db.collection("users");
  users.insertMany([{ name: "Ada" }, { name: "Bob" }, { name: "Cy" }, { name: "Dee" }]);
  // Updating the first document moves it to the end of the file: an unsorted
  // find() would now return it last.
  users.updateOne({ name: "Ada" }, { $set: { role: "admin" } });
  db.close();
}

test("export: documents are ordered by _id, even after updates", () => {
  const dbPath = join(dir, "ordered.pdb");
  seed(dbPath);

  const { code, stdout } = captureOutput(() => run(["export", dbPath, "--collection", "users"]));
  assert.equal(code, 0);
  const ids = (JSON.parse(stdout) as { _id: string }[]).map((d) => d._id);
  assert.equal(ids.length, 4);
  assert.deepEqual(ids, [...ids].sort());

  // Same data, same bytes: two exports are identical.
  const again = captureOutput(() => run(["export", dbPath, "--collection", "users"]));
  assert.equal(again.stdout, stdout);
});

test("open: a recovered torn trailing write is reported on stderr, without polluting export's stdout", () => {
  const dbPath = join(dir, "torn.pdb");
  seed(dbPath);
  appendFileSync(dbPath, Buffer.from([0x01, 0x02, 0x03]));

  const { code, stdout, stderr } = captureOutput(() => run(["export", dbPath, "--collection", "users"]));
  assert.equal(code, 0);
  assert.match(stderr, /incomplete write/);
  assert.equal((JSON.parse(stdout) as unknown[]).length, 4);

  // The file was truncated back on that open: the next open is clean.
  const clean = captureOutput(() => run([dbPath, "--eval", "db.recovered"]));
  assert.equal(clean.code, 0);
  assert.doesNotMatch(clean.stderr, /incomplete write/);
  assert.match(clean.stdout, /false/);
});

test("verify: a healthy database exits 0 with a per-collection report", () => {
  const dbPath = join(dir, "healthy.pdb");
  seed(dbPath);

  const { code, stdout } = captureOutput(() => run(["verify", dbPath]));
  assert.equal(code, 0);
  assert.match(stdout, /users: 4 document\(s\), 0 invalid/);
  assert.match(stdout, /OK — 4 document\(s\) verified\./);
});

test("verify: unknown collection and missing file exit 1; never creates the file", () => {
  const dbPath = join(dir, "healthy2.pdb");
  seed(dbPath);
  const unknown = captureOutput(() => run(["verify", dbPath, "--collection", "nope"]));
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /Verify failed/);

  const missingPath = join(dir, "missing.pdb");
  const missing = captureOutput(() => run(["verify", missingPath]));
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /no such file/);
  assert.equal(captureOutput(() => run(["verify", missingPath])).code, 1);
});

test("verify: argument parsing", () => {
  assert.deepEqual(parseVerifyArgs(["a.pdb", "--collection", "u", "--collection=p", "--max-errors=5"]), {
    help: false,
    options: { dbPath: "a.pdb", collections: ["u", "p"], maxErrors: 5 },
  });
  assert.deepEqual(parseVerifyArgs(["--help"]), { help: true });
  assert.throws(() => parseVerifyArgs([]), CliArgumentError);
  assert.throws(() => parseVerifyArgs(["a.pdb", "--max-errors", "x"]), CliArgumentError);
  assert.throws(() => parseVerifyArgs(["a.pdb", "--bogus"]), CliArgumentError);
});

test("verify: report lists invalid documents and the truncated remainder", () => {
  const result: VerifyResult = {
    ok: false,
    documentCount: 10,
    errorCount: 3,
    errors: [{ collection: "users", id: "abc", offset: 42, message: "CRC mismatch" }],
    truncated: true,
    collections: [{ name: "users", documentCount: 10, errorCount: 3 }],
  };
  const report = formatVerifyReport(result);
  assert.match(report, /users abc @42: CRC mismatch/);
  assert.match(report, /2 more not listed/);
  assert.match(report, /FAILED — 3 invalid document\(s\) out of 10\./);
});
