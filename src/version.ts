import { createRequire } from "node:module";

// Single source of truth is package.json. Works from src/ (dev) and dist/ (installed).
const pkg = createRequire(import.meta.url)("../package.json") as { version: string };

export const VERSION: string = pkg.version;
