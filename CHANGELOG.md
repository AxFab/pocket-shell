# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [0.4.0] - 2026-12-27

Requires `@axfab/pocket-db` ^0.4.0.

## [0.2.0] - 2026-12-26

Requires `@axfab/pocket-db` ^0.3.1 (was ^0.1.5). Two things to know before upgrading:

- **Copy your `.pdb` files before opening them for the first time with this version**, even with `export` or
  `verify`. If a batch (`insertMany`, `updateMany`, `deleteMany`) was interrupted in a file written by
  pocket-db 0.2.1 or earlier, the first open may permanently remove writes made after it. The file format is
  unchanged.
- **Queries match array fields element-wise** since pocket-db 0.2.0: `{ tags: "x" }` now matches
  `tags: ["x", "y"]`, and `$ne`/`$nin` are the negation of that.

From the REPL and `--eval`, `db.cloneToFile("./copy.pdb")` (compacted copy) and `db.encrypted` are available.

### Added

- **Encrypted files** — every command opens files created with pocket-db's `encryptionKey`, with the key in the
  `POCKET_SHELL_KEY` environment variable: the passphrase, or the 64 hexadecimal characters of a raw key. When
  it is set, new files are created encrypted and files that are not encrypted are refused.
- **`verify` command** (`pocket-shell verify <path> [--collection <name>]... [--max-errors <n>]`) —
  wraps pocket-db's `db.verify()`: decodes every live document, prints a per-collection report and the
  invalid documents, exits `1` if any. Read-only, never creates `<path>`. `db.verify()` is also
  mentioned in the REPL banner.
- **Crash recovery notice** — when pocket-db discards an unfinished write or an uncommitted batch on open
  (`db.recovered`), a warning is printed on stderr, from every entry point.

### Changed

- **`export` orders documents by `_id`.** Since pocket-db 0.2.1 the order of an unsorted `find()` is
  unspecified (an updated document moves to the end). Exports are now deterministic: same data, same
  JSON. pocket-db answers `sort({ _id: 1 })` from its primary index, without a read-then-sort.

### Fixed

- **REPL: a SIGINT/SIGTERM received right after the prompt appeared could kill the process** without
  closing the database (stale lock file). The process-level handlers were registered after
  `repl.start()` printed the prompt; they are now registered before.

## [0.1.0] — 2026-08-25

Initial release.

### Added

- **Interactive REPL** (`pocket-shell [path]`) — a real Node `repl`, not a custom query
  language, with `db` injected into scope. `db.<collection>` is mongosh-style shorthand for
  `db.collection("<collection>")`, implemented as a plain `Proxy` over pocket-db's own API — no
  dependency needed, and nothing reimplemented: `.sort()`/`.limit()`/`.skip()`/`.toArray()` are
  pocket-db's cursor as-is. A bare cursor (e.g. `db.users.find(...)`) is materialized for display
  automatically, mongosh-style.
- **Pretty-printed results** — arrays of documents render as a table (`console.table`), everything
  else through `util.inspect` (colors, no depth limit, no `chalk`). Long strings are truncated so
  one bloated field can't flood the terminal.
- **Persistent command history** across sessions, via Node's built-in `repl` history
  (`~/.pocket_shell_history`) — nothing custom.
- **Index management, `compact()`, `drop()`, `stats()`** — the full pocket-db management surface
  (`createIndex`/`dropIndex`/`getIndexes`, `collection.drop()`, `db.compact()`) is reachable
  through `db`/`db.<collection>` with no gating. `db.stats()` and `db.<collection>.stats()` render
  mongosh-style, with a human-readable size next to every byte count (e.g. `sizeOnDisk: 292 (292 B)`).
- **`import`/`export` commands** (`pocket-shell import <path> <file.json>` /
  `pocket-shell export <path>`), also available as their own bin commands
  (`pocket-shell-import`, `pocket-shell-export`) once installed. `--collection <name>` loads/dumps
  a flat JSON array into/from one collection; omitted, a JSON object keyed by collection name — the
  two shapes round-trip a whole database. `export` never creates a database (read-only by nature);
  `import` creates one if missing, same as the REPL. Each collection is loaded with a single
  `insertMany`, validated as a whole batch before writing.
- **Non-interactive mode** (`--eval <code>`) — runs code against the opened db with the same
  globals and scope as the interactive REPL (`db`, `process`, `Buffer`, `setTimeout`, ...), prints
  the result the same way, and always closes the database before exiting. Useful for CI checks and
  for generating reproducible demo captures.
- **Missing file handling** — pocket-db creates a `.pdb` file that doesn't exist yet rather than
  erroring; pocket-shell keeps that (interactively, via `--eval`, and via `import`) but prints a
  line noting a new file was created, so it's never a silent surprise. `export` is the deliberate
  exception — it never creates a database, since exporting is read-only by nature.
- **Clean shutdown** — `.exit`, Ctrl+D (EOF), Ctrl+C (`SIGINT`), and `SIGTERM` all close the
  database before the process exits, whether the session is interactive or piped/non-interactive,
  so an interrupted session never leaves a stale lock file behind.
- **`--help` / `-h`, `--version` / `-v`**, with consistent "run `--help` for usage" hints on
  argument errors, at the top level and for both subcommands.
- **Zero-install usage** via `npx @axfab/pocket-shell ./data.pdb` — no separate install step.

[Unreleased]: https://github.com/AxFab/pocket-shell/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/AxFab/pocket-shell/releases/tag/v0.1.0
