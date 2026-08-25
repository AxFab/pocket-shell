import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { run } from "../src/main.js";
import { getVersion } from "../src/version.js";

let dir: string;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "pocket-shell-cli-test-"));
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

test("run: --help prints usage and exits 0", () => {
  const { code, stdout } = captureOutput(() => run(["--help"]));
  assert.equal(code, 0);
  assert.match(stdout, /Usage:/);
  assert.match(stdout, /--eval/);
});

test("run: --version prints the package version and exits 0", () => {
  const { code, stdout } = captureOutput(() => run(["--version"]));
  assert.equal(code, 0);
  assert.equal(stdout.trim(), getVersion());
});

test("run: unknown option exits 1 with an error message", () => {
  const { code, stderr } = captureOutput(() => run(["--nope"]));
  assert.equal(code, 1);
  assert.match(stderr, /Unknown option/);
});

test("run: --eval on a missing file creates it and reports so, then evaluates", () => {
  const dbPath = join(dir, "fresh.pdb");
  assert.equal(existsSync(dbPath), false);

  const { code, stdout } = captureOutput(() =>
    run([dbPath, "--eval", "db.users.insertOne({ name: 'Ada' }); db.users.countDocuments()"]),
  );

  assert.equal(code, 0);
  assert.match(stdout, /created a new one/);
  assert.match(stdout, /^1$/m);
  assert.equal(existsSync(dbPath), true);
});

test("run: --eval against an existing file does not repeat the creation notice", () => {
  const dbPath = join(dir, "fresh.pdb");
  assert.equal(existsSync(dbPath), true);

  const { code, stdout } = captureOutput(() => run([dbPath, "--eval", "db.users.countDocuments()"]));

  assert.equal(code, 0);
  assert.doesNotMatch(stdout, /created a new one/);
  assert.match(stdout, /^1$/m);
});

test("run: --eval prints a clean error and exits 1 on a thrown exception", () => {
  const dbPath = join(dir, "errors.pdb");
  const { code, stderr } = captureOutput(() => run([dbPath, "--eval", "throw new Error('boom')"]));
  assert.equal(code, 1);
  assert.match(stderr, /boom/);
});

test("run: --eval finds documents inserted through the db.<collection> shorthand", () => {
  const dbPath = join(dir, "shorthand.pdb");
  run([dbPath, "--eval", "db.things.insertOne({ label: 'a' })"]);
  const { stdout } = captureOutput(() => run([dbPath, "--eval", "db.things.find({ label: 'a' })"]));
  assert.match(stdout, /label/);
  assert.match(stdout, /'a'/);
});

test("run: --eval exercises Lot 2 management commands end-to-end", () => {
  const dbPath = join(dir, "lot2.pdb");
  captureOutput(() => run([dbPath, "--eval", "db.users.createIndex('email', { type: 'string', unique: true })"]));
  captureOutput(() => run([dbPath, "--eval", "db.users.insertOne({ email: 'ada@example.com' })"]));

  const { stdout: indexes } = captureOutput(() => run([dbPath, "--eval", "db.users.getIndexes()"]));
  assert.match(indexes, /email/);

  captureOutput(() => run([dbPath, "--eval", "db.users.deleteMany({})"]));
  const { code: compactCode } = captureOutput(() => run([dbPath, "--eval", "db.compact()"]));
  assert.equal(compactCode, 0);

  const { stdout: statsOut } = captureOutput(() => run([dbPath, "--eval", "db.stats()"]));
  assert.match(statsOut, /sizeOnDisk: \d+ \(/);

  const { stdout: dropOut } = captureOutput(() => run([dbPath, "--eval", "db.users.drop()"]));
  assert.match(dropOut, /acknowledged: true/);
});
