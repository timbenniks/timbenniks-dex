import { branchName } from "./branch.ts";
import type { DexDb } from "./db.ts";
import { now } from "./db.ts";
import type { Claim, Epic, Idea, Spec, Subtask } from "./types.ts";

export function seedDemo(db: DexDb, projectId: string) {
  const stamp = now();
  const ideas: Idea[] = [
    {
      key: "PD-12",
      title: "Profile discovery",
      description: "Clients enumerate MCP profiles without initialization.",
      status: "Ready",
      maturity: "Now",
      rank: 1,
      url: "https://example.atlassian.net/browse/PD-12",
      updatedAt: stamp,
    },
    {
      key: "PD-18",
      title: "Audit log redaction",
      description: "Redact secrets from MCP audit logs.",
      status: "Ready",
      maturity: "Now",
      rank: 2,
      url: "https://example.atlassian.net/browse/PD-18",
      updatedAt: stamp,
    },
    {
      key: "PD-21",
      title: "OAuth errors",
      description: "Surface OAuth error states in the transport.",
      status: "Exploring",
      maturity: "Next",
      rank: 1,
      url: "https://example.atlassian.net/browse/PD-21",
      updatedAt: stamp,
    },
    {
      key: "PD-30",
      title: "Session keepalive",
      status: "Backlog",
      maturity: "Later",
      rank: 1,
      url: "https://example.atlassian.net/browse/PD-30",
      updatedAt: stamp,
    },
  ];
  for (const idea of ideas) db.upsertIdea(projectId, idea);

  const specs: Spec[] = [
    {
      ideaKey: "PD-12",
      kind: "prd",
      title: "PRD: Profile discovery",
      pageId: "1001",
      url: "https://example.atlassian.net/wiki/spaces/PROD/pages/1001",
    },
    {
      ideaKey: "PD-18",
      kind: "prd",
      title: "PRD: Audit log redaction",
      pageId: "1002",
      url: "https://example.atlassian.net/wiki/spaces/PROD/pages/1002",
    },
    {
      ideaKey: "PD-18",
      kind: "trd",
      title: "TRD: Audit log redaction",
      pageId: "1003",
      url: "https://example.atlassian.net/wiki/spaces/PROD/pages/1003",
    },
  ];
  for (const spec of specs) db.upsertSpec(projectId, spec);

  const epic: Epic = {
    key: "MCP-100",
    ideaKey: "PD-12",
    title: "Profile discovery",
    status: "In Progress",
  };
  db.upsertEpic(projectId, epic);

  const subtasks: Subtask[] = [
    {
      key: "MCP-101",
      epicKey: "MCP-100",
      title: "List profiles API",
      status: "In Progress",
      branch: branchName("feat", "MCP-101", "List profiles API"),
      codebases: ["api"],
      dod: [
        { text: "GET /profiles returns the catalog", done: true },
        { text: "Invalid ids return structured errors", done: false },
        { text: "Unit tests cover the happy path", done: false },
      ],
    },
    {
      key: "MCP-102",
      epicKey: "MCP-100",
      title: "Invalid profile errors",
      status: "To Do",
      branch: branchName("feat", "MCP-102", "Invalid profile errors"),
      codebases: ["api"],
      dod: [
        { text: "404 for unknown profiles", done: false },
        { text: "Error body matches existing transport", done: false },
      ],
    },
    {
      key: "MCP-103",
      epicKey: "MCP-100",
      title: "Profile picker UI",
      status: "To Do",
      branch: branchName("feat", "MCP-103", "Profile picker UI"),
      codebases: ["website"],
      dod: [{ text: "Picker lists recorded profiles", done: false }],
    },
  ];
  for (const subtask of subtasks) db.upsertSubtask(projectId, subtask);

  const claim: Claim = {
    subtaskKey: "MCP-101",
    agent: "claude",
    note: "demo seed",
    startedAt: stamp,
  };
  db.setClaim(projectId, claim);
  db.setMeta(projectId, "lastIngestAt", stamp);
}
