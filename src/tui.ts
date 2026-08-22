import {
  BoxRenderable,
  type CliRenderer,
  createCliRenderer,
  DiffRenderable,
  type KeyEvent,
  ScrollBoxRenderable,
  type SyntaxStyle,
  TextRenderable,
} from "@opentui/core";
import { asAcpPermission } from "./acp";
import type { Dex } from "./dex";
import { type DiffFile, splitDiffFiles } from "./diff";
import { greeting } from "./personality";
import {
  agentDetail,
  compactDetail,
  externalOpenTarget,
  homeCopy,
  permissionPrompt,
  prDetail,
  reviewTargets,
  workDetail,
} from "./screens";
import { stateLabel } from "./state";
import { createDiffSyntaxStyle, filetypeFromPath } from "./syntax";
import type { AgentSession, DexEvent, TaskSnapshot } from "./types";
import { VERSION } from "./version";

type Screen = "home" | "work" | "prs" | "agents" | "tests" | "history" | "projects" | "settings";
type Overlay = "none" | "palette" | "inspect" | "diff" | "permission" | "send";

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
  { id: "attach", label: "Attach to the running agent" },
  { id: "send", label: "Send a follow-up to the ACP session" },
  { id: "stop", label: "Stop the running agent" },
  { id: "open", label: "Open PR, ticket, or worktree" },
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
      app.dispose();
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
  private overlay: Overlay = "none";
  private paletteQuery = "";
  private paletteIndex = 0;
  private projectName = "Dex";
  private status = "loading";
  private root: BoxRenderable;
  private topBar: TextRenderable;
  private listBox: BoxRenderable;
  private detailBox: BoxRenderable;
  private list: TextRenderable;
  private detail: TextRenderable;
  private footer: TextRenderable;
  private diffScroll?: ScrollBoxRenderable;
  private diffView?: DiffRenderable;
  private diffFiles: DiffFile[] = [];
  private diffFileIndex = 0;
  private findingIndex = 0;
  private theme: typeof THEME;
  private syntaxStyle?: SyntaxStyle;
  private permission?: {
    taskId: string;
    agent?: string;
    title: string;
    tool?: string;
    options: Array<{ optionId: string; name: string; kind?: string }>;
  };
  private permissionIndex = 0;
  private pollTimer?: ReturnType<typeof setInterval>;
  private sendQuery = "";

  constructor(
    private readonly dex: Dex,
    private readonly renderer: CliRenderer,
    theme = THEME,
  ) {
    this.theme = theme;
    try {
      this.syntaxStyle = createDiffSyntaxStyle(theme);
    } catch {
      this.syntaxStyle = undefined;
    }
    this.root = new BoxRenderable(renderer, {
      id: "root",
      width: "100%",
      height: "100%",
      flexDirection: "column",
      backgroundColor: theme.bg,
      padding: 1,
    });
    this.topBar = new TextRenderable(renderer, {
      id: "top-bar",
      fg: theme.fg,
      flexShrink: 0,
    });
    const body = new BoxRenderable(renderer, {
      id: "body",
      flexGrow: 1,
      flexShrink: 1,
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
    this.listBox = listBox;
    this.detailBox = detailBox;
    this.list = new TextRenderable(renderer, { id: "list", fg: theme.fg, flexShrink: 0 });
    this.detail = new TextRenderable(renderer, { id: "detail", fg: theme.fg, flexGrow: 1 });
    listBox.add(this.list);
    detailBox.add(this.detail);
    body.add(listBox);
    body.add(detailBox);
    this.footer = new TextRenderable(renderer, { id: "footer", fg: theme.muted, flexShrink: 0 });
    this.root.add(this.topBar);
    this.root.add(body);
    this.root.add(this.footer);
    renderer.root.add(this.root);
    if ("setTerminalTitle" in renderer && typeof renderer.setTerminalTitle === "function") {
      renderer.setTerminalTitle(`Dex · v${VERSION}`);
    }
    this.pollTimer = setInterval(() => void this.pollPermissions(), 400);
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

    if (this.overlay === "permission") {
      this.handlePermission(name);
      return;
    }

    if (this.overlay === "send") {
      this.handleSend(name, raw);
      return;
    }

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

    if (this.overlay === "diff") {
      if (name === "escape" || name === "d") {
        this.unmountDiff();
        this.overlay = "inspect";
        this.draw();
        return;
      }
      if (name === "n") {
        this.cycleFinding(1);
        return;
      }
      if (name === "p") {
        this.cycleFinding(-1);
        return;
      }
      if ((name === "j" || name === "down") && this.diffFiles.length > 1) {
        this.diffFileIndex = Math.min(
          this.diffFileIndex + 1,
          Math.max(0, this.diffFiles.length - 1),
        );
        this.remountDiff();
        this.draw();
        return;
      }
      if ((name === "k" || name === "up") && this.diffFiles.length > 1) {
        this.diffFileIndex = Math.max(0, this.diffFileIndex - 1);
        this.remountDiff();
        this.draw();
        return;
      }
      if (name === "j" || name === "down") {
        this.diffScroll?.scrollBy(1);
        return;
      }
      if (name === "k" || name === "up") {
        this.diffScroll?.scrollBy(-1);
        return;
      }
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
    if (name === "i" || name === "space" || name === "return" || name === "enter") {
      this.overlay = this.overlay === "inspect" ? "none" : "inspect";
      this.draw();
      return;
    }
    if (name === "d") {
      void this.action("diff");
      return;
    }
    if (name === "n") {
      this.cycleFinding(1);
      return;
    }
    if (name === "p") {
      this.cycleFinding(-1);
      return;
    }
    if (name === "a") {
      void this.action("attach");
      return;
    }
    if (name === "x") {
      void this.action("stop");
      return;
    }
    if (name === "?") {
      this.status =
        "j/k move · enter detail · d diff · a attach · x stop · / palette · s start · e enrich · f fix · r review · t test · y approve · q quit";
      this.draw();
      return;
    }
    if (name === "tab") {
      this.unmountDiff();
      this.overlay = "none";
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
      const target = externalOpenTarget(this.screen, this.rows()[this.selected]);
      if (target) {
        this.status = `open ${target.target}`;
        this.draw();
        void Bun.$`xdg-open ${target.target}`.nothrow();
      } else {
        this.status = "Nothing to open.";
        this.draw();
      }
      return;
    }
  }

  private handleSend(name: string, raw: string) {
    if (name === "escape") {
      this.overlay = "none";
      this.sendQuery = "";
      this.draw();
      return;
    }
    if (name === "backspace") {
      this.sendQuery = this.sendQuery.slice(0, -1);
      this.draw();
      return;
    }
    if (name === "return" || name === "enter") {
      const message = this.sendQuery.trim();
      this.overlay = "none";
      this.sendQuery = "";
      if (message) void this.sendFollowUp(message);
      else this.draw();
      return;
    }
    const ch = raw.length === 1 ? raw : name.length === 1 ? name : "";
    if (ch && ch !== "/") {
      this.sendQuery += ch;
      this.draw();
    }
  }

  private async sendFollowUp(message: string) {
    const snapshot = this.rows()[this.selected];
    if (!snapshot) return;
    const id = snapshot.evidence.workItem.id;
    this.status = `send ${id}…`;
    this.draw();
    try {
      await this.dex.send(id, message);
      this.status = `sent to ${id}`;
    } catch (error) {
      this.status = error instanceof Error ? error.message : String(error);
    }
    this.draw();
  }

  private handlePermission(name: string) {
    if (name === "escape" || name === "n") {
      void this.answerPermission("deny");
      return;
    }
    if (name === "y") {
      void this.answerPermission("allow");
      return;
    }
    const optionCount = this.permission?.options.length ?? 1;
    if (name === "j" || name === "down") {
      this.permissionIndex = Math.min(this.permissionIndex + 1, Math.max(0, optionCount - 1));
      this.draw();
      return;
    }
    if (name === "k" || name === "up") {
      this.permissionIndex = Math.max(0, this.permissionIndex - 1);
      this.draw();
      return;
    }
    if (name === "return" || name === "enter") {
      const option = this.permission?.options[this.permissionIndex];
      if (!option || option.kind === "reject_once" || option.kind === "reject_always") {
        void this.answerPermission("deny");
      } else {
        void this.answerPermission({ optionId: option.optionId });
      }
    }
  }

  private async answerPermission(decision: "allow" | "deny" | { optionId: string }) {
    const taskId = this.permission?.taskId;
    if (!taskId) return;
    this.status = decision === "deny" ? "denied permission" : "allowed permission";
    try {
      await this.dex.resolveAcpPermission(taskId, decision);
    } catch (error) {
      this.status = error instanceof Error ? error.message : String(error);
    }
    this.overlay = "none";
    this.permission = undefined;
    this.draw();
  }

  private async pollPermissions() {
    if (this.overlay === "palette" || this.overlay === "diff" || this.overlay === "send") return;
    try {
      const sessions = await this.dex.refreshAcpActivity();
      this.applyAcpActivity(sessions);
      const parked = sessions
        .map((session) => ({
          session,
          permission: asAcpPermission(session.metadata?.pendingPermission),
        }))
        .find((item) => item.permission);
      if (!parked?.permission) {
        if (this.overlay === "permission") {
          this.overlay = "none";
          this.permission = undefined;
          this.draw();
        } else if (sessions.length && this.screen === "agents") {
          this.draw();
        }
        return;
      }
      this.permission = {
        taskId: parked.session.workItemId,
        agent: parked.session.agent,
        title: parked.permission.title,
        tool: parked.permission.tool,
        options: parked.permission.options,
      };
      if (this.overlay !== "permission") {
        this.overlay = "permission";
        this.permissionIndex = 0;
        this.status = `permission · ${parked.session.workItemId}`;
      }
      this.draw();
    } catch {
      // host not reachable
    }
  }

  private applyAcpActivity(sessions: AgentSession[]) {
    for (const snapshot of this.snapshots) {
      const match = sessions.find(
        (session) =>
          session.workItemId === snapshot.evidence.workItem.id ||
          session.id === snapshot.evidence.agent?.id,
      );
      if (match && snapshot.evidence.agent) {
        snapshot.evidence.agent = match;
      }
    }
  }

  private async action(
    kind:
      | "start"
      | "fix"
      | "review"
      | "test"
      | "enrich"
      | "approve"
      | "merge"
      | "diff"
      | "attach"
      | "stop",
  ) {
    const snapshot = this.rows()[this.selected];
    if (!snapshot) return;
    const id = snapshot.evidence.workItem.id;
    this.status = `${kind} ${id}…`;
    this.draw();
    try {
      if (kind === "start") await this.dex.start(id, { yes: true, autoAllow: false });
      if (kind === "fix") await this.dex.fix(id, { yes: true, autoAllow: false });
      if (kind === "review") await this.dex.review(id);
      if (kind === "test") await this.dex.test(id);
      if (kind === "enrich") await this.dex.enrich(id, { apply: true, yes: true });
      if (kind === "approve") await this.dex.approve(id);
      if (kind === "merge") await this.dex.merge(id, { yes: true });
      if (kind === "attach") await this.dex.attach(id);
      if (kind === "stop") await this.dex.stop(id);
      if (kind === "diff") {
        const result = await this.dex.diff(id);
        this.diffFiles = splitDiffFiles(result.raw);
        this.diffFileIndex = 0;
        this.findingIndex = 0;
        this.overlay = "diff";
        this.remountDiff();
      } else {
        await this.refresh();
      }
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
    if (id === "open") {
      const target = externalOpenTarget(this.screen, this.rows()[this.selected]);
      if (target) {
        this.status = `open ${target.target}`;
        this.draw();
        void Bun.$`xdg-open ${target.target}`.nothrow();
      } else {
        this.status = "Nothing to open.";
        this.draw();
      }
      return;
    }
    if (id === "send") {
      this.overlay = "send";
      this.sendQuery = "";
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
      id === "diff" ||
      id === "attach" ||
      id === "stop"
    ) {
      await this.action(id);
    }
  }

  private rows() {
    if (this.screen === "home") return this.attentionRows();
    if (this.screen === "prs") return this.snapshots.filter((snapshot) => snapshot.evidence.pr);
    if (this.screen === "agents")
      return this.snapshots.filter((snapshot) => snapshot.evidence.agent);
    if (this.screen === "tests")
      return this.snapshots.filter((snapshot) => snapshot.evidence.tests.length);
    return this.snapshots;
  }

  private listLength() {
    if (this.overlay === "diff") return Math.max(1, this.diffFiles.length);
    if (this.screen === "history") return Math.min(20, this.events.length);
    if (this.screen === "home") {
      return Math.max(1, this.attentionRows().length);
    }
    return this.rows().length;
  }

  private attentionRows() {
    return this.snapshots.filter((snapshot) =>
      ["FIXING", "FAILED", "BLOCKED", "HUMAN_REVIEW"].includes(snapshot.state),
    );
  }

  private cycleFinding(delta: number) {
    const snapshot = this.rows()[this.selected];
    if (!snapshot) return;
    const targets = reviewTargets(snapshot);
    if (!targets.length) {
      this.status = "No findings to jump to.";
      this.draw();
      return;
    }
    this.findingIndex = (this.findingIndex + delta + targets.length) % targets.length;
    const target = targets[this.findingIndex]!;
    this.status = `${target.file ?? "finding"}:${target.line ?? "?"}  ${target.title}`;
    if (this.overlay === "diff" && target.file) {
      const fileIndex = this.diffFiles.findIndex(
        (file) => file.path === target.file || file.path.endsWith(target.file ?? ""),
      );
      if (fileIndex >= 0) this.diffFileIndex = fileIndex;
      this.remountDiff();
    } else if (this.overlay === "none") {
      this.overlay = "inspect";
    }
    this.draw();
  }

  private remountDiff() {
    this.unmountDiff();
    const file = this.diffFiles[this.diffFileIndex] ?? this.diffFiles[0];
    const raw = file?.raw ?? "";
    this.detail.visible = false;
    try {
      this.diffScroll = new ScrollBoxRenderable(this.renderer, {
        id: "diff-scroll",
        flexGrow: 1,
        scrollX: false,
        scrollY: true,
        stickyScroll: false,
      });
      this.diffView = new DiffRenderable(this.renderer, {
        id: "diff-view",
        diff: raw,
        showLineNumbers: true,
        view: "unified",
        filetype: filetypeFromPath(file?.path ?? ""),
        syntaxStyle: this.syntaxStyle,
        addedBg: "#1f3a2a",
        removedBg: "#3a1f28",
        flexGrow: 1,
      });
      this.diffScroll.add(this.diffView);
      this.detailBox.add(this.diffScroll);
      this.highlightCurrentFinding();
    } catch (error) {
      this.detail.visible = true;
      this.detail.content = error instanceof Error ? error.message : String(error);
    }
  }

  private highlightCurrentFinding() {
    const snapshot = this.rows()[this.selected];
    const target = snapshot ? reviewTargets(snapshot)[this.findingIndex] : undefined;
    if (!this.diffView || !target?.line) return;
    try {
      this.diffView.clearAllLineColors();
      this.diffView.highlightLines(Math.max(0, target.line - 1), target.line, this.theme.warn);
    } catch {
      // line mapping is best-effort
    }
  }

  private unmountDiff() {
    if (this.diffView) {
      try {
        this.diffScroll?.remove(this.diffView);
        this.diffView.destroyRecursively();
      } catch {
        // already torn down
      }
    }
    if (this.diffScroll) {
      try {
        this.detailBox.remove(this.diffScroll);
        this.diffScroll.destroyRecursively();
      } catch {
        // already torn down
      }
    }
    this.diffView = undefined;
    this.diffScroll = undefined;
    this.detail.visible = true;
  }

  dispose() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = undefined;
    this.unmountDiff();
    try {
      this.syntaxStyle?.destroy();
    } catch {
      // native style already gone
    }
    this.syntaxStyle = undefined;
  }

  draw() {
    const attention = this.attentionRows().length;
    this.topBar.content = formatTopBar({
      width: this.renderer.width ?? 80,
      projectName: this.projectName,
      version: VERSION,
      greeting: greeting(),
      attention,
      navIndex: this.navIndex,
    });

    if (this.overlay === "permission" && this.permission) {
      this.listBox.title = "Permission";
      this.detailBox.title = this.permission.taskId;
      this.list.content = permissionPrompt({
        ...this.permission,
        selected: this.permissionIndex,
      });
      this.detail.content = "The agent is waiting.\nAllow or deny this tool request.";
      this.footer.content = `  ${this.status}\n  y allow  n deny  j/k select  ↵ confirm`;
      return;
    }

    if (this.overlay === "send") {
      const snapshot = this.rows()[this.selected];
      const id = snapshot?.evidence.workItem.id ?? "task";
      this.listBox.title = "Send";
      this.detailBox.title = id;
      this.list.content = `Follow-up for ${id}\n\n> ${this.sendQuery}`;
      this.detail.content =
        "Type a follow-up prompt for the running ACP session.\nEnter sends. Esc cancels.";
      this.footer.content = `  ${this.status}\n  type · ↵ send · esc close`;
      return;
    }

    if (this.overlay === "palette") {
      this.listBox.title = "Palette";
      this.detailBox.title = "Command";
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

    if (this.overlay === "diff") {
      this.listBox.title = "Files";
      this.detailBox.title = this.diffFiles[this.diffFileIndex]?.path ?? "Diff";
      this.list.content = this.diffFiles.length
        ? this.diffFiles
            .map((file, index) => `${index === this.diffFileIndex ? "▸ " : "  "}${file.path}`)
            .join("\n")
        : "No diff files.";
      this.footer.content = `  ${this.status}\n  j/k files  n/p findings  d/esc back`;
      return;
    }

    if (this.screen === "settings") {
      this.listBox.title = "Settings";
      this.detailBox.title = "Appearance";
      this.list.content = [
        `Theme          ${this.dex.global.appearance.theme}`,
        `Motion         ${this.dex.global.appearance.reduced_motion ? "reduced" : "full"}`,
        `Default agent  ${this.dex.global.defaults.agent}`,
        `Default runtime ${this.dex.global.defaults.runtime}`,
      ].join("\n");
      this.detail.content =
        "Settings live in the Dex config file.\nAppearance.theme: auto | dark | light | midnight | high-contrast";
      this.footer.content = `  ${this.status}\n  j/k  / palette  q quit`;
      return;
    }

    if (this.screen === "projects") {
      this.listBox.title = "Projects";
      this.detailBox.title = "Project";
      const projects = this.dex.db.listProjects();
      this.list.content = projects.length
        ? projects.map((project) => `${project.name}\n    ${project.rootPath}`).join("\n")
        : "No projects yet.\nRun dex init.";
      this.detail.content = `${projects.length} registered project${projects.length === 1 ? "" : "s"}`;
      this.footer.content = `  ${this.status}\n  j/k  / palette  q quit`;
      return;
    }

    if (this.screen === "home") {
      this.listBox.title = "Attention";
      const home = homeCopy(this.snapshots, this.events, this.selected);
      this.list.content = home.list;
      const snapshot = home.current;
      if (this.overlay === "inspect" && snapshot) {
        this.detailBox.title = "Work detail";
        this.detail.content = workDetail(snapshot);
      } else {
        this.detailBox.title = "Home";
        this.detail.content = home.detail;
      }
      this.footer.content = `  ${this.status}\n  j/k select  ↵ detail  d diff  / palette  q quit`;
      return;
    }

    if (this.screen === "history") {
      this.listBox.title = "History";
      this.detailBox.title = "Event";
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
      this.footer.content = `  ${this.status}\n  j/k  / palette  q quit`;
      return;
    }

    const rows = this.rows();
    this.listBox.title = label(this.screen);
    if (!rows.length) {
      this.detailBox.title = "Inspector";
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
      this.detailBox.title = inspectorTitle(this.screen, this.overlay);
      this.detail.content = inspectorCopy(snapshot, this.screen, this.overlay);
    }
    this.footer.content = `  ${this.status}\n  j/k  ↵ detail  d diff  a attach  x stop  / palette  s start  f fix  q quit`;
  }
}

function inspectorTitle(screen: Screen, overlay: Overlay) {
  if (overlay === "inspect" && screen === "prs") return "PR detail";
  if (overlay === "inspect" && screen === "agents") return "Agent";
  if (overlay === "inspect") return "Work detail";
  return "Inspector";
}

function inspectorCopy(snapshot: TaskSnapshot, screen: Screen, overlay: Overlay) {
  if (overlay === "inspect" && screen === "prs") return prDetail(snapshot);
  if (overlay === "inspect" && screen === "agents") return agentDetail(snapshot);
  if (overlay === "inspect") return workDetail(snapshot);
  if (screen === "prs") return prDetail(snapshot);
  if (screen === "agents") return agentDetail(snapshot);
  return compactDetail(snapshot);
}

function label(screen: Screen) {
  if (screen === "prs") return "Pull requests";
  return screen[0]!.toUpperCase() + screen.slice(1);
}

export function formatTopBar(input: {
  width: number;
  projectName: string;
  version: string;
  greeting: string;
  attention: number;
  navIndex: number;
}) {
  const title = `Dex ─ ${input.projectName}`;
  const version = `v${input.version}`;
  const inner = Math.max(20, input.width - 2);
  const pad = Math.max(1, inner - title.length - version.length);
  const headerLine = `${title}${" ".repeat(pad)}${version}`;
  const statusLine = `  ${input.greeting}  ${input.attention ? `${input.attention} need attention.` : "Quiet queue."}`;
  const navLine = `  ${NAV.map((item, index) => (index === input.navIndex ? `[${label(item)}]` : label(item))).join("   ")}`;
  return `${headerLine}\n${statusLine}\n${navLine}`;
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
