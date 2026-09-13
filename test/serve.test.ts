import { request } from "node:http";
import { expect, test } from "vitest";
import { renderBoard, safeHref, serveBoard } from "../src/serve.ts";
import { demoProject } from "./helpers.ts";

/** fetch() refuses to override Host, so use the raw client to spoof it. */
function statusWithHost(url: string, host: string) {
  return new Promise<number>((resolve, reject) => {
    request(url, { headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    })
      .on("error", reject)
      .end();
  });
}

test("safeHref only allows http(s)", () => {
  expect(safeHref("https://example.com/x?y=1")).toBe("https://example.com/x?y=1");
  expect(safeHref("http://example.com")).toBe("http://example.com/");
  expect(safeHref("javascript:alert(1)")).toBeUndefined();
  expect(safeHref("data:text/html,hi")).toBeUndefined();
  expect(safeHref("not a url")).toBeUndefined();
  expect(safeHref(undefined)).toBeUndefined();
});

test("renderBoard escapes content and drops unsafe spec links", async () => {
  const { dex } = await demoProject();
  await dex.recordIdea({
    key: "PD-77",
    title: "<script>alert(1)</script>",
    status: "x",
    maturity: "Now",
    rank: 5,
  });
  await dex.recordSpec({ ideaKey: "PD-77", kind: "trd", title: "T", url: "javascript:alert(1)" });
  const html = renderBoard(await dex.board());
  expect(html).toContain("PD-12");
  expect(html).toContain("claude on MCP-101");
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toContain("<script>alert");
  expect(html).not.toContain("javascript:");
  expect(html).toContain('href="https://example.atlassian.net/wiki/spaces/PROD/pages/1001"');
  dex.close();
});

test("serve answers /, /api/board with an etag, 404s, and rejects foreign Host headers", async () => {
  const { dex } = await demoProject();
  const server = await serveBoard(dex, 0);
  try {
    const home = await fetch(server.url);
    expect(home.status).toBe(200);
    expect(home.headers.get("content-type")).toContain("text/html");
    expect(await home.text()).toContain("PD-12");

    const api = await fetch(`${server.url}/api/board`);
    expect(api.status).toBe(200);
    const etag = api.headers.get("etag");
    expect(etag).toMatch(/^"[a-f0-9]{40}"$/);
    const body = (await api.json()) as { projectId: string };
    expect(body.projectId).toBe("mcp-profile-hub");

    // Same content, same etag; a write changes it.
    expect((await fetch(`${server.url}/api/board`)).headers.get("etag")).toBe(etag);
    await dex.recordClaim("MCP-102", "codex");
    expect((await fetch(`${server.url}/api/board`)).headers.get("etag")).not.toBe(etag);

    expect((await fetch(`${server.url}/nope`)).status).toBe(404);
    expect(await statusWithHost(`${server.url}/api/board`, "evil.example")).toBe(403);
    expect(await statusWithHost(`${server.url}/api/board`, `localhost:${server.port}`)).toBe(200);
  } finally {
    await server.stop();
    dex.close();
  }
});

test("serve reports a busy port as a DexError", async () => {
  const { dex } = await demoProject();
  const first = await serveBoard(dex, 0);
  try {
    await expect(serveBoard(dex, first.port)).rejects.toMatchObject({ code: "PORT_IN_USE" });
  } finally {
    await first.stop();
    dex.close();
  }
});
