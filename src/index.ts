#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerTools } from "./tools.js";
import { discover } from "./wiz-client.js";

const server = new McpServer({
  name: "wiz-light",
  version: "1.0.0",
});

registerTools(server);

// Auto-discover bulbs on startup (non-blocking, best-effort)
discover().catch(() => {
  // Silent failure — user can call discover_lights manually
});

const transport = new StdioServerTransport();
await server.connect(transport);
