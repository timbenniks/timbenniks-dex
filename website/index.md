---
layout: home
hero:
  name: Dex
  text: Local-first orchestration for AI engineering
  tagline: Agents write the code. Dex runs the rest of the loop — Jira, worktrees, tests, PRs, review, and the human gate before merge.
  image:
    src: /logo.svg
    alt: Dex
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: What is Dex?
      link: /guide/what-is-dex
    - theme: alt
      text: GitHub
      link: https://github.com/timbenniks/timbenniks-dex
features:
  - icon: 🧭
    title: Coordinates, does not code
    details: Dex is not a model. It launches Claude, Codex, Pi, Cursor Agent, or a stub — then tracks evidence until a human approves.
    link: /guide/what-is-dex
    linkText: Philosophy
  - icon: 📟
    title: The TUI is the product
    details: An OpenTUI cockpit for the queue, PRs, agents, diffs, and ACP tool prompts. The CLI is the same workflow without a TTY.
    link: /product/tui
    linkText: TUI guide
  - icon: 🧩
    title: State is derived
    details: There is no set-state command. If CI is red you are fixing. If gates are green and you have not approved, it is human review.
    link: /concepts/state
    linkText: State machine
  - icon: 🔒
    title: Human gate before merge
    details: Approval is bound to the PR head SHA. --yes skips ask prompts only. It never bypasses human or disabled permissions.
    link: /concepts/permissions
    linkText: Permissions
  - icon: 🧪
    title: Demo without credentials
    details: dex init --demo ships MCP Profile Hub fixtures. Walk a ready ticket and a messy in-review PR with the stub runtime.
    link: /guide/getting-started
    linkText: Five-minute demo
  - icon: 🗂️
    title: Isolated worktrees
    details: Each task gets its own checkout and branch. Native and ACP agents run with cwd set there. DEX_HOME relocates everything for tests.
    link: /concepts/how-it-works
    linkText: How it works
---

## The loop

```text
Jira task → readiness → worktree → agent → tests → PR → review → fix → human → merge
```

Start with [prerequisites](/guide/prerequisites) and [installation](/guide/installation), then [walk the demo](/guide/getting-started).
