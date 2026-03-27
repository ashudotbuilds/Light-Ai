import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import {
  discover,
  getRegistry,
  resolveBulbTarget,
  sendCommandWithRetry,
  type BulbInfo,
} from "./wiz-client.js";
import { resolveSceneId, listScenes, SCENES } from "./scenes.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type BulbResult = { bulb: BulbInfo; success: boolean; detail: string };

async function formatResults(
  bulbs: BulbInfo[],
  action: (bulb: BulbInfo) => Promise<string>,
): Promise<{ content: [{ type: "text"; text: string }]; isError?: boolean }> {
  if (bulbs.length === 1) {
    try {
      const detail = await action(bulbs[0]);
      return { content: [{ type: "text" as const, text: detail }] };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error: ${msg}` }],
        isError: true,
      };
    }
  }

  // Multiple bulbs — run in parallel
  const settled = await Promise.allSettled(
    bulbs.map(async (bulb): Promise<BulbResult> => {
      try {
        const detail = await action(bulb);
        return { bulb, success: true, detail };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return { bulb, success: false, detail: msg };
      }
    }),
  );

  const lines: string[] = [];
  let hasError = false;

  for (const result of settled) {
    if (result.status === "fulfilled") {
      const { bulb, success, detail } = result.value;
      const icon = success ? "\u2713" : "\u2717";
      if (!success) hasError = true;
      lines.push(`${icon} ${bulb.name} (${bulb.ip}): ${detail}`);
    } else {
      hasError = true;
      lines.push(`\u2717 Unknown bulb: ${result.reason}`);
    }
  }

  return {
    content: [{ type: "text" as const, text: lines.join("\n") }],
    ...(hasError ? { isError: true } : {}),
  };
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerTools(server: McpServer): void {
  // 1. discover_lights — scan network for WiZ bulbs
  server.registerTool("discover_lights", {
    description: "Scan the local network for WiZ smart bulbs via UDP broadcast",
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    try {
      const bulbs = await discover();
      if (bulbs.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No WiZ bulbs found on the network. Make sure bulbs are powered on and connected to the same network.",
            },
          ],
        };
      }
      const list = bulbs
        .map((b) => `- ${b.name} (${b.ip}, MAC: ${b.mac})`)
        .join("\n");
      return {
        content: [
          {
            type: "text" as const,
            text: `Discovered ${bulbs.length} bulb(s):\n${list}`,
          },
        ],
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Discovery failed: ${msg}` }],
        isError: true,
      };
    }
  });

  // 2. list_lights — list previously discovered bulbs
  server.registerTool("list_lights", {
    description: "List all previously discovered WiZ bulbs (from the in-memory registry)",
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    const bulbs = getRegistry();
    if (bulbs.length === 0) {
      return {
        content: [
          {
            type: "text" as const,
            text: "No bulbs in registry. Run discover_lights first.",
          },
        ],
      };
    }
    const list = bulbs
      .map((b) => `- ${b.name} (${b.ip}, MAC: ${b.mac})`)
      .join("\n");
    return {
      content: [
        {
          type: "text" as const,
          text: `Known bulbs (${bulbs.length}):\n${list}`,
        },
      ],
    };
  });

  // 3. turn_on — turn on one or more bulbs
  server.registerTool("turn_on", {
    description: "Turn on one or more WiZ bulbs",
    inputSchema: {
      target: z
        .string()
        .describe(
          'Bulb name, IP address, or "all" to target every discovered bulb',
        ),
      brightness: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe("Brightness level 1-100 (optional)"),
    },
  }, async ({ target, brightness }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = { state: true };
        if (brightness !== undefined) params.dimming = brightness;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return brightness
          ? `Turned on at ${brightness}% brightness`
          : "Turned on";
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error: ${msg}` }],
        isError: true,
      };
    }
  });

  // 4. turn_off — turn off one or more bulbs
  server.registerTool("turn_off", {
    description: "Turn off one or more WiZ bulbs",
    inputSchema: {
      target: z
        .string()
        .describe(
          'Bulb name, IP address, or "all" to target every discovered bulb',
        ),
    },
  }, async ({ target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", {
          state: false,
        });
        if (resp.error) throw new Error(resp.error.message);
        return "Turned off";
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error: ${msg}` }],
        isError: true,
      };
    }
  });

  // 5. toggle — toggle power state (reads current state first via getPilot)
  server.registerTool("toggle", {
    description: "Toggle the power state of one or more WiZ bulbs (reads current state first)",
    inputSchema: {
      target: z
        .string()
        .describe(
          'Bulb name, IP address, or "all" to target every discovered bulb',
        ),
    },
  }, async ({ target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        // Read current state via getPilot
        const status = await sendCommandWithRetry(bulb.ip, "getPilot", {});
        const currentState = status.result?.state as boolean | undefined;
        const newState = !currentState;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", {
          state: newState,
        });
        if (resp.error) throw new Error(resp.error.message);
        return `Toggled ${newState ? "on" : "off"}`;
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error: ${msg}` }],
        isError: true,
      };
    }
  });

  // 6. set_color — set RGB color
  server.registerTool("set_color", {
    description: "Set the RGB color of one or more WiZ bulbs",
    inputSchema: {
      target: z
        .string()
        .describe(
          'Bulb name, IP address, or "all" to target every discovered bulb',
        ),
      r: z.number().min(0).max(255).describe("Red channel 0-255"),
      g: z.number().min(0).max(255).describe("Green channel 0-255"),
      b: z.number().min(0).max(255).describe("Blue channel 0-255"),
      brightness: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe("Brightness level 1-100 (optional)"),
    },
  }, async ({ target, r, g, b, brightness }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = { state: true, r, g, b };
        if (brightness !== undefined) params.dimming = brightness;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return `Color set to RGB(${r}, ${g}, ${b})${brightness ? ` at ${brightness}%` : ""}`;
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error: ${msg}` }],
        isError: true,
      };
    }
  });

  // 7. set_temperature — set color temperature
  server.registerTool("set_temperature", {
    description: "Set the color temperature of one or more WiZ bulbs (warm to cool white)",
    inputSchema: {
      target: z
        .string()
        .describe(
          'Bulb name, IP address, or "all" to target every discovered bulb',
        ),
      temp: z
        .number()
        .min(2200)
        .max(6500)
        .describe(
          "Color temperature in Kelvin (2200=warm white, 6500=cool daylight)",
        ),
      brightness: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe("Brightness level 1-100 (optional)"),
    },
  }, async ({ target, temp, brightness }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = { state: true, temp };
        if (brightness !== undefined) params.dimming = brightness;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return `Temperature set to ${temp}K${brightness ? ` at ${brightness}%` : ""}`;
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error: ${msg}` }],
        isError: true,
      };
    }
  });

  // 8. set_scene — activate a scene by name or ID
  server.registerTool("set_scene", {
    description: "Activate a WiZ scene by name or ID on one or more bulbs",
    inputSchema: {
      target: z
        .string()
        .describe(
          'Bulb name, IP address, or "all" to target every discovered bulb',
        ),
      scene: z
        .string()
        .describe(
          'Scene name (e.g. "Ocean", "Fireplace") or scene ID as string (e.g. "1")',
        ),
      speed: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe("Animation speed 1-100 (optional, for animated scenes)"),
    },
  }, async ({ target, scene, speed }) => {
    try {
      // Try parsing as number first, then as name
      const numericId = Number(scene);
      const sceneId = resolveSceneId(Number.isNaN(numericId) ? scene : numericId);
      if (sceneId === undefined) {
        const available = listScenes()
          .map((s) => `  ${s.id}: ${s.name}`)
          .join("\n");
        return {
          content: [
            {
              type: "text" as const,
              text: `Unknown scene "${scene}". Available scenes:\n${available}`,
            },
          ],
          isError: true,
        };
      }
      const sceneName = SCENES[sceneId];
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = {
          state: true,
          sceneId,
        };
        if (speed !== undefined) params.speed = speed;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return `Scene set to "${sceneName}" (ID ${sceneId})${speed ? ` at speed ${speed}` : ""}`;
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error: ${msg}` }],
        isError: true,
      };
    }
  });

  // 9. get_status — get current bulb state
  server.registerTool("get_status", {
    description: "Get the current state of a WiZ bulb (power, brightness, color, scene, etc.)",
    inputSchema: {
      target: z
        .string()
        .describe("Bulb name or IP address to query"),
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      const bulb = bulbs[0];
      const resp = await sendCommandWithRetry(bulb.ip, "getPilot", {});
      if (resp.error) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error querying ${bulb.name}: ${resp.error.message}`,
            },
          ],
          isError: true,
        };
      }

      const r = resp.result ?? {};
      const lines: string[] = [
        `Bulb: ${bulb.name} (${bulb.ip})`,
        `Power: ${r.state ? "ON" : "OFF"}`,
      ];
      if (r.dimming !== undefined) lines.push(`Brightness: ${r.dimming}%`);
      if (r.temp !== undefined) lines.push(`Temperature: ${r.temp}K`);
      if (r.r !== undefined || r.g !== undefined || r.b !== undefined) {
        lines.push(`Color: RGB(${r.r ?? 0}, ${r.g ?? 0}, ${r.b ?? 0})`);
      }
      if (r.sceneId !== undefined) {
        const sceneName = SCENES[r.sceneId as number] ?? "Unknown";
        lines.push(`Scene: ${sceneName} (ID ${r.sceneId})`);
      }
      if (r.speed !== undefined) lines.push(`Speed: ${r.speed}`);
      if (r.rssi !== undefined) lines.push(`Signal: ${r.rssi} dBm`);

      return {
        content: [{ type: "text" as const, text: lines.join("\n") }],
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error: ${msg}` }],
        isError: true,
      };
    }
  });

  // 10. list_scenes — list all 32 available scenes
  server.registerTool("list_scenes", {
    description: "List all 32 available WiZ light scenes with their IDs",
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    const scenes = listScenes();
    const list = scenes.map((s) => `${s.id}: ${s.name}`).join("\n");
    return {
      content: [
        {
          type: "text" as const,
          text: `Available scenes (${scenes.length}):\n${list}`,
        },
      ],
    };
  });
}
