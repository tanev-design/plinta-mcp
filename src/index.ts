#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createPlintaServer, parseModulesFromArgv } from "./server.js";

async function main(): Promise<void> {
  const cliModules = parseModulesFromArgv(process.argv.slice(2));
  const server = createPlintaServer({ modules: cliModules });
  const transport = new StdioServerTransport();

  const shutdown = async () => {
    try {
      await server.close();
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await server.connect(transport);
  // IMPORTANT: Never write diagnostics to stdout — stdout carries the JSON-RPC stdio stream.
  console.error("plinta-mcp ready on stdio");
}

main().catch((err) => {
  console.error("Fatal plinta-mcp error:", err);
  process.exit(1);
});
