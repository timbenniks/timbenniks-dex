import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { playbookFor } from "./config.ts";
import { type Dex, SKILL_NAME } from "./dex.ts";

export type DoctorCheck = {
  name: string;
  ok: boolean;
  detail: string;
};

export async function doctor(dex: Dex): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  const git = gitVersion();
  checks.push({ name: "git", ok: Boolean(git), detail: git ?? "install git" });

  try {
    const project = await dex.resolveProject();
    const cfg = project.config;
    const playbook = playbookFor(cfg);
    const skill = join(project.root, ".claude", "skills", SKILL_NAME, "SKILL.md");
    checks.push(
      { name: "project", ok: true, detail: `${cfg.project.name} (${cfg.project.id})` },
      check("discovery.jql", cfg.discovery.jql, "set discovery.jql via dex setup"),
      check("discovery.project", cfg.discovery.project, "set discovery.project via dex setup"),
      check(
        "delivery.project",
        playbook.delivery.project,
        "set this codebase's delivery.project (needed to create epics)",
      ),
      check(
        "confluence.space",
        playbook.confluence.space,
        "set this codebase's confluence.space (needed to draft specs)",
      ),
      {
        name: "codebase",
        ok: Boolean(cfg.codebase.id.trim()),
        detail: cfg.codebase.id
          ? `${cfg.codebase.id} (${cfg.codebases.length} on this board)`
          : "run dex setup and set this repo's codebase id",
      },
      {
        name: "skill",
        ok: existsSync(skill),
        detail: existsSync(skill) ? skill : "run dex setup to copy the Discovery skill",
      },
    );
  } catch (error) {
    checks.push({
      name: "project",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  return checks;
}

function check(name: string, value: string, missing: string): DoctorCheck {
  const trimmed = value.trim();
  return { name, ok: Boolean(trimmed), detail: trimmed || missing };
}

function gitVersion() {
  const result = spawnSync("git", ["--version"], { encoding: "utf8", timeout: 5_000 });
  if (result.error || result.status !== 0) return undefined;
  return result.stdout.trim();
}
