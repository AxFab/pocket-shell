import { CliArgumentError, parseArgs, USAGE } from "./args.js";
import { EXPORT_USAGE, parseExportArgs, runExport } from "./commands/export.js";
import { IMPORT_USAGE, parseImportArgs, runImport } from "./commands/import.js";
import { parseVerifyArgs, runVerify, VERIFY_USAGE } from "./commands/verify.js";
import { openReportingNewFile } from "./db.js";
import { runEval } from "./eval.js";
import { startRepl } from "./repl.js";
import { getVersion } from "./version.js";

/** Default filename when no path is given — .pdb to match this package's own file extension convention (pocket-db itself defaults to "pocket.db" when used as a library). */
const DEFAULT_DATABASE_PATH = "pocket.pdb";

/**
 * Entry point shared by the `pocket-shell` bin and by tests — kept separate
 * from `cli.ts` so it can be called with an explicit `argv` and observed
 * without spawning a process.
 *
 * Returns the process exit code the caller should use.
 */
export function run(argv: readonly string[]): number {
  const [first, ...rest] = argv;

  // "import"/"export" (SPECS.md §6) and "verify" are subcommands of the main binary, as
  // well as their own dedicated bin aliases (pocket-shell-import/-export —
  // see cli-import.ts/cli-export.ts, which call run() with the subcommand
  // already prepended). A file literally named "import" or "export" can't be
  // opened by position here; pass its path explicitly some other way (e.g.
  // "./import") — the same reserved-word trade-off other CLIs with
  // subcommands (git, npm, ...) make.
  if (first === "import") {
    return dispatchImport(rest);
  }
  if (first === "export") {
    return dispatchExport(rest);
  }
  if (first === "verify") {
    return dispatchVerify(rest);
  }

  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    if (err instanceof CliArgumentError) {
      console.error(err.message);
      console.error('\nRun "pocket-shell --help" for usage.');
      return 1;
    }
    throw err;
  }

  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  if (options.version) {
    console.log(getVersion());
    return 0;
  }

  const dbPath = options.path ?? DEFAULT_DATABASE_PATH;

  let db;
  try {
    db = openReportingNewFile(dbPath);
  } catch (err) {
    console.error(`Could not open "${dbPath}": ${(err as Error).message}`);
    return 1;
  }

  if (options.eval !== undefined) {
    return runEval(db, options.eval);
  }

  startRepl({ db, dbPath });
  return 0;
}

function dispatchImport(argv: readonly string[]): number {
  try {
    const parsed = parseImportArgs(argv);
    if (parsed.help) {
      console.log(IMPORT_USAGE);
      return 0;
    }
    return runImport(parsed.options);
  } catch (err) {
    if (err instanceof CliArgumentError) {
      console.error(err.message);
      console.error('\nRun "pocket-shell import --help" for usage.');
      return 1;
    }
    throw err;
  }
}

function dispatchExport(argv: readonly string[]): number {
  try {
    const parsed = parseExportArgs(argv);
    if (parsed.help) {
      console.log(EXPORT_USAGE);
      return 0;
    }
    return runExport(parsed.options);
  } catch (err) {
    if (err instanceof CliArgumentError) {
      console.error(err.message);
      console.error('\nRun "pocket-shell export --help" for usage.');
      return 1;
    }
    throw err;
  }
}

function dispatchVerify(argv: readonly string[]): number {
  try {
    const parsed = parseVerifyArgs(argv);
    if (parsed.help) {
      console.log(VERIFY_USAGE);
      return 0;
    }
    return runVerify(parsed.options);
  } catch (err) {
    if (err instanceof CliArgumentError) {
      console.error(err.message);
      console.error('\nRun "pocket-shell verify --help" for usage.');
      return 1;
    }
    throw err;
  }
}
