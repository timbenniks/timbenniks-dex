import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Dex } from "./dex.ts";
import { DexError } from "./errors.ts";
import type { Board, IdeaView } from "./types.ts";

const HOSTNAME = "127.0.0.1";

export async function serveBoard(dex: Dex, port = 8787) {
  const server = createServer((request, response) => {
    handle(dex, request, response).catch((error) => {
      response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end(error instanceof Error ? error.message : String(error));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      reject(
        error.code === "EADDRINUSE"
          ? new DexError(`Port ${port} is already in use.`, {
              code: "PORT_IN_USE",
              hint: "Pass --port with a free port.",
            })
          : error,
      );
    });
    server.listen(port, HOSTNAME, () => resolve());
  });
  const address = server.address();
  const boundPort = typeof address === "object" && address ? address.port : port;
  return {
    url: `http://${HOSTNAME}:${boundPort}`,
    port: boundPort,
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

async function handle(dex: Dex, request: IncomingMessage, response: ServerResponse) {
  // Only answer requests addressed to loopback. Blocks DNS-rebinding from a hostile page.
  const host = request.headers.host?.replace(/:\d+$/, "");
  if (host !== HOSTNAME && host !== "localhost") {
    response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    response.end("Forbidden");
    return;
  }
  const url = new URL(request.url ?? "/", `http://${HOSTNAME}`);
  if (url.pathname === "/api/board") {
    const body = JSON.stringify(await dex.board());
    response.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      etag: etag(body),
      "cache-control": "no-store",
    });
    response.end(body);
    return;
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const board = await dex.board();
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(renderBoard(board));
    return;
  }
  response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  response.end("Not found");
}

function etag(body: string) {
  return `"${createHash("sha1").update(body).digest("hex")}"`;
}

export function renderBoard(board: Board) {
  const columns = board.columns
    .map(
      (column) => `
      <section class="column">
        <h2>${esc(column.maturity)}</h2>
        ${
          column.ideas.length
            ? column.ideas.map(card).join("")
            : `<p class="empty">No ideas recorded in this column.</p>`
        }
      </section>`,
    )
    .join("");
  const initialEtag = etag(JSON.stringify(board));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Dex · ${esc(board.projectName)}</title>
  <style>
    :root { color-scheme: dark; --bg:#10141a; --panel:#161c24; --fg:#e7ecf3; --muted:#8b98a5; --accent:#7aa2f7; --ok:#9ece6a; --warn:#e0af68; }
    body { margin:0; font:14px/1.45 ui-sans-serif, system-ui, sans-serif; background:var(--bg); color:var(--fg); }
    header { display:flex; justify-content:space-between; gap:16px; padding:16px 20px; border-bottom:1px solid #2a3340; }
    header strong { color:var(--accent); }
    .banner { background:#3b2a12; color:var(--warn); padding:8px 20px; }
    main { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:16px; padding:20px; align-items:start; }
    .column { background:var(--panel); border-radius:10px; padding:12px; min-height:120px; }
    .column h2 { margin:0 0 12px; font-size:13px; color:var(--muted); text-transform:uppercase; letter-spacing:.04em; }
    article { background:#11171f; border:1px solid #2a3340; border-radius:8px; padding:10px 12px; margin-bottom:10px; }
    article h3 { margin:0 0 6px; font-size:14px; }
    .key { color:var(--accent); font-family:ui-monospace, monospace; }
    .bar { height:6px; background:#2a3340; border-radius:99px; overflow:hidden; margin:8px 0; }
    .bar span { display:block; height:100%; background:var(--ok); }
    .chips { display:flex; flex-wrap:wrap; gap:6px; margin:8px 0; }
    .chip { font-size:11px; padding:2px 6px; border-radius:999px; background:#223; color:var(--muted); }
    .chip a { color:var(--accent); text-decoration:none; }
    .claim { color:var(--warn); }
    details { margin-top:8px; color:var(--muted); }
    .empty { color:var(--muted); }
    .sub { margin:4px 0 0 8px; font-size:12px; }
  </style>
</head>
<body>
  <header>
    <div><strong>Dex</strong> · ${esc(board.projectName)}${board.codebaseId ? ` · ${esc(board.codebaseId)}` : ""}</div>
    <div>${esc(board.lastIngestAt ?? "no ingest")} · ${board.openClaims} open claim${board.openClaims === 1 ? "" : "s"}</div>
  </header>
  ${
    board.ingestStale
      ? `<div class="banner">Local tree is stale. Ask an agent to look and record.</div>`
      : ""
  }
  <main>${columns}</main>
  <script>
    // Reload only when the board actually changed.
    let seen = ${JSON.stringify(initialEtag)};
    setInterval(async () => {
      try {
        const response = await fetch("/api/board", { cache: "no-store" });
        const next = response.headers.get("etag");
        if (next && next !== seen) { seen = next; location.reload(); }
      } catch {}
    }, 10000);
  </script>
</body>
</html>`;
}

function card(view: IdeaView) {
  const pct = Math.round(view.completeness.overall * 100);
  const specs = view.specs
    .map((spec) => {
      const label = esc(spec.kind.toUpperCase());
      const href = safeHref(spec.url);
      return href
        ? `<span class="chip"><a href="${esc(href)}" rel="noopener">${label}</a></span>`
        : `<span class="chip">${label}</span>`;
    })
    .join("");
  const epics = view.epics.map((epic) => `<span class="chip">${esc(epic.key)}</span>`).join("");
  const claim = view.claims[0]
    ? `<div class="claim">${esc(view.claims[0].agent)} on ${esc(view.claims[0].subtaskKey)}</div>`
    : "";
  const children = view.epics
    .map((epic) => {
      const rows = epic.subtasks
        .map((subtask) => {
          const dod = `${subtask.dod.filter((item) => item.done).length}/${subtask.dod.length}`;
          const who = subtask.claim
            ? ` · ${esc(subtask.claim.agent)}${subtask.claimStale ? " stale" : ""}`
            : "";
          const repos = subtask.codebases?.length ? ` · ${esc(subtask.codebases.join(","))}` : "";
          return `<div class="sub">${esc(subtask.key)} ${esc(subtask.status)} DoD ${dod} <code>${esc(subtask.branch)}</code>${repos}${who}</div>`;
        })
        .join("");
      return `<div><strong>${esc(epic.key)}</strong> ${esc(epic.title)}${rows}</div>`;
    })
    .join("");
  return `<article>
    <h3><span class="key">${esc(view.idea.key)}</span> ${esc(view.idea.title)}</h3>
    <div class="bar"><span style="width:${pct}%"></span></div>
    <div>${pct}% · Jira ${esc(view.idea.status)}</div>
    <div class="chips">${specs}${epics}</div>
    ${claim}
    <details><summary>Epics and subtasks</summary>${children || "<p class='empty'>None recorded.</p>"}</details>
  </article>`;
}

/** Only link to http(s). Recorded URLs come from agents and are not trusted. */
export function safeHref(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function esc(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
