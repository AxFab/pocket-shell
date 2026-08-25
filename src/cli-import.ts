#!/usr/bin/env node
import { run } from "./main.js";

// Thin alias for `pocket-shell import ...` (see package.json's "bin") — just
// prepends the subcommand and delegates to the same run() every entry point
// shares, so behavior (including "import --help") stays identical either way.
process.exitCode = run(["import", ...process.argv.slice(2)]);
