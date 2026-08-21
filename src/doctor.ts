import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Dex } from "./dex";
import { which } from "./process";
import { VERSION } from "./version";

export type DoctorCheck = {
  id: string;
  label: string;
  ok: boolean;
  warning?: boolean;
  detail?: string;
};

export async function doctor(dex: Dex, cwd = dex.cwd) {
  const checks: DoctorCheck[] = [];
  checks.push({ id: "version", label: "Dex version", ok: true, detail: VERSION });
  checks.push({
    id: "runtime",
    label: "runtime",
    ok: typeof Bun !== "undefined",
    detail: typeof Bun !== "undefined" ? `bun ${Bun.version}` : "bun missing",
  });
  checks.push({
    id: "database",
    label: "SQLite",
    ok: existsSync(dex.paths.dbFile),
    detail: dex.paths.dbFile,
  });

  const git = await which("git");
  checks.push({ id: "git", label: "git", ok: Boolean(git), detail: git ?? "not on PATH" });

  const gh = await which("gh");
  checks.push({ id: "gh", label: "gh", ok: Boolean(gh), detail: gh ?? "not on PATH" });
  if (gh) {
    const auth = await Bun.$`gh auth status`.quiet().nothrow();
    checks.push({
      id: "github-auth",
      label: "GitHub authenticated",
      ok: auth.exitCode === 0,
      detail: auth.exitCode === 0 ? "gh auth ok" : "run gh auth login",
    });
  }

  const jira =
    Boolean(dex.global.jira?.site && dex.global.jira?.email) || Boolean(process.env.DEX_JIRA_TOKEN);
  checks.push({
    id: "jira",
    label: "Jira",
    ok: jira,
    warning: !jira,
    detail: jira
      ? (dex.global.jira?.site ?? "env token")
      : "run dex auth jira (or use demo provider)",
  });

  const claude = await which("claude");
  checks.push({
    id: "claude",
    label: "Claude",
    ok: Boolean(claude),
    warning: !claude,
    detail: claude ?? "not installed; stub runtime still works",
  });

  checks.push({
    id: "acp",
    label: "ACP adapter",
    ok: true,
    detail: "Dex ACP runtime available (--runtime acp)",
  });

  const codex = await which("codex");
  checks.push({
    id: "codex",
    label: "Codex",
    ok: Boolean(codex),
    warning: !codex,
    detail: codex ?? "optional; set agents.*.agent: codex",
  });

  const tmux = await which("tmux");
  checks.push({
    id: "tmux",
    label: "tmux",
    ok: Boolean(tmux),
    warning: !tmux,
    detail: tmux ?? "native attach needs tmux",
  });

  const projectYaml = join(cwd, ".dex", "project.yaml");
  checks.push({
    id: "project",
    label: "project config",
    ok: existsSync(projectYaml) || dex.db.listProjects().length > 0,
    detail: existsSync(projectYaml) ? projectYaml : `${dex.db.listProjects().length} registered`,
  });

  return checks;
}
