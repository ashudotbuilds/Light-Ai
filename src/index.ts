#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import type { Request, Response } from "express";
import { registerTools } from "./tools.js";
import {
  discover,
  getRegistry,
  resolveBulbTarget,
  sendCommand,
} from "./wiz-client.js";
import { AUDIO_SYNC_HTML } from "./audio-sync-page.js";

function createServer(): McpServer {
  const server = new McpServer({
    name: "ailight",
    version: "1.0.0",
  });
  registerTools(server);
  return server;
}

// Auto-discover bulbs on startup (non-blocking, best-effort)
discover().catch(() => {
  // Silent failure — user can call discover_lights manually
});

const useHttp =
  process.argv.includes("--http") ||
  process.env.MCP_TRANSPORT?.toLowerCase() === "http";

if (useHttp) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "0.0.0.0";
  const app = createMcpExpressApp({ host });

  app.post("/mcp", async (req: Request, res: Response) => {
    const server = createServer();
    try {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("Error handling MCP request:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  const methodNotAllowed = (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed." },
      id: null,
    });
  };
  app.get("/mcp", methodNotAllowed);
  app.delete("/mcp", methodNotAllowed);

  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", mode: "stateless-http" });
  });

  app.get("/audio-sync", (_req: Request, res: Response) => {
    res.type("html").send(AUDIO_SYNC_HTML);
  });

  app.get("/audio-sync/bulbs", (_req: Request, res: Response) => {
    res.json({ bulbs: getRegistry() });
  });

  app.post("/audio-sync/frame", (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      target?: string;
      r?: number;
      g?: number;
      b?: number;
      dimming?: number;
    };

    const clamp = (v: unknown, min: number, max: number): number | undefined => {
      if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
      return Math.max(min, Math.min(max, Math.round(v)));
    };

    const r = clamp(body.r, 0, 255);
    const g = clamp(body.g, 0, 255);
    const b = clamp(body.b, 0, 255);
    const dimming = clamp(body.dimming, 10, 100) ?? 100;

    if (r === undefined || g === undefined || b === undefined) {
      res.status(400).json({ error: "r, g, and b (0-255) are required." });
      return;
    }

    try {
      const bulbs = resolveBulbTarget(body.target);
      for (const bulb of bulbs) {
        sendCommand(bulb.ip, "setPilot", {
          state: true,
          r,
          g,
          b,
          dimming,
        }).catch(() => {
          // Best-effort fire-and-forget for low latency
        });
      }
      res.json({ ok: true, count: bulbs.length });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.listen(port, host, () => {
    console.log(
      `ailight MCP server listening on http://${host}:${port}/mcp (stateless Streamable HTTP)`,
    );
  });
} else {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
