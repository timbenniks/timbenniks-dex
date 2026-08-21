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
import type { DexEvent, TaskSnapshot } from "./types";
import { VERSION } from "./version";

type Screen = "home" | "work" | "prs" | "agents" | "tests" | "history" | "projects" | "settings";

const NAV: Screen[] = ["home", "work", "prs", "agents", "tests", "history", "projects", "settings"];

const PALETTE = [
  { id: "start", label: "Start task with agent" },
  { id: "enrich", label: "Enrich ticket (Dex applies the Jira update)" },
  { id: "fix", label: "Fix failing CI or review comments" },
  { id: "review", label: "Review against acceptance criteria" },
  { id: "test", label: "Run local validation" },
  { id: "approve", label: "Record human approval" },
  { id: "merge", label: "Merge a ready PR" },
  { id: "diff", label: "Show PR diff" },
  { id: "sync", label: "Refresh Jira and GitHub" },
  { id: "quit", label: "Quit Dex" },
];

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

const THEMES: Record<string, typeof THEME> = {
  dark: THEME,
  auto: THEME,
  midnight: {
    bg: "#0b1020",
    panel: "#12182a",
    fg: "#d7e3ff",
    muted: "#7f8db0",
    accent: "#8cb4ff",
    border: "#2a3555",
    warn: "#e0af68",
    ok: "#9ece6a",
    fail: "#f7768e",
  },
  light: {
    bg: "#f4f1ea",
    panel: "#fffdf8",
    fg: "#1b1b18",
    muted: "#6f6a60",
    accent: "#3d5a80",
    border: "#c9c2b4",
    warn: "#9a6700",
    ok: "#3f6f4e",
    fail: "#a32d2d",
  },
  "high-contrast": {
    bg: "#000000",
    panel: "#111111",
    fg: "#ffffff",
    muted: "#dddddd",
    accent: "#ffff00",
    border: "#ffffff",
    warn: "#ffff00",
    ok: "#00ff00",
    fail: "#ff0000",
  },
};

function resolveTheme(name?: string) {
  return THEMES[name ?? "dark"] ?? THEME;
}

export async function launchTui(dex: Dex) {
  const theme = resolveTheme(dex.global.appearance?.theme);
  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
    targetFps: 30,
    backgroundColor: theme.bg,
  });

  try {
    process.stdout.write(`\x1b]0;Dex\x07`);
  } catch {
    // non-TTY
  }

  const app = new DexTui(dex, renderer, theme);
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
  private events: DexEvent[] = [];
  private overlay: "none" | "palette" | "inspect" = "none";
  private paletteQuery = "";
  private paletteIndex = 0;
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
    theme = THEME,
  ) {
    this.root = new BoxRenderable(renderer, {
      id: "root",
      width: "100%",
      height: "100%",
      flexDirection: "column",
      backgroundColor: theme.bg,
      padding: 1,
    });
    this.header = new TextRenderable(renderer, { id: "header", fg: theme.fg });
    this.nav = new TextRenderable(renderer, { id: "nav", fg: theme.muted });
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
      borderColor: theme.border,
      backgroundColor: theme.panel,
      padding: 1,
      title: "Work",
    });
    const detailBox = new BoxRenderable(renderer, {
      id: "detail-box",
      flexGrow: 1,
      border: true,
      borderStyle: "rounded",
      borderColor: theme.border,
      backgroundColor: theme.panel,
      padding: 1,
      title: "Inspector",
    });
    this.list = new TextRenderable(renderer, { id: "list", fg: theme.fg });
    this.detail = new TextRenderable(renderer, { id: "detail", fg: theme.fg });
    listBox.add(this.list);
    detailBox.add(this.detail);
    body.add(listBox);
    body.add(detailBox);
    this.footer = new TextRenderable(renderer, { id: "footer", fg: theme.muted });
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
      this.events = await this.dex.history();
      this.status = `${this.snapshots.length} items`;
    } catch (error) {
      this.status = error instanceof Error ? error.message : "No project yet. Run dex init.";
      this.snapshots = [];
    }
  }

  handle(key: KeyEvent) {
    const name = key.name ?? "";
    const raw = (key as { sequence?: string; raw?: string }).sequence ?? "";

    if (this.overlay === "palette") {
      if (name === "escape") {
        this.overlay = "none";
        this.paletteQuery = "";
        this.draw();
        return;
      }
      if (name === "backspace") {
        this.paletteQuery = this.paletteQuery.slice(0, -1);
        this.paletteIndex = 0;
        this.draw();
        return;
      }
      if (name === "down" || name === "j") {
        this.paletteIndex = Math.min(
          this.paletteIndex + 1,
          Math.max(0, this.paletteHits().length - 1),
        );
        this.draw();
        return;
      }
      if (name === "up" || name === "k") {
        this.paletteIndex = Math.max(0, this.paletteIndex - 1);
        this.draw();
        return;
      }
      if (name === "return" || name === "enter") {
        const hit = this.paletteHits()[this.paletteIndex];
        this.overlay = "none";
        this.paletteQuery = "";
        if (hit) void this.runPalette(hit.id);
        else this.draw();
        return;
      }
      const ch = raw.length === 1 ? raw : name.length === 1 ? name : "";
      if (ch && ch !== "/") {
        this.paletteQuery += ch;
        this.paletteIndex = 0;
        this.draw();
      }
      return;
    }

    if (this.overlay === "inspect" && (name === "escape" || name === "i")) {
      this.overlay = "none";
      this.draw();
      return;
    }

    if (name === "q") {
      this.renderer.destroy();
      return;
    }
    if (
      name === "/" ||
      (((key as { ctrl?: boolean; meta?: boolean }).ctrl ||
        (key as { ctrl?: boolean; meta?: boolean }).meta) &&
        (name === "k" || name === "K"))
    ) {
      this.overlay = "palette";
      this.paletteQuery = "";
      this.paletteIndex = 0;
      this.draw();
      return;
    }
    if (name === "i" || name === "space") {
      this.overlay = this.overlay === "inspect" ? "none" : "inspect";
      this.draw();
      return;
    }
    if (name === "?") {
      this.status =
        "j/k move · / palette · i inspect · s start · e enrich · f fix · r review · t test · y approve · q quit";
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
      this.selected = Math.min(this.selected + 1, Math.max(0, this.listLength() - 1));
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
    if (name === "e") {
      void this.action("enrich");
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
    if (name === "y") {
      void this.action("approve");
      return;
    }
    if (name === "m") {
      void this.action("merge");
      return;
    }
    if (name === "o") {
      const snapshot = this.rows()[this.selected];
      const url = snapshot?.evidence.pr?.url ?? snapshot?.evidence.workItem.url;
      if (url) void Bun.$`xdg-open ${url}`.nothrow();
      return;
    }
  }

  private async action(
    kind: "start" | "fix" | "review" | "test" | "enrich" | "approve" | "merge" | "diff",
  ) {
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
      if (kind === "enrich") await this.dex.enrich(id, { apply: true, yes: true });
      if (kind === "approve") await this.dex.approve(id);
      if (kind === "merge") await this.dex.merge(id, { yes: true });
      if (kind === "diff") this.overlay = "inspect";
      await this.refresh();
      this.status = `${kind} ${id} done`;
    } catch (error) {
      this.status = error instanceof Error ? error.message : String(error);
    }
    this.draw();
  }

  private paletteHits() {
    const q = this.paletteQuery.toLowerCase();
    return PALETTE.filter(
      (item) => !q || item.id.includes(q) || item.label.toLowerCase().includes(q),
    );
  }

  private async runPalette(id: string) {
    if (id === "quit") {
      this.renderer.destroy();
      return;
    }
    if (id === "sync") {
      this.status = "syncing…";
      this.draw();
      await this.refresh();
      this.status = "synced";
      this.draw();
      return;
    }
    if (
      id === "start" ||
      id === "fix" ||
      id === "review" ||
      id === "test" ||
      id === "enrich" ||
      id === "approve" ||
      id === "merge" ||
      id === "diff"
    ) {
      await this.action(id);
    }
  }

  private rows() {
    if (this.screen === "prs") return this.snapshots.filter((snapshot) => snapshot.evidence.pr);
    if (this.screen === "agents")
      return this.snapshots.filter((snapshot) => snapshot.evidence.agent);
    if (this.screen === "tests")
      return this.snapshots.filter((snapshot) => snapshot.evidence.tests.length);
    return this.snapshots;
  }

  private listLength() {
    if (this.screen === "history") return Math.min(20, this.events.length);
    return this.rows().length;
  }

  draw() {
    const attention = this.snapshots.filter((snapshot) =>
      ["FIXING", "FAILED", "BLOCKED", "HUMAN_REVIEW"].includes(snapshot.state),
    ).length;
    this.header.content = `Dex ─ ${this.projectName}                                          v${VERSION}`;
    this.nav.content = `  ${greeting()}  ${attention ? `${attention} need attention.` : "Quiet queue."}\n  ${NAV.map((item, index) => (index === this.navIndex ? `[${label(item)}]` : label(item))).join("   ")}`;

    if (this.overlay === "palette") {
      this.list.content =
        this.paletteHits()
          .map(
            (item, index) =>
              `${index === this.paletteIndex ? "▸ " : "  "}${item.id.padEnd(10)} ${item.label}`,
          )
          .join("\n") || "No matching commands.";
      this.detail.content = `Command palette\n\n> ${this.paletteQuery}\n\nEnter runs the selected command.\nEsc closes.`;
      this.footer.content = `  / ${this.paletteQuery}\n  type to filter · ↵ run · esc close`;
      return;
    }

    if (this.screen === "settings") {
      this.list.content = [
        `Theme          ${this.dex.global.appearance.theme}`,
        `Motion         ${this.dex.global.appearance.reduced_motion ? "reduced" : "full"}`,
        `Default agent  ${this.dex.global.defaults.agent}`,
        `Default runtime ${this.dex.global.defaults.runtime}`,
      ].join("\n");
      this.detail.content =
        "Settings live in the Dex config file.\nAppearance.theme: auto | dark | light | midnight | high-contrast";
      this.footer.content = `  ${this.status}\n  j/k  / palette  i inspect  m merge  y approve  q quit`;
      return;
    }

    if (this.screen === "projects") {
      const projects = this.dex.db.listProjects();
      this.list.content = projects.length
        ? projects.map((project) => `${project.name}\n    ${project.rootPath}`).join("\n")
        : "No projects yet.\nRun dex init.";
      this.detail.content = `${projects.length} registered project${projects.length === 1 ? "" : "s"}`;
      this.footer.content = `  ${this.status}\n  j/k  / palette  q quit`;
      return;
    }

    const rows = this.rows();
    if (this.screen === "history") {
      this.list.content = this.events.length
        ? this.events
            .slice(0, 20)
            .map((event, index) => {
              const time = new Date(event.timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              });
              return `${index === this.selected ? "▸ " : "  "}${time}  ${event.summary}`;
            })
            .join("\n")
        : emptyCopy("history");
      const event = this.events[this.selected];
      this.detail.content = event
        ? `${event.type}\n${event.summary}\n\n${event.taskId ?? ""}`
        : this.status;
    } else if (!rows.length) {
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
      this.detail.content = detailCopy(
        snapshot,
        this.overlay === "inspect" ? "inspect" : this.screen,
      );
    }
    this.footer.content = `  ${this.status}\n  j/k  / palette  i inspect  s start  e enrich  f fix  r review  y approve  m merge  q quit`;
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

function detailCopy(snapshot: TaskSnapshot, screen: Screen | "inspect") {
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
  const layers = snapshot.evidence.changeStack?.cohorts.flatMap((cohort) => cohort.layers) ?? [];
  if (layers.length) {
    lines.push("", "Change stack");
    for (const [index, layer] of layers.entries()) {
      lines.push(`${index + 1}. ${layer.name}`);
      for (const file of layer.files.slice(0, 4)) lines.push(`   ${file}`);
    }
  }
  if (snapshot.evidence.acceptance?.length) {
    lines.push("", "Acceptance");
    for (const check of snapshot.evidence.acceptance) {
      const mark = check.state === "pass" ? "✓" : check.state === "warn" ? "⚠" : "✗";
      lines.push(`${mark} ${check.criterion}`);
    }
  }
  if (screen === "tests" || screen === "inspect") {
    lines.push("", "Recent tests");
    for (const run of snapshot.evidence.tests.slice(0, 6)) {
      lines.push(`${run.status === "passed" ? "✓" : "✗"} ${run.name}`);
    }
  }
  return lines.join("\n");
}
