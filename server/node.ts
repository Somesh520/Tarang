/**
 * Node + Next.js custom server entry — runs both the Next.js App Router frontend
 * and the streaming /api/* backend (yt-dlp, InnerTube, SSE Jam sync) in one process.
 */

import { readFileSync, existsSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import next from "next";
import { handleRequest, logStartup } from "./handler.ts";
import { probeResolver } from "./resolver.ts";

for (const envName of [".env.local", ".env"]) {
  const envPath = join(process.cwd(), envName);
  if (!existsSync(envPath)) continue;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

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
  const readable = Readable.fromWeb(body as never);
  readable.on("error", () => {
    if (!res.writableEnded) res.destroy();
  });
  res.on("error", () => {
    readable.destroy();
  });
  res.on("close", () => {
    if (!res.writableEnded) {
      readable.destroy();
      body.cancel().catch(() => {});
    }
  });
  readable.pipe(res);
}

function shouldHandleDirectly(urlPath: string): boolean {
  return (
    urlPath.startsWith("/api/") ||
    urlPath === "/some" ||
    urlPath === "/some/" ||
    urlPath === "/sw.js" ||
    urlPath === "/maintenance" ||
    urlPath === "/maintenance.html" ||
    urlPath === "/manifest.webmanifest" ||
    urlPath === "/favicon.ico" ||
    urlPath === "/robots.txt" ||
    urlPath === "/sitemap.xml" ||
    urlPath === "/google70c7dae4dfc8cdfc.html" ||
    urlPath.startsWith("/icons/") ||
    urlPath === "/launch"
  );
}

const MAINTENANCE_FILE = join(process.cwd(), "public", "maintenance.html");

function sendMaintenancePage(res: ServerResponse): void {
  if (res.headersSent) return;
  try {
    const html = existsSync(MAINTENANCE_FILE)
      ? readFileSync(MAINTENANCE_FILE)
      : Buffer.from(
          "<!doctype html><html><body style='background:#08090a;color:#f4f5f2;font-family:sans-serif;display:grid;place-items:center;min-height:100vh'><h1>Tarang is under maintenance</h1></body></html>",
        );
    res.writeHead(503, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "10",
    });
    res.end(html);
  } catch {
    res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Tarang is under maintenance.");
  }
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
    if (!res.headersSent && !pathname.startsWith("/api/") && (req.headers.accept || "").includes("text/html")) {
      sendMaintenancePage(res);
      return;
    }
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
