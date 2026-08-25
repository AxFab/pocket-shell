#!/usr/bin/env node
import { run } from "./main.js";

// Thin alias for `pocket-shell export ...` (see package.json's "bin") — just
// prepends the subcommand and delegates to the same run() every entry point
// shares, so behavior (including "export --help") stays identical either way.
process.exitCode = run(["export", ...process.argv.slice(2)]);
