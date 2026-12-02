/**
 * Node + Next.js custom server entry — runs both the Next.js App Router frontend
 * and the streaming /api/* backend (yt-dlp, InnerTube, SSE Jam sync) in one process.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import next from "next";
import { handleRequest, logStartup } from "./handler.ts";
import { probeResolver } from "./resolver.ts";

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";
const dev = process.env.TARANG_NEXT_DEV === "1";

function toRequest(req: IncomingMessage): Request {
  const host = req.headers.host ?? `localhost:${PORT}`;
  const url = new URL(req.url ?? "/", `http://${host}`);

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (!value) continue;
    headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }

  const method = req.method ?? "GET";
  const init: RequestInit & { duplex?: "half" } = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = Readable.toWeb(req) as unknown as ReadableStream;
    init.duplex = "half";
  }
  return new Request(url, init);
}

function writeResponse(res: ServerResponse, response: Response, method: string): void {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    headers[name] = value;
  });
  res.writeHead(response.status, headers);

  if (method === "HEAD" || !response.body) {
    res.end();
    return;
  }

  const body = response.body;
  Readable.fromWeb(body as never).pipe(res);
  res.on("close", () => {
    if (!res.writableEnded) body.cancel().catch(() => {});
  });
}

function shouldHandleDirectly(urlPath: string): boolean {
  return (
    urlPath.startsWith("/api/") ||
    urlPath === "/sw.js" ||
    urlPath === "/manifest.webmanifest" ||
    urlPath === "/favicon.ico" ||
    urlPath.startsWith("/icons/") ||
    urlPath === "/launch"
  );
}

const nextApp = next({ dev, hostname: HOST, port: PORT });
const nextHandler = nextApp.getRequestHandler();

await nextApp.prepare();

const server = createServer(async (req, res) => {
  const method = req.method ?? "GET";
  const rawUrl = req.url ?? "/";
  const pathname = rawUrl.split("?")[0] || "/";

  try {
    if (shouldHandleDirectly(pathname)) {
      writeResponse(res, await handleRequest(toRequest(req)), method);
      return;
    }
    await nextHandler(req, res);
  } catch (err) {
    console.error("[node]", err);
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "INTERNAL", message: "Unexpected error." }));
  }
});

// Long tracks and yt-dlp's occasional slow first byte both outlive Node's defaults.
server.keepAliveTimeout = 255_000;
server.requestTimeout = 0;

server.listen(PORT, HOST, async () => {
  await probeResolver();
  const { resolverStatus } = await import("./resolver.ts");
  logStartup(HOST, PORT, resolverStatus());
  console.log(`Next.js mode: ${dev ? "development" : "production"}`);
});
