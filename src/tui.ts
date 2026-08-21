import {
  BoxRenderable,
  type CliRenderer,
  createCliRenderer,
  type KeyEvent,
  TextRenderable,
} from "@opentui/core";
import type { Dex } from "./dex";
import { greeting } from "./personality";
import { stateLabel } from "./state";
import type { TaskSnapshot } from "./types";
import { VERSION } from "./version";

type Screen = "home" | "work" | "prs" | "agents" | "tests" | "history" | "projects" | "settings";

const NAV: Screen[] = ["home", "work", "prs", "agents", "tests", "history", "projects", "settings"];

const THEME = {
  bg: "#10141a",
  panel: "#161c24",
  fg: "#e7ecf3",
  muted: "#8b98a5",
  accent: "#7aa2f7",
  border: "#3b4261",
  warn: "#e0af68",
  ok: "#9ece6a",
  fail: "#f7768e",
};

export async function launchTui(dex: Dex) {
  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
    targetFps: 30,
    backgroundColor: THEME.bg,
  });

  const app = new DexTui(dex, renderer);
  await app.refresh();
  app.draw();

  const onKey = (key: KeyEvent) => {
    app.handle(key);
  };
  renderer.keyInput.on("keypress", onKey);
  await new Promise<void>((resolve) => {
    renderer.once("destroy", () => {
      renderer.keyInput.off("keypress", onKey);
      resolve();
    });
  });
}

class DexTui {
  private screen: Screen = "home";
  private selected = 0;
  private navIndex = 0;
  private snapshots: TaskSnapshot[] = [];
  private projectName = "Dex";
  private status = "loading";
  private root: BoxRenderable;
  private header: TextRenderable;
  private nav: TextRenderable;
  private list: TextRenderable;
  private detail: TextRenderable;
  private footer: TextRenderable;

  constructor(
    private readonly dex: Dex,
    private readonly renderer: CliRenderer,
  ) {
    this.root = new BoxRenderable(renderer, {
      id: "root",
      width: "100%",
      height: "100%",
      flexDirection: "column",
      backgroundColor: THEME.bg,
      padding: 1,
    });
    this.header = new TextRenderable(renderer, { id: "header", fg: THEME.fg });
    this.nav = new TextRenderable(renderer, { id: "nav", fg: THEME.muted });
    const body = new BoxRenderable(renderer, {
      id: "body",
      flexGrow: 1,
      flexDirection: "row",
      gap: 2,
    });
    const listBox = new BoxRenderable(renderer, {
      id: "list-box",
      width: 42,
      border: true,
      borderStyle: "rounded",
      borderColor: THEME.border,
      backgroundColor: THEME.panel,
      padding: 1,
      title: "Work",
    });
    const detailBox = new BoxRenderable(renderer, {
      id: "detail-box",
      flexGrow: 1,
      border: true,
      borderStyle: "rounded",
      borderColor: THEME.border,
      backgroundColor: THEME.panel,
      padding: 1,
      title: "Inspector",
    });
    this.list = new TextRenderable(renderer, { id: "list", fg: THEME.fg });
    this.detail = new TextRenderable(renderer, { id: "detail", fg: THEME.fg });
    listBox.add(this.list);
    detailBox.add(this.detail);
    body.add(listBox);
    body.add(detailBox);
    this.footer = new TextRenderable(renderer, { id: "footer", fg: THEME.muted });
    this.root.add(this.header);
    this.root.add(this.nav);
    this.root.add(body);
    this.root.add(this.footer);
    renderer.root.add(this.root);
    if ("setTerminalTitle" in renderer && typeof renderer.setTerminalTitle === "function") {
      renderer.setTerminalTitle(`Dex · v${VERSION}`);
    }
  }

  async refresh() {
    try {
      const project = await this.dex.resolveProject();
      this.projectName = project.config.project.name;
      await this.dex.sync(Promise.resolve(project));
      this.snapshots = await this.dex.snapshots(project);
      this.status = `${this.snapshots.length} items`;
    } catch (error) {
      this.status = error instanceof Error ? error.message : "No project yet. Run dex init.";
      this.snapshots = [];
    }
  }

  handle(key: KeyEvent) {
    const name = key.name ?? "";
    if (name === "q") {
      this.renderer.destroy();
      return;
    }
    if (name === "?") {
      this.status =
        "j/k move · enter open · s start · f fix · r review · t test · o github · q quit";
      this.draw();
      return;
    }
    if (name === "tab") {
      this.navIndex = (this.navIndex + 1) % NAV.length;
      this.screen = NAV[this.navIndex]!;
      this.selected = 0;
      this.draw();
      return;
    }
    if (name === "j" || name === "down") {
      this.selected = Math.min(this.selected + 1, Math.max(0, this.rows().length - 1));
      this.draw();
      return;
    }
    if (name === "k" || name === "up") {
      this.selected = Math.max(0, this.selected - 1);
      this.draw();
      return;
    }
    if (name === "s") {
      void this.action("start");
      return;
    }
    if (name === "f") {
      void this.action("fix");
      return;
    }
    if (name === "r") {
      void this.action("review");
      return;
    }
    if (name === "t") {
      void this.action("test");
      return;
    }
    if (name === "o") {
      const snapshot = this.rows()[this.selected];
      const url = snapshot?.evidence.pr?.url ?? snapshot?.evidence.workItem.url;
      if (url) void Bun.$`xdg-open ${url}`.nothrow();
      return;
    }
  }

  private async action(kind: "start" | "fix" | "review" | "test") {
    const snapshot = this.rows()[this.selected];
    if (!snapshot) return;
    const id = snapshot.evidence.workItem.id;
    this.status = `${kind} ${id}…`;
    this.draw();
    try {
      if (kind === "start") await this.dex.start(id, { yes: true });
      if (kind === "fix") await this.dex.fix(id, { yes: true });
      if (kind === "review") await this.dex.review(id);
      if (kind === "test") await this.dex.test(id);
      await this.refresh();
      this.status = `${kind} ${id} done`;
    } catch (error) {
      this.status = error instanceof Error ? error.message : String(error);
    }
    this.draw();
  }

  private rows() {
    if (this.screen === "prs") return this.snapshots.filter((snapshot) => snapshot.evidence.pr);
    if (this.screen === "agents")
      return this.snapshots.filter((snapshot) => snapshot.evidence.agent);
    if (this.screen === "tests")
      return this.snapshots.filter((snapshot) => snapshot.evidence.tests.length);
    return this.snapshots;
  }

  draw() {
    const attention = this.snapshots.filter((snapshot) =>
      ["FIXING", "FAILED", "BLOCKED", "HUMAN_REVIEW"].includes(snapshot.state),
    ).length;
    this.header.content = `Dex ─ ${this.projectName}                                          v${VERSION}`;
    this.nav.content = `  ${greeting()}  ${attention ? `${attention} need attention.` : "Quiet queue."}\n  ${NAV.map((item, index) => (index === this.navIndex ? `[${label(item)}]` : label(item))).join("   ")}`;

    const rows = this.rows();
    if (!rows.length) {
      this.list.content = emptyCopy(this.screen);
      this.detail.content = this.status;
    } else {
      this.list.content = rows
        .map((snapshot, index) => {
          const prefix = index === this.selected ? "▸ " : "  ";
          const item = snapshot.evidence.workItem;
          return `${prefix}${item.id}  ${item.title}\n    ${stateLabel(snapshot.state)} · ${item.status}`;
        })
        .join("\n");
      const snapshot = rows[this.selected]!;
      this.detail.content = detailCopy(snapshot, this.screen);
    }
    this.footer.content = `  ${this.status}\n  j/k  ↵ open  s start  f fix  r review  t test  o open  ? help  q quit`;
  }
}

function label(screen: Screen) {
  if (screen === "prs") return "Pull requests";
  return screen[0]!.toUpperCase() + screen.slice(1);
}

function emptyCopy(screen: Screen) {
  switch (screen) {
    case "work":
      return "No work items.\nRun dex init --demo\nor connect Jira.";
    case "prs":
      return "No pull requests yet.";
    case "agents":
      return "No agent sessions.";
    case "tests":
      return "No test runs yet.";
    case "history":
      return "History is empty.";
    default:
      return "Nothing here yet.\nDex is ready when you are.";
  }
}

function detailCopy(snapshot: TaskSnapshot, screen: Screen) {
  const item = snapshot.evidence.workItem;
  const pr = snapshot.evidence.pr;
  const lines = [
    item.id,
    item.title,
    "",
    `State            ${stateLabel(snapshot.state)}`,
    `Jira             ${item.status}`,
    `Readiness        ${snapshot.evidence.readiness?.score ?? "n/a"}%`,
    `Branch           ${snapshot.evidence.worktree?.branch ?? "none"}`,
    `PR               ${pr ? `#${pr.number}` : "none"}`,
    `CI               ${pr ? `${pr.checks.filter((check) => check.status === "passed").length}/${pr.checks.length}` : "n/a"}`,
    `Reviews          ${pr ? `${pr.conversations.filter((item) => !item.resolved).length} unresolved` : "n/a"}`,
    `Human review     ${snapshot.evidence.humanApproved ? "approved" : snapshot.evidence.humanReviewRequired ? "pending" : "n/a"}`,
    "",
    "Suggested",
    snapshot.recommendation.reason,
  ];
  if (screen === "tests") {
    lines.push("", "Recent tests");
    for (const run of snapshot.evidence.tests.slice(0, 6)) {
      lines.push(`${run.status === "passed" ? "✓" : "✗"} ${run.name}`);
    }
  }
  return lines.join("\n");
}
