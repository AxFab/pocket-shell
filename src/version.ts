import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const moduleDir = dirname(fileURLToPath(import.meta.url));

/**
 * Reads the package version straight from `package.json` instead of a
 * baked-in constant, so it never drifts from what actually got published.
 *
 * Works both from the compiled `dist/version.js` (package root is one level
 * up) and would work from `src/` too if ever run directly, since the layout
 * is the same relative shape either way.
 */
export function getVersion(): string {
  const pkgPath = join(moduleDir, "..", "package.json");
  const raw = readFileSync(pkgPath, "utf8");
  const pkg = JSON.parse(raw) as { version?: string };
  return pkg.version ?? "0.0.0";
}
