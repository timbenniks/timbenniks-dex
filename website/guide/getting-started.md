# Getting started

```bash
dex setup --demo --yes --name "MCP Profile Hub"
dex doctor
dex ideas
dex status PD-12
dex look ideas
dex serve
```

`PD-12` has a PRD, epic `MCP-100`, and Claude claimed `MCP-101`. `dex status PD-18` should recommend creating an epic. `dex status PD-21` should recommend a PRD.

Point Claude at Dex:

```bash
claude mcp add dex -- dex mcp
```

Then ask it to work a Discovery idea. It should call `status` and ask you before creating anything.
