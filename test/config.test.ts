import { expect, test } from "bun:test";
import { join } from "node:path";
import { loadYaml, projectConfigSchema, workflowConfigSchema } from "../src/config";
import { Dex } from "../src/dex";
import { createFixtureRepo } from "./helpers";

test(
  "dex init --demo writes valid project config",
  async () => {
    const { root, home } = await createFixtureRepo();
    const dex = await Dex.open({ cwd: root, home, yes: true });
    try {
      const project = await dex.init({ demo: true, name: "MCP Profile Hub" });
      expect(project.config.project.id).toBe("mcp-profile-hub");
      expect(project.config.work.provider).toBe("demo");
      expect(project.config.tests.commands.lint).toBe("npm run lint");
      const loaded = await loadYaml(join(root, ".dex", "project.yaml"), projectConfigSchema);
      const workflow = await loadYaml(join(root, ".dex", "workflow.yaml"), workflowConfigSchema);
      expect(loaded.project.name).toBe("MCP Profile Hub");
      expect(workflow.permissions.merge_pr).toBe("human");
      const projects = dex.db.listProjects();
      expect(projects).toHaveLength(1);
    } finally {
      dex.close();
    }
  },
  { timeout: 15_000 },
);
