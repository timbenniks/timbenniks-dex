# Dex docs

The searchable documentation site is VitePress in [`website/`](../website/README.md):

```bash
npm run docs:dev
```

Root `docs:*` scripts install `website/` dependencies automatically (Bun). You can also work inside `website/` directly — see [`website/README.md`](website/README.md).

| Guide | What it covers |
| --- | --- |
| [Getting started](guides/getting-started.md) | Install, demo walkthrough, first live project |
| [How it works](guides/how-it-works.md) | Coordination model, evidence, state machine |
| [TUI](guides/tui.md) | Screens, keys, overlays |
| [Agents](guides/agents.md) | Stub, terminal, ACP, permissions, follow-ups |
| [Configuration](guides/configuration.md) | YAML, workflow permissions, credentials, env |
| [CLI](guides/cli.md) | Command reference |

Build history (phase prompts, not onboarding): [phases](phases/README.md).

Product home: [README](../README.md).
