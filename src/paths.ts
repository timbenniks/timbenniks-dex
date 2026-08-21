import { homedir } from "node:os";
import { join, resolve } from "node:path";

export type DexPaths = {
  home: string;
  configDir: string;
  configFile: string;
  projectsFile: string;
  dbFile: string;
  logsDir: string;
  worktreesRoot: string;
  secretsFile: string;
};

export function resolvePaths(cwd = process.cwd(), env = process.env): DexPaths {
  const homeOverride = env.DEX_HOME?.trim();
  if (homeOverride) {
    const home = resolve(cwd, homeOverride);
    return {
      home,
      configDir: home,
      configFile: join(home, "config.yaml"),
      projectsFile: join(home, "projects.yaml"),
      dbFile: join(home, "dex.db"),
      logsDir: join(home, "logs"),
      worktreesRoot: join(home, "worktrees"),
      secretsFile: join(home, "secrets.json"),
    };
  }

  const xdgConfig = env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  const xdgState = env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
  const configDir = join(xdgConfig, "dex");

  return {
    home: configDir,
    configDir,
    configFile: join(configDir, "config.yaml"),
    projectsFile: join(configDir, "projects.yaml"),
    dbFile: join(configDir, "dex.db"),
    logsDir: join(xdgState, "dex", "logs"),
    worktreesRoot: join(homedir(), ".dex", "worktrees"),
    secretsFile: join(configDir, "secrets.json"),
  };
}
