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
  pocket-shell import <path> <file.json> [--collection <name>]
  pocket-shell export <path> [--collection <name>]
  pocket-shell verify <path> [--collection <name>]... [--max-errors <n>]

Arguments:
  path                  Path to the .pdb file (default: pocket.pdb). Created automatically if it doesn't exist yet.

Options:
  --eval <code>         Run JS non-interactively against the opened db, print the result, then exit.
                         Useful for scripts, CI checks, and generating reproducible demo captures.
  -h, --help             Show this help and exit.
  -v, --version          Show the installed version and exit.

Environment:
  POCKET_SHELL_KEY       Key of an encrypted database: its passphrase, or the 64 hexadecimal characters of a
                         raw key. Used by every command. When set, a new file is created encrypted, and a
                         file that is not encrypted is refused.

Commands:
  import <path> <file.json> [--collection <name>]
                         Load JSON documents into <path>, creating it if it doesn't exist.
                         --collection <name>: <file.json> is an array of documents, loaded into that
                         collection. Omitted: <file.json> is an object mapping collection name to an array
                         of documents — the shape "export" (without --collection) produces.
                         Run "pocket-shell import --help" for details.

  export <path> [--collection <name>]
                         Print JSON to stdout (redirect it yourself, e.g. > out.json). Never creates <path>.
                         --collection <name>: a JSON array of that collection. Omitted: a JSON object with
                         one array per collection. Documents are ordered by _id (deterministic output).
                         Run "pocket-shell export --help" for details.

  verify <path> [--collection <name>]... [--max-errors <n>]
                         Decode every live document and report invalid ones. Exit code 1 if any.
                         Read-only, never creates <path>. Same check as db.verify() inside the REPL.
                         Run "pocket-shell verify --help" for details.

  Once installed (not just via npx), both are also available as their own commands, no leading
  "import"/"export" needed: pocket-shell-import <path> <file.json> [...], pocket-shell-export <path> [...].

Examples:
  npx @axfab/pocket-shell ./data.pdb
  npx @axfab/pocket-shell ./data.pdb --eval "db.users.find({ role: 'admin' })"
  npx @axfab/pocket-shell import ./data.pdb ./seed.json
  npx @axfab/pocket-shell export ./data.pdb --collection users > users.json
  npx @axfab/pocket-shell verify ./data.pdb

Inside the REPL, "db" is injected in scope. db.<collection> is shorthand for db.collection("<collection>"),
so db.users.find(...) works exactly like db.collection("users").find(...). Type .help for REPL commands
(.exit, .help, .editor, ...) and .exit (or Ctrl+D / Ctrl+C) to close the database cleanly and quit.

Note: this is a real JavaScript REPL, not a restricted query language — it evaluates arbitrary code,
the same way the standard Node REPL does. That's intentional (see README), and fine for a local,
single-user tool, but don't point it at untrusted input.`;
