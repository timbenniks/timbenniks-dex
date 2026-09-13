import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { branchName } from "./branch.ts";
import type { LoadedProject } from "./config.ts";
import { playbookFor, specTemplates } from "./config.ts";
import type {
  IdeaView,
  LookEpic,
  LookIdea,
  LookIdeas,
  LookSpec,
  LookSubtask,
  SpecKind,
} from "./types.ts";

export function lookIdeas(project: LoadedProject): LookIdeas {
  const discovery = project.config.discovery;
  const field = project.config.codebases[0]?.match.field || "labels";
  return {
    project: discovery.project,
    jql: discovery.jql,
    maturityField: discovery.maturity_field,
    maturityOrder: discovery.maturity_order,
    fields: [
      "key",
      "summary",
      "status",
      "description",
      discovery.maturity_field,
      "issuelinks",
      field,
    ],
    rankHint: "Order by the board rank field, then keep Dex rank in record_ideas.",
    codebaseField: field,
    thisCodebase: project.config.codebase.id,
    codebases: project.config.codebases.map((entry) => {
      const playbook = playbookFor(project.config, entry.id);
      return {
        id: entry.id,
        name: entry.name,
        field: entry.match.field,
        values: entry.match.values,
        root: entry.root,
        deliveryProject: playbook.delivery.project,
        confluenceSpace: playbook.confluence.space,
        parentPage: playbook.confluence.parent_page,
      };
    }),
  };
}

export function lookIdea(key: string, cached?: IdeaView): LookIdea {
  return {
    key,
    cached,
    fetch: `Load ${key} with issuelinks, remotelinks, and the codebase field (labels, components, or the configured custom field). Map field values through Dex codebases, then record the idea, specs, Implements epics, and child subtasks with their codebase ids.`,
  };
}

export async function lookSpec(
  project: LoadedProject,
  ideaKey: string,
  kind: SpecKind,
  title: string,
): Promise<LookSpec> {
  const playbook = playbookFor(project.config);
  const heading = kind.toUpperCase();
  const pageTitle = `${heading}: ${title}`;
  return {
    ideaKey,
    kind,
    space: playbook.confluence.space,
    parentPage: playbook.confluence.parent_page,
    title: pageTitle,
    template: await readTemplate(project, kind, ideaKey, title),
    remoteLink: `Create the Confluence page in space ${playbook.confluence.space || "(set this codebase's confluence.space)"} under "${playbook.confluence.parent_page}", then POST a Jira remotelink on ${ideaKey} with the page url and title "${pageTitle}". This is for codebase ${playbook.codebase}, not a sibling repo. Record the spec in Dex.`,
    codebase: playbook.codebase,
  };
}

export function lookEpic(project: LoadedProject, ideaKey: string): LookEpic {
  const playbook = playbookFor(project.config);
  const delivery = playbook.delivery;
  return {
    ideaKey,
    deliveryProject: delivery.project,
    epicType: delivery.epic_type,
    linkType: delivery.link_type,
    recipe: `Create a ${delivery.epic_type} in ${delivery.project || "(this codebase's delivery.project)"}. Link it to ${ideaKey} as ${delivery.link_type} / is implemented by so it appears on the Delivery tab. Do not open a sibling repo's Jira project. Then record_epic.`,
    codebase: playbook.codebase,
  };
}

export function lookSubtask(
  project: LoadedProject,
  epicKey: string,
  title: string,
  keyHint?: string,
): LookSubtask {
  const playbook = playbookFor(project.config);
  const delivery = playbook.delivery;
  const git = project.config.git;
  const key = keyHint ?? "SUB-KEY";
  return {
    epicKey,
    deliveryProject: delivery.project,
    subtaskType: delivery.subtask_type,
    branch: branchName(git.branch_prefix, key, title),
    baseBranch: git.base_branch,
    remote: git.remote,
    repoRoot: project.root,
    codebase: project.config.codebase.id,
    dodFormat: `Put a markdown checkbox list in the subtask description. Cut ${branchName(git.branch_prefix, key, title)} from ${git.base_branch} in this repo (${project.root}), not in another codebase. Record the subtask with codebases: [${project.config.codebase.id}].`,
  };
}

async function readTemplate(project: LoadedProject, kind: SpecKind, key: string, title: string) {
  const file = kind === "trd" ? "trd.md" : "prd.md";
  const fallback = specTemplates[file] ?? specTemplates["prd.md"]!;
  let body = fallback;
  try {
    body = await readFile(join(project.dexDir, "templates", file), "utf8");
  } catch {
    body = fallback;
  }
  return body.replaceAll("{{key}}", key).replaceAll("{{title}}", title);
}
