import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pocketDb } from "@axfab/pocket-db";

let dir: string;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "pocket-shell-repl-test-"));
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Spawns the real REPL as a subprocess (src/cli.ts via the tsx loader, same
 * as the rest of this suite runs under) with piped stdio, so these tests
 * exercise process-level behavior (signals, exit codes, stdin EOF) that
 * calling `run()` in-process — as the other test files do — can't reach.
 */
function spawnRepl(dbPath: string) {
  const proc = spawn(process.execPath, ["--import", "tsx", "src/cli.ts", dbPath], {
    stdio: ["pipe", "pipe", "pipe"],
    cwd: process.cwd(),
  });
  let stdout = "";
  let stderr = "";
  proc.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  proc.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  async function waitFor(pattern: RegExp, timeoutMs = 5000): Promise<void> {
    const start = Date.now();
    while (!pattern.test(stdout)) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(`Timed out waiting for ${String(pattern)} in stdout.\nstdout so far:\n${stdout}\nstderr so far:\n${stderr}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  return {
    proc,
    stdout: () => stdout,
    stderr: () => stderr,
    waitFor,
  };
}

/** Waits for the child to exit, with a timeout so a hung child fails the test instead of the whole run. */
async function waitForExit(proc: ReturnType<typeof spawn>, timeoutMs = 5000): Promise<number | null> {
  const result = await Promise.race([
    once(proc, "exit") as Promise<[number | null, NodeJS.Signals | null]>,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("Timed out waiting for the REPL process to exit")), timeoutMs);
    }),
  ]);
  return result[0];
}

test("repl: prints a connection banner and the prompt", async () => {
  const dbPath = join(dir, "banner.pdb");
  const child = spawnRepl(dbPath);
  await child.waitFor(/pocket-shell> /);
  assert.match(child.stdout(), /No existing database at .* — created a new one\./);
  assert.match(child.stdout(), /pocket-shell — connected to/);
  assert.match(child.stdout(), /"db" is ready/);

  child.proc.stdin?.write(".exit\n");
  const code = await waitForExit(child.proc);
  assert.equal(code, 0);
});

test("repl: a command round-trips through stdin/stdout and persists to the db", async () => {
  const dbPath = join(dir, "roundtrip.pdb");
  const child = spawnRepl(dbPath);
  await child.waitFor(/pocket-shell> /);

  child.proc.stdin?.write("db.things.insertOne({ label: 'hi' })\n");
  await child.waitFor(/insertedId/);
  assert.match(child.stdout(), /acknowledged: true/);

  child.proc.stdin?.write(".exit\n");
  const code = await waitForExit(child.proc);
  assert.equal(code, 0);

  const db = pocketDb(dbPath);
  assert.equal(db.collection("things").countDocuments(), 1);
  db.close();
});

test("repl: closing stdin (Ctrl+D / EOF) exits cleanly, same as .exit", async () => {
  const dbPath = join(dir, "eof.pdb");
  const child = spawnRepl(dbPath);
  await child.waitFor(/pocket-shell> /);

  child.proc.stdin?.write("db.things.insertOne({ label: 'eof' })\n");
  await child.waitFor(/insertedId/);
  child.proc.stdin?.end(); // EOF, no ".exit"

  const code = await waitForExit(child.proc);
  assert.equal(code, 0);

  const db = pocketDb(dbPath);
  assert.equal(db.collection("things").countDocuments(), 1);
  db.close();
});

test("repl: SIGTERM closes the database and exits cleanly instead of being killed", async () => {
  const dbPath = join(dir, "sigterm.pdb");
  const child = spawnRepl(dbPath);
  await child.waitFor(/pocket-shell> /);

  // Deliberately leave stdin open (not .end()'d) — a SIGTERM/SIGINT arriving
  // while the REPL is genuinely still waiting on input is exactly the case
  // that matters here, as opposed to a signal racing an already-in-progress
  // EOF shutdown.
  child.proc.kill("SIGTERM");

  const [code, signal] = await once(child.proc, "exit");
  // A clean shutdown calls process.exit(0) itself, so Node reports a normal
  // exit code — not "killed by signal" (code null, signal set), which is
  // what an *unhandled* SIGTERM looks like.
  assert.equal(signal, null);
  assert.equal(code, 0);
});

test("repl: SIGINT closes the database and exits cleanly instead of being killed (non-TTY session)", async () => {
  // In a piped/non-interactive session (as this subprocess is, with stdio:
  // "pipe"), there's no raw-mode terminal to intercept Ctrl+C, so SIGINT
  // reaches the process directly — this is the case a bare
  // server.on("SIGINT", ...) (interactive-TTY-only) would miss.
  const dbPath = join(dir, "sigint.pdb");
  const child = spawnRepl(dbPath);
  await child.waitFor(/pocket-shell> /);

  child.proc.kill("SIGINT");

  const [code, signal] = await once(child.proc, "exit");
  assert.equal(signal, null);
  assert.equal(code, 0);
});
