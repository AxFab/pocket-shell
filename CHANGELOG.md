# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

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
