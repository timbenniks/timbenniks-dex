import { homedir } from "node:os";
import { join, resolve } from "node:path";

export type DexPaths = {
  home: string;
  configDir: string;
  configFile: string;
  projectsFile: string;
  dbFile: string;
  workspacesDir: string;
};

/** DEX_HOME wins. Otherwise XDG config (default ~/.config/dex). */
export function resolvePaths(cwd = process.cwd(), env = process.env): DexPaths {
  const homeOverride = env.DEX_HOME?.trim();
  const configDir = homeOverride
    ? resolve(cwd, homeOverride)
    : join(env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "dex");
  return {
    home: configDir,
    configDir,
    configFile: join(configDir, "config.yaml"),
    projectsFile: join(configDir, "projects.yaml"),
    dbFile: join(configDir, "dex.db"),
    workspacesDir: join(configDir, "workspaces"),
  };
}
