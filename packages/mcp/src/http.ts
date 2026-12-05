import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { answer, type ServerInfo } from "./protocol";

/* The same tools server.ts speaks over stdin and stdout, for a script that would rather open a
 * socket: a local REST API, meant for one machine talking to itself. Nothing here changes what a
 * tool does; this only gives it a second door. `npx -y m3e-canvas --http` opens it instead of
 * reading stdin, on 127.0.0.1 alone, since a tool is free to write a file on this computer and a
 * port other computers can reach would hand that out to anyone on the network. */

const MAX_BODY_BYTES = 10_000_000;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text) });
  res.end(text);
}

/** `a === b`, taking the same time whether they match early or not: a bearer token is compared
 *  this way so a wrong guess cannot be narrowed down from how quickly the server answers it. */
function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  /* a length mismatch is itself a quick, safe no: nothing about the token leaks from timing it */
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Starts the REST API and returns it, listening once `listening` resolves. `token`, when set,
 *  is required of every request as `Authorization: Bearer <token>`; left unset, anything that
 *  can reach the port may call it, which is why the port is 127.0.0.1-only regardless. */
export function startHttp(server: ServerInfo, opts: { port: number; token?: string; say: (line: string) => void }) {
  const names = new Set(server.tools.filter((t) => !t.retired).map((t) => t.name));
  const http = createServer(async (req, res) => {
    try {
      if (opts.token) {
        const given = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
        if (!given || !sameToken(given, opts.token)) return send(res, 401, { error: "missing or wrong bearer token" });
      }
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/tools") {
        return send(res, 200, { tools: server.tools.filter((t) => !t.retired).map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, readOnly: t.readOnly })) });
      }
      if (req.method === "POST" && url.pathname === "/rpc") {
        const body = await readBody(req);
        let message: unknown;
        try {
          message = JSON.parse(body);
        } catch {
          return send(res, 400, { error: "the body is not JSON" });
        }
        const reply = await answer(server, message);
        return send(res, 200, reply ?? { jsonrpc: "2.0", id: null, result: null });
      }
      const m = /^\/tools\/([^/]+)$/.exec(url.pathname);
      if (req.method === "POST" && m) {
        const name = decodeURIComponent(m[1]);
        if (!names.has(name)) return send(res, 404, { error: `unknown tool: ${name}` });
        const tool = server.tools.find((t) => t.name === name)!;
        const body = await readBody(req);
        let args: unknown = {};
        if (body.trim()) {
          try {
            args = JSON.parse(body);
          } catch {
            return send(res, 400, { error: "the body is not JSON" });
          }
        }
        if (typeof args !== "object" || args === null || Array.isArray(args)) return send(res, 400, { error: "the body must be a JSON object of arguments" });
        const result = await tool.run(args as Record<string, unknown>);
        return send(res, result.isError ? 400 : 200, result);
      }
      send(res, 404, { error: "no such route", routes: ["GET /tools", "POST /tools/:name", "POST /rpc"] });
    } catch (error) {
      send(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  http.on("error", (error) => {
    opts.say(`m3e-canvas: ${(error as NodeJS.ErrnoException).code === "EADDRINUSE" ? `port ${opts.port} is already in use` : error.message}`);
    process.exitCode = 1;
  });
  http.listen(opts.port, "127.0.0.1", () => {
    opts.say(`m3e-canvas: listening on http://127.0.0.1:${opts.port} (GET /tools, POST /tools/:name, POST /rpc)${opts.token ? "" : " — no token set: anything on this computer can call it"}`);
  });
  return http;
}
