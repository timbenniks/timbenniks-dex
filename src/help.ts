export function helpText(topic?: string) {
  const key = (topic ?? "index").toLowerCase();
  return topics[key] ?? topics.index;
}

const topics: Record<string, string> = {
  index: `Dex is playbook and memory for a Jira Product Discovery board.

Prefer MCP:  dex mcp
             claude mcp add dex -- dex mcp
CLI works too. Pass every flag you need. Add --json for machines. Add --yes
to skip prompts. DEX_YES=1 and CI=true also skip prompts.

Humans: bare \`dex\` is a menu. Agents: do not use the menu. Use flags.

Topics:  dex help look | record | status | setup | mcp

Examples
  dex status PD-12 --json
  dex look spec --key PD-12 --kind prd --json
  dex record epic --key MCP-100 --idea PD-12 --title "Profile discovery" --json

Errors print three lines: what failed, a code, and what you can do.
Set DEX_DEBUG=1 for stack traces.
`,

  mcp: `MCP is the preferred agent interface. Same verbs as the CLI.

Tools
  look_ideas          JQL, fields, codebase map
  look_idea           fetch recipe for one idea
  look_spec           Confluence space/parent for THIS repo
  look_epic           delivery Jira project for THIS repo
  look_subtask        branch from this repo's base branch
  branch_name         print feat/KEY-slug
  status              options, not orders
  board               cached board
  record_ideas        record_idea  record_spec  record_epic
  record_subtask      record_dod  record_claim  record_release
  record_codebase     attach a ticket to a git repo
  forget              remove a key (and its children) from the cache
  resources/read      skill://dex/dex-discovery

Parents must exist: record the idea before its spec or epic, and the epic
before its subtasks. Tool failures come back as isError results with a code
and a hint.

Loop: status -> show options -> wait -> look_* -> Atlassian -> record_* -> status
`,

  look: `Look prints a recipe. Dex does not call Jira or Confluence.

  dex look ideas --json
  dex look idea --key PD-12 --json
  dex look spec --key PD-12 --kind prd --json
  dex look epic --key PD-12 --json
  dex look subtask --key MCP-100 --title "List profiles API" --json
  dex look subtask --key MCP-100 --title "List profiles API" --key-hint MCP-101 --json

On a TTY with missing flags, Dex asks. Agents should pass every flag.
`,

  record: `Record stores what you already fetched or created.

  dex record idea --key PD-12 --title "Profile discovery" --maturity Now --rank 1 --json
  dex record spec --idea PD-12 --spec prd --title "PRD: ..." --url https://... --json
  dex record epic --key MCP-100 --idea PD-12 --title "Profile discovery" --json
  dex record subtask --key MCP-101 --epic MCP-100 --title "List API" --dod "tests,docs" --json
  dex record dod --key MCP-101 --text tests --done --json
  dex record claim --key MCP-101 --agent claude --note "picking this up" --json
  dex record release --key MCP-101 --json
  dex record codebase --key MCP-101 --codebase api --json
  dex record ideas --file ideas.json --json

Subtasks default to this repo's codebase if you omit --codebase.
Parents must already be recorded: idea before spec or epic, epic before subtask.

Undo a record:

  dex forget MCP-101 --yes --json        subtask and its claim
  dex forget MCP-100 --yes --json        epic, its subtasks, their claims
  dex forget PD-12 --yes --json          idea and everything under it
  dex forget PD-12 --spec trd --yes      only the TRD link on PD-12

Forget only touches the local cache. Jira and Confluence are untouched.
`,

  status: `Status recommends an option and always lists others. Ask the human.

  dex status --json
  dex status PD-12 --json
  dex idea PD-12 --json
  dex ideas --json
  dex board --json
  dex branch MCP-101 "List profiles API" --json

Without a key, status picks the most mature idea on the board and says so.
In this checkout, start_subtask only points at work tagged for this codebase.
`,

  setup: `Setup writes this repo's .dex/ and the shared board playbook under Dex home.

  dex setup                       interactive
  dex setup --demo --yes --name "MCP Profile Hub"
  dex setup --yes --name "MCP Profile Hub" --codebase api --delivery MCP --space PROD --values api
  dex setup --yes --join --workspace mcp-profile-hub --codebase website --delivery WEB --space WEB

Discovery JQL is shared. Delivery Jira project and Confluence space are per repo.
Other commands: dex doctor, dex config, dex projects, dex codebases.
`,
};
