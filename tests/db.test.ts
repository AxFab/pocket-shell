import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pocketDb } from "@axfab/pocket-db";
import type { Database } from "@axfab/pocket-db";
import { createDbCloser, wrapDatabase } from "../src/db.js";

let dir: string;
let db: Database;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "pocket-shell-test-"));
  db = pocketDb(join(dir, "data.pdb"));
});

after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test("wrapDatabase: real methods pass through untouched", () => {
  const proxy = wrapDatabase(db);
  assert.deepEqual(proxy.getCollections(), []);
  assert.equal(proxy.existsCollection("users"), false);
});

test("wrapDatabase: db.<name> is shorthand for db.collection(name)", () => {
  const proxy = wrapDatabase(db);
  const { insertedId } = proxy.users.insertOne({ name: "Ada", role: "admin" });
  assert.ok(insertedId);
  assert.deepEqual(proxy.getCollections(), ["users"]);

  const found = proxy.users.findOne({ name: "Ada" });
  assert.equal(found?.["role"], "admin");
});

test("wrapDatabase: repeated collection access behaves consistently", () => {
  const proxy = wrapDatabase(db);
  proxy.tasks.insertOne({ title: "write specs" });
  assert.equal(proxy.tasks.countDocuments(), 1);
  proxy.tasks.insertOne({ title: "implement" });
  assert.equal(proxy.tasks.countDocuments(), 2);
});

test("wrapDatabase: createIndex / getIndexes / dropIndex (Lot 2)", () => {
  const proxy = wrapDatabase(db);
  proxy.accounts.insertOne({ email: "ada@example.com" });

  const created = proxy.accounts.createIndex("email", { type: "string", unique: true });
  assert.deepEqual(created, { acknowledged: true, field: "email", type: "string", unique: true });
  assert.deepEqual(proxy.accounts.getIndexes(), [{ name: "email", type: "string", unique: true }]);

  assert.throws(() => proxy.accounts.insertOne({ email: "ada@example.com" }), /unique index/);

  assert.deepEqual(proxy.accounts.dropIndex("email"), { acknowledged: true, field: "email" });
  assert.deepEqual(proxy.accounts.getIndexes(), []);
  // No longer unique once dropped.
  proxy.accounts.insertOne({ email: "ada@example.com" });
  assert.equal(proxy.accounts.countDocuments({ email: "ada@example.com" }), 2);
});

test("wrapDatabase: collection drop() and db.compact() (Lot 2)", () => {
  const proxy = wrapDatabase(db);
  proxy.temp.insertOne({ value: 1 });
  assert.ok(proxy.getCollections().includes("temp"));

  assert.deepEqual(proxy.temp.drop(), { acknowledged: true });
  assert.ok(!proxy.getCollections().includes("temp"));

  // Collections are created implicitly on first access, same as pocket-db itself.
  proxy.temp.insertOne({ value: 2 });
  assert.ok(proxy.getCollections().includes("temp"));

  // compact() shouldn't throw and should keep the db usable afterwards.
  proxy.compact();
  assert.equal(proxy.temp.countDocuments(), 1);
});

test("wrapDatabase: db.stats() and db.<collection>.stats() (Lot 2)", () => {
  const proxy = wrapDatabase(db);
  proxy.stats_test.insertOne({ a: 1 });

  const dbStats = proxy.stats();
  assert.equal(typeof dbStats.sizeOnDisk, "number");
  assert.ok(dbStats.sizeOnDisk > 0);
  assert.ok(dbStats.collectionCount >= 1);

  const collStats = proxy.stats_test.stats();
  assert.equal(collStats.name, "stats_test");
  assert.equal(collStats.documentCount, 1);
  assert.equal(collStats.indexCount, 0);
});

test("createDbCloser: close() is only invoked once even if called repeatedly", () => {
  const scratchPath = join(dir, "closer.pdb");
  const scratchDb = pocketDb(scratchPath);
  let closeCalls = 0;
  const originalClose = scratchDb.close.bind(scratchDb);
  scratchDb.close = () => {
    closeCalls++;
    originalClose();
  };

  const close = createDbCloser(scratchDb);
  close();
  close();
  close();
  assert.equal(closeCalls, 1);
});
