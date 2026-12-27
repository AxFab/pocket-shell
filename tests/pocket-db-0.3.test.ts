import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pocketDb, type EncryptionKey } from "@axfab/pocket-db";
import { KEY_ENV } from "../src/db.js";
import { run } from "../src/main.js";

// Behaviour that depends on pocket-db >= 0.3.x: uncommitted batches discarded
// on open (ADR 0026), encrypted files (ADR 0025) and db.cloneToFile() (ADR 0014).

const PASSPHRASE = "correct horse battery staple";
const RAW_KEY = Buffer.alloc(32, 7);

let dir: string;

before(() => {
  delete process.env[KEY_ENV];
  dir = mkdtempSync(join(tmpdir(), "pocket-shell-pdb03-test-"));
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

function seedEncrypted(path: string, encryptionKey: EncryptionKey): void {
  const db = pocketDb(path, { encryptionKey });
  db.collection("users").insertOne({ name: "Ada" });
  db.close();
}

function commands(path: string): string[][] {
  return [[path, "--eval", "db.users.findOne().name"], ["export", path], ["verify", path]];
}

function withKey<T>(key: string, fn: () => T): T {
  process.env[KEY_ENV] = key;
  try {
    return fn();
  } finally {
    delete process.env[KEY_ENV];
  }
}

test("open: a discarded uncommitted batch is reported on stderr, and earlier documents are kept", () => {
  const dbPath = join(dir, "batch.pdb");
  const db = pocketDb(dbPath);
  db.collection("users").insertOne({ name: "Ada" });
  db.collection("users").insertMany([{ name: "Bob" }, { name: "Cy" }]);
  db.close();
  // Cut into the final commit record: what a crash at the end of insertMany leaves.
  truncateSync(dbPath, statSync(dbPath).size - 1);

  const { code, stdout, stderr } = captureOutput(() => run(["export", dbPath, "--collection", "users"]));
  assert.equal(code, 0);
  assert.match(stderr, /Warning: .*incomplete write.*record or batch/);
  assert.deepEqual(
    (JSON.parse(stdout) as { name: string }[]).map((d) => d.name),
    ["Ada"],
  );
});

test("encryption: without a key, an encrypted file is refused, names the variable, and is left untouched", () => {
  const dbPath = join(dir, "encrypted.pdb");
  seedEncrypted(dbPath, RAW_KEY);
  const before = readFileSync(dbPath);

  for (const argv of commands(dbPath)) {
    const { code, stdout, stderr } = captureOutput(() => run(argv));
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /is encrypted\. Set POCKET_SHELL_KEY/);
  }
  assert.deepEqual(readFileSync(dbPath), before);
  assert.equal(existsSync(`${dbPath}.lock`), false);
});

test("encryption: every command opens a file with its passphrase", () => {
  const dbPath = join(dir, "passphrase.pdb");
  seedEncrypted(dbPath, PASSPHRASE);

  withKey(PASSPHRASE, () => {
    for (const argv of commands(dbPath)) {
      const { code, stdout, stderr } = captureOutput(() => run(argv));
      assert.equal(code, 0, stderr);
      assert.match(stdout, /Ada|OK — 1 document/);
    }
  });
});

test("encryption: a raw key is given as 64 hexadecimal characters", () => {
  const dbPath = join(dir, "raw.pdb");
  seedEncrypted(dbPath, RAW_KEY);

  const ok = withKey(RAW_KEY.toString("hex"), () => captureOutput(() => run(["export", dbPath])));
  assert.equal(ok.code, 0, ok.stderr);
  assert.match(ok.stdout, /Ada/);

  const wrong = withKey("0".repeat(64), () => captureOutput(() => run(["export", dbPath])));
  assert.equal(wrong.code, 1);
  assert.match(wrong.stderr, /is not the key of this file/);

  const notHex = withKey("a passphrase", () => captureOutput(() => run(["export", dbPath])));
  assert.equal(notHex.code, 1);
  assert.match(notHex.stderr, /raw key.*64 hexadecimal characters/);
  assert.doesNotMatch(notHex.stderr, /a passphrase/);
});

test("encryption: a wrong passphrase, or a key for a file in clear, is refused", () => {
  const encrypted = join(dir, "wrong.pdb");
  seedEncrypted(encrypted, PASSPHRASE);
  const wrong = withKey("not this one", () => captureOutput(() => run(["export", encrypted])));
  assert.equal(wrong.code, 1);
  assert.match(wrong.stderr, /is not the key of this file/);
  assert.doesNotMatch(wrong.stderr, /not this one/);
  assert.equal(existsSync(`${encrypted}.lock`), false);

  const clear = join(dir, "clear.pdb");
  pocketDb(clear).close();
  const refused = withKey(PASSPHRASE, () => captureOutput(() => run(["export", clear])));
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /not encrypted, but POCKET_SHELL_KEY is set/);
  // An empty value counts as not set.
  assert.equal(withKey("", () => captureOutput(() => run(["export", clear]))).code, 0);
});

test("encryption: import creates an encrypted file when a key is set", () => {
  const jsonPath = join(dir, "seed.json");
  const dbPath = join(dir, "imported.pdb");
  writeFileSync(jsonPath, JSON.stringify({ users: [{ name: "Ada" }] }));

  const { code, stdout } = withKey(PASSPHRASE, () => captureOutput(() => run(["import", dbPath, jsonPath])));
  assert.equal(code, 0);
  assert.match(stdout, /created a new encrypted one/);
  assert.equal(readFileSync(dbPath).includes("Ada"), false);

  const db = pocketDb(dbPath, { encryptionKey: PASSPHRASE });
  assert.equal(db.collection("users").countDocuments(), 1);
  db.close();
});

test("encryption: --eval encrypts a copy with a key taken from the environment (README)", () => {
  const dbPath = join(dir, "to-encrypt.pdb");
  const copyPath = join(dir, "encrypted-copy.pdb");
  const db = pocketDb(dbPath);
  db.collection("users").insertOne({ name: "Ada" });
  db.close();

  process.env["NEW_KEY"] = PASSPHRASE;
  try {
    const code = `db.cloneToFile(${JSON.stringify(copyPath)}, { encryptionKey: process.env.NEW_KEY })`;
    const result = captureOutput(() => run([dbPath, "--eval", code]));
    assert.equal(result.code, 0, result.stderr);
  } finally {
    delete process.env["NEW_KEY"];
  }
  const copy = withKey(PASSPHRASE, () => captureOutput(() => run(["export", copyPath])));
  assert.match(copy.stdout, /Ada/);
});

test("eval: db.cloneToFile() and db.encrypted reach the database, not a collection of that name", () => {
  const dbPath = join(dir, "source.pdb");
  const clonePath = join(dir, "clone.pdb");
  const db = pocketDb(dbPath);
  db.collection("users").insertOne({ name: "Ada" });
  db.close();

  const code = `db.cloneToFile(${JSON.stringify(clonePath)}); [db.encrypted, db.getCollections().join()].join(" ")`;
  const result = captureOutput(() => run([dbPath, "--eval", code]));
  assert.equal(result.code, 0);
  assert.match(result.stdout, /false users/);

  const clone = pocketDb(clonePath);
  assert.equal(clone.collection("users").countDocuments(), 1);
  clone.close();
});
