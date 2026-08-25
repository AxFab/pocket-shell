/** Thrown for anything wrong with the command line itself (unknown flag, missing value). */
export class CliArgumentError extends Error {}

export interface CliOptions {
  /** Path to the `.pdb` file. Defaults to `pocket.pdb` in the current directory when omitted. */
  path?: string;
  /** Code to run non-interactively (`--eval "..."`). When set, the REPL never starts. */
  eval?: string;
  help: boolean;
  version: boolean;
}

/**
 * Parses `pocket-shell [path] [--eval <code>] [-h|--help] [-v|--version]`.
 *
 * Deliberately hand-rolled instead of pulling in an args-parsing dependency:
 * the surface is tiny (one positional, one flag with a value, two switches)
 * and pocket-db's own zero-dependency ethos is worth carrying over here.
 */
export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = { help: false, version: false };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;

    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--version" || arg === "-v") {
      options.version = true;
    } else if (arg === "--eval") {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new CliArgumentError("--eval requires a code argument, e.g. --eval \"db.getCollections()\"");
      }
      options.eval = value;
      i++;
    } else if (arg.startsWith("--eval=")) {
      options.eval = arg.slice("--eval=".length);
    } else if (arg.startsWith("-")) {
      throw new CliArgumentError(`Unknown option: ${arg}`);
    } else if (options.path === undefined) {
      options.path = arg;
    } else {
      throw new CliArgumentError(`Unexpected argument: ${arg} (a database path was already given: ${options.path})`);
    }
  }

  return options;
}

export const USAGE = `pocket-shell — interactive REPL for pocket-db, in the spirit of mongosh but without a server.

Usage:
  pocket-shell [path] [options]

Arguments:
  path                  Path to the .pdb file (default: pocket.pdb). Created automatically if it doesn't exist yet.

Options:
  --eval <code>         Run JS non-interactively against the opened db, print the result, then exit.
                         Useful for scripts, CI checks, and generating reproducible demo captures.
  -h, --help             Show this help and exit.
  -v, --version          Show the installed version and exit.

Examples:
  npx @axfab/pocket-shell ./data.pdb
  npx @axfab/pocket-shell ./data.pdb --eval "db.users.find({ role: 'admin' })"

Inside the REPL, "db" is injected in scope. db.<collection> is shorthand for db.collection("<collection>"),
so db.users.find(...) works exactly like db.collection("users").find(...). Type .help for REPL commands
(.exit, .help, .editor, ...) and .exit (or Ctrl+D / Ctrl+C) to close the database cleanly and quit.

Note: this is a real JavaScript REPL, not a restricted query language — it evaluates arbitrary code,
the same way the standard Node REPL does. That's intentional (see README), and fine for a local,
single-user tool, but don't point it at untrusted input.`;
