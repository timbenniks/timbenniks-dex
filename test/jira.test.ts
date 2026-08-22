import { expect, test } from "bun:test";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { LoadedProject } from "../src/config";
import { loadYaml, projectConfigSchema } from "../src/config";
import { Dex } from "../src/dex";
import { DexError } from "../src/errors";
import {
  acliLogin,
  adfToText,
  DEFAULT_JIRA_SITE,
  groupStatus,
  JiraProvider,
  jiraBrowseBase,
  jiraHost,
  parseAcliIssues,
} from "../src/jira";
import { createFixtureRepo, tempDir } from "./helpers";

const GROUPS = {
  ready: ["To Do"],
  active: ["In Progress"],
  review: ["In Review"],
};

async function fakeAcli(script: string) {
  const bin = await tempDir("dex-acli");
  await writeFile(join(bin, "acli"), `#!/bin/sh\n${script}\n`);
  await chmod(join(bin, "acli"), 0o755);
  return bin;
}

async function liveProject(root: string) {
  return {
    config: {
      project: { name: "hub", id: "hub", root },
      git: { remote: "origin", base_branch: "main" },
      github: { provider: "gh" as const },
      work: { provider: "jira" as const },
      jira: {
        site: DEFAULT_JIRA_SITE,
        queue: { jql: "assignee = currentUser()" },
        fields: ["summary", "status", "priority", "assignee", "labels", "description"],
        status_groups: {
          ready: ["To Do", "Ready for Development"],
          active: ["In Progress"],
          review: ["In Review"],
          done: ["Done"],
          backlog: ["Backlog"],
        },
      },
      agents: {
        default: "implementation",
        implementation: {
          runtime: "stub" as const,
          agent: "stub",
          instructions: ".dex/agents/implementation.md",
        },
        review: {
          runtime: "stub" as const,
          agent: "stub",
          instructions: ".dex/agents/review.md",
        },
        fix: { runtime: "stub" as const, agent: "stub", instructions: ".dex/agents/fix.md" },
        ticket: { runtime: "stub" as const, agent: "stub", instructions: ".dex/agents/ticket.md" },
      },
      tests: { commands: {} },
    },
    workflow: {
      version: 1 as const,
      permissions: {} as never,
      workflow: {} as never,
    },
    root,
    dexDir: join(root, ".dex"),
  } as unknown as LoadedProject;
}

test("parseAcliIssues accepts arrays, wrappers, and a single issue", () => {
  expect(parseAcliIssues('[{"key":"MCP-1"}]').map((item) => item.key)).toEqual(["MCP-1"]);
  expect(parseAcliIssues('{"issues":[{"key":"MCP-2"}]}')[0]?.key).toBe("MCP-2");
  expect(parseAcliIssues('{"key":"MCP-3","summary":"Hi"}')[0]?.key).toBe("MCP-3");
  expect(parseAcliIssues("not json")).toEqual([]);
});

test("jira host helpers normalize the Contentstack site", () => {
  expect(jiraHost("https://contentstack.atlassian.net/")).toBe("contentstack.atlassian.net");
  expect(jiraBrowseBase("contentstack.atlassian.net")).toBe("https://contentstack.atlassian.net");
});

test("adfToText and groupStatus still classify Jira fields", () => {
  expect(
    adfToText({ type: "doc", content: [{ type: "paragraph", content: [{ text: "Hi" }] }] }),
  ).toBe("Hi");
  expect(groupStatus("In Progress", GROUPS)).toBe("active");
});

test("JiraProvider lists and views work items through acli", async () => {
  const bin = await fakeAcli(`
case " $* " in
  *" workitem search "*)
    echo '[{"key":"MCP-482","fields":{"summary":"Profile discovery","status":{"name":"To Do"},"priority":{"name":"Medium"},"labels":["mcp"],"description":"Goal"}}]'
    ;;
  *" workitem view "*)
    echo '{"key":"MCP-482","summary":"Profile discovery","status":"To Do","description":"Goal"}'
    ;;
  *)
    echo "unexpected $*" >&2
    exit 1
    ;;
esac
`);
  const previous = process.env.PATH;
  process.env.PATH = `${bin}:${previous ?? ""}`;
  try {
    const root = await tempDir("dex-jira-root");
    const provider = new JiraProvider(await liveProject(root));
    const items = await provider.listWorkItems();
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe("MCP-482");
    expect(items[0]?.statusGroup).toBe("ready");
    expect(items[0]?.url).toBe("https://contentstack.atlassian.net/browse/MCP-482");
    const one = await provider.getWorkItem("MCP-482");
    expect(one.title).toBe("Profile discovery");
    expect(one.description).toBe("Goal");
  } finally {
    process.env.PATH = previous;
  }
});

test("JiraProvider edit, comment, and transition call acli", async () => {
  const log = join(await tempDir("dex-acli-log"), "calls.log");
  const bin = await fakeAcli(`
echo "$*" >> ${JSON.stringify(log)}
case " $* " in
  *" workitem comment "*|*" workitem edit "*|*" workitem transition "*) exit 0 ;;
  *) exit 1 ;;
esac
`);
  const previous = process.env.PATH;
  process.env.PATH = `${bin}:${previous ?? ""}`;
  try {
    const provider = new JiraProvider(await liveProject(await tempDir("dex-jira-root")));
    await provider.comment("MCP-1", "ship it");
    await provider.update("MCP-1", {
      title: "New title",
      description: "Body\n\nMore",
      labels: ["mcp"],
    });
    await provider.transition("MCP-1", "In Progress");
    const calls = await Bun.file(log).text();
    expect(calls).toContain("workitem comment create --key MCP-1 --body ship it");
    expect(calls).toContain("workitem edit --key MCP-1 --yes --summary New title --labels mcp");
    expect(calls).toContain("description-file");
    expect(calls).toContain("workitem transition --key MCP-1 --status In Progress --yes");
  } finally {
    process.env.PATH = previous;
  }
});

test("acliLogin web OAuth does not pass --site", async () => {
  const log = join(await tempDir("dex-acli-web-log"), "calls.log");
  const bin = await fakeAcli(`
echo "$*" >> ${JSON.stringify(log)}
if [ "$1" = jira ] && [ "$2" = auth ] && [ "$3" = login ] && [ "$4" = --web ]; then
  exit 0
fi
echo "unexpected $*" >&2
exit 1
`);
  const previous = process.env.PATH;
  process.env.PATH = `${bin}:${previous ?? ""}`;
  try {
    await acliLogin({
      site: DEFAULT_JIRA_SITE,
      web: true,
    });
    const calls = await Bun.file(log).text();
    expect(calls.trim()).toBe("jira auth login --web");
    expect(calls).not.toContain("--site");
  } finally {
    process.env.PATH = previous;
  }
});

test("JiraProvider maps acli auth failures", async () => {
  const bin = await fakeAcli(`echo 'not authenticated' >&2; exit 1`);
  const previous = process.env.PATH;
  process.env.PATH = `${bin}:${previous ?? ""}`;
  try {
    const provider = new JiraProvider(await liveProject(await tempDir("dex-jira-root")));
    let caught: unknown;
    try {
      await provider.listWorkItems();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DexError);
    expect((caught as DexError).code).toBe("JIRA_AUTH");
  } finally {
    process.env.PATH = previous;
  }
});

test(
  "live init defaults Jira to Contentstack",
  async () => {
    const { root, home } = await createFixtureRepo();
    const dex = await Dex.open({ cwd: root, home, yes: true });
    try {
      await dex.init({ name: "MCP Profile Hub" });
      const loaded = await loadYaml(join(root, ".dex", "project.yaml"), projectConfigSchema);
      expect(loaded.work.provider).toBe("jira");
      expect(loaded.jira.site).toBe("https://contentstack.atlassian.net");
    } finally {
      dex.close();
    }
  },
  { timeout: 15_000 },
);
