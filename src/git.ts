import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

export function findGitRoot(start: string) {
  let current = start;
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
  return undefined;
}
