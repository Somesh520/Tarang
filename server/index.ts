import { handleRequest, logStartup } from "./handler.ts";
import { probeResolver, resolverStatus } from "./resolver.ts";

const PORT = Number(process.env.PORT || 8787);

const server = Bun.serve({
  port: PORT,
  idleTimeout: 255,
  fetch: handleRequest,
});

await probeResolver();
logStartup("localhost", server.port, resolverStatus());
