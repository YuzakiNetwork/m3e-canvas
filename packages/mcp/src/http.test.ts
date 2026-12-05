import { afterEach, describe, expect, it } from "vitest";
import type { ServerInfo } from "./protocol";
import { startHttp } from "./http";

/* A server with one real tool and one that always fails, enough to exercise every route without
 * pulling in the whole design format. */
const server: ServerInfo = {
  name: "test",
  version: "0.0.0",
  instructions: "",
  tools: [
    { name: "echo", title: "Echo", description: "repeats what it is given", inputSchema: { type: "object" }, readOnly: true, run: (args) => ({ text: JSON.stringify(args) }) },
    { name: "fails", title: "Fails", description: "always errors", inputSchema: { type: "object" }, readOnly: true, run: () => ({ text: "nope", isError: true }) },
    { name: "old", title: "Old", description: "retired", inputSchema: { type: "object" }, readOnly: true, retired: true, run: () => ({ text: "still answers if called by name" }) },
  ],
};

let base = "";
let close: () => void = () => {};
function up(token?: string) {
  return new Promise<void>((resolve) => {
    const http = startHttp(server, { port: 0, token, say: () => {} });
    http.on("listening", () => {
      const address = http.address();
      base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
      close = () => http.close();
      resolve();
    });
  });
}
afterEach(() => close());

describe("GET /tools", () => {
  it("lists the tools that are not retired", async () => {
    await up();
    const res = await fetch(`${base}/tools`);
    const body = (await res.json()) as { tools: { name: string }[] };
    expect(res.status).toBe(200);
    expect(body.tools.map((t) => t.name)).toEqual(["echo", "fails"]);
  });
});

describe("POST /tools/:name", () => {
  it("calls the named tool with the body as its arguments", async () => {
    await up();
    const res = await fetch(`${base}/tools/echo`, { method: "POST", body: JSON.stringify({ a: 1 }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: '{"a":1}' });
  });

  it("answers 400, not 200, when the tool itself reports an error", async () => {
    await up();
    const res = await fetch(`${base}/tools/fails`, { method: "POST", body: "{}" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ text: "nope", isError: true });
  });

  it("404s an unknown tool, and a retired one by name", async () => {
    await up();
    expect((await fetch(`${base}/tools/nope`, { method: "POST", body: "{}" })).status).toBe(404);
    expect((await fetch(`${base}/tools/old`, { method: "POST", body: "{}" })).status).toBe(404);
  });

  it("400s a body that is not a JSON object", async () => {
    await up();
    expect((await fetch(`${base}/tools/echo`, { method: "POST", body: "not json" })).status).toBe(400);
    expect((await fetch(`${base}/tools/echo`, { method: "POST", body: "[1,2]" })).status).toBe(400);
  });
});

describe("POST /rpc", () => {
  it("speaks the same JSON-RPC the stdio server does", async () => {
    await up();
    const res = await fetch(`${base}/rpc`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    const body = (await res.json()) as { result: { tools: { name: string }[] } };
    expect(body.result.tools.map((t) => t.name)).toEqual(["echo", "fails"]);
  });
});

describe("a bearer token", () => {
  it("is required, and checked, once one is set", async () => {
    await up("secret");
    expect((await fetch(`${base}/tools`)).status).toBe(401);
    expect((await fetch(`${base}/tools`, { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
    expect((await fetch(`${base}/tools`, { headers: { authorization: "Bearer secret" } })).status).toBe(200);
  });
});
