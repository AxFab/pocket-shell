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
