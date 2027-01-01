import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import {
  discover,
  getRegistry,
  resolveBulbTarget,
  sendCommandWithRetry,
  startAudioSyncProcess,
  stopAudioSyncProcess,
  getAudioSyncProcessStatus,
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
        .optional()
        .describe(
          'Bulb name, IP address, MAC, or "all" to target every discovered bulb (defaults to all)',
        ),
      brightness: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe("Brightness level 1-100 (optional)"),
      dimming: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe("Dimming level 1-100 (alias for brightness)"),
    },
  }, async ({ target, brightness, dimming }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      const level = brightness ?? dimming;
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = { state: true };
        if (level !== undefined) params.dimming = level;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return level
          ? `Turned on at ${level}% brightness`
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
        .optional()
        .describe(
          'Bulb name, IP address, MAC, or "all" to target every discovered bulb (defaults to all)',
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
        .optional()
        .describe(
          'Bulb name, IP address, MAC, or "all" to target every discovered bulb (defaults to all)',
        ),
    },
  }, async ({ target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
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
        .optional()
        .describe(
          'Bulb name, IP address, MAC, or "all" to target every discovered bulb (defaults to all)',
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
      dimming: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe("Dimming level 1-100 (alias for brightness)"),
    },
  }, async ({ target, r, g, b, brightness, dimming }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      const level = brightness ?? dimming;
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = { state: true, r, g, b };
        if (level !== undefined) params.dimming = level;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return `Color set to RGB(${r}, ${g}, ${b})${level ? ` at ${level}%` : ""}`;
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
        .optional()
        .describe(
          'Bulb name, IP address, MAC, or "all" to target every discovered bulb (defaults to all)',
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
      dimming: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe("Dimming level 1-100 (alias for brightness)"),
    },
  }, async ({ target, temp, brightness, dimming }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      const level = brightness ?? dimming;
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = { state: true, temp };
        if (level !== undefined) params.dimming = level;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return `Temperature set to ${temp}K${level ? ` at ${level}%` : ""}`;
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
        .optional()
        .describe(
          'Bulb name, IP address, MAC, or "all" to target every discovered bulb (defaults to all)',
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
        .optional()
        .describe("Bulb name, IP address, MAC, or omit to query the primary bulb"),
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

  // -------------------------------------------------------------------------
  // Legacy aliases (backward compatibility with earlier ailight tool definitions)
  // -------------------------------------------------------------------------

  server.registerTool("turn-on-bulb", {
    description: "Turn The Bulb On",
    inputSchema: {
      dimming: z.number().min(1).max(100).optional().describe("Dimming Value (0-100)"),
      target: z.string().optional().describe("Bulb target"),
    },
  }, async ({ dimming, target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = { state: true };
        if (dimming !== undefined) params.dimming = dimming;
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return "Bulb Has Been Turned On";
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text" as const, text: `Error: ${msg}` }], isError: true };
    }
  });

  server.registerTool("turn-off-bulb", {
    description: "Turn The Bulb Off",
    inputSchema: {
      target: z.string().optional().describe("Bulb target"),
    },
  }, async ({ target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", { state: false });
        if (resp.error) throw new Error(resp.error.message);
        return "Bulb Has Been Turned Off";
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text" as const, text: `Error: ${msg}` }], isError: true };
    }
  });

  server.registerTool("change-bulb-color", {
    description: "Change The Bulb Color",
    inputSchema: {
      r: z.number().describe("Red Color Value (0-255)"),
      g: z.number().describe("Green Color Value (0-255)"),
      b: z.number().describe("Blue Color Value (0-255)"),
      dimming: z.number().describe("Dimming Value (0-100)"),
      target: z.string().optional().describe("Bulb target"),
    },
  }, async ({ r, g, b, dimming, target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      return await formatResults(bulbs, async (bulb) => {
        const params: Record<string, unknown> = { state: true, r, g, b, dimming };
        const resp = await sendCommandWithRetry(bulb.ip, "setPilot", params);
        if (resp.error) throw new Error(resp.error.message);
        return `Bulb color changed to RGB(${r}, ${g}, ${b}) at ${dimming}%`;
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text" as const, text: `Error: ${msg}` }], isError: true };
    }
  });

  // -------------------------------------------------------------------------
  // Audio / Music Sync Tools
  // -------------------------------------------------------------------------

  server.registerTool("start_audio_sync", {
    description: "Listen to the audio/song playing on laptop and dynamically synchronize the WiZ smart light to the beat, spectrum, and energy in real time with high dynamic intensity",
    inputSchema: {
      mode: z
        .enum(["hyper_beat", "beat_sync", "color_pulse", "spectrum", "chill", "rave", "disco"])
        .optional()
        .describe(
          "Sync mode: 'hyper_beat' (high dynamic contrast bass punch, default), 'beat_sync' (pulses on beat hits), 'color_pulse' (single color pulse), 'spectrum' (frequency to RGB), 'chill' (ambient breathing), or 'rave' / 'disco' (ultra-fast strobe & bursts)"
        ),
      color: z
        .string()
        .optional()
        .describe("Optional specific color name (e.g. blue, red, cyan, purple, gold, 4000k) or hex code (#00ffcc) to lock the light to"),
      sensitivity: z
        .number()
        .min(1)
        .max(10)
        .optional()
        .describe("Audio volume sensitivity multiplier from 1 to 10 (default: 7.5)"),
      intensity: z
        .number()
        .min(1)
        .max(10)
        .optional()
        .describe("Dynamic punch and contrast intensity from 1 to 10 (default: 9.0)"),
      duration_seconds: z
        .number()
        .min(1)
        .optional()
        .describe("Optional duration in seconds (omit to run continuously until stopped)"),
      target: z
        .string()
        .optional()
        .describe("Bulb name, IP address, MAC, or 'all' (defaults to all discovered bulbs)"),
    },
  }, async ({ mode, color, sensitivity, intensity, duration_seconds, target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      const ips = bulbs.map((b) => b.ip);
      const res = startAudioSyncProcess({
        ips,
        mode: color ? "color_pulse" : (mode || "hyper_beat"),
        color,
        sensitivity: sensitivity ?? 7.5,
        intensity: intensity ?? 9.0,
        durationSeconds: duration_seconds ?? 0,
      });
      const names = bulbs.map((b) => `${b.name} (${b.ip})`).join(", ");
      return {
        content: [
          {
            type: "text" as const,
            text: `🎵 Audio Sync Started!\n- Mode: ${color ? `color_pulse (${color})` : (mode || "hyper_beat")}\n- Sensitivity: ${sensitivity ?? 7.5}/10\n- Intensity: ${intensity ?? 9.0}/10\n- Target(s): ${names}\n- Duration: ${duration_seconds ? `${duration_seconds}s` : "Continuous (until stopped)"}\n- PID: ${res.pid}\n\nPlaying audio on your laptop will now dynamically pulse your light!`,
          },
        ],
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Failed to start audio sync: ${msg}` }],
        isError: true,
      };
    }
  });

  server.registerTool("start_color_audio_sync", {
    description: "Synchronize laptop audio strictly on a SINGLE specific color or color temperature (e.g. Red, Blue, Cyan, Warm White, 4000K), pulsing brightness to the beat without changing colors",
    inputSchema: {
      color: z
        .string()
        .optional()
        .describe("Color name ('blue', 'red', 'cyan', 'purple', 'green', 'gold', 'warm_white', '4000k') or hex ('#00ffcc')"),
      r: z.number().min(0).max(255).optional().describe("Red channel (0-255)"),
      g: z.number().min(0).max(255).optional().describe("Green channel (0-255)"),
      b: z.number().min(0).max(255).optional().describe("Blue channel (0-255)"),
      temp: z.number().min(2200).max(6500).optional().describe("White color temperature (2200-6500K, e.g. 3500, 4000)"),
      sensitivity: z.number().min(1).max(10).optional().describe("Sensitivity from 1 to 10 (default: 8.0)"),
      intensity: z.number().min(1).max(10).optional().describe("Dynamic punch intensity from 1 to 10 (default: 9.5)"),
      duration_seconds: z.number().min(1).optional().describe("Duration in seconds (omit to run indefinitely)"),
      target: z.string().optional().describe("Bulb target name or IP"),
    },
  }, async ({ color, r, g, b, temp, sensitivity, intensity, duration_seconds, target }) => {
    try {
      const bulbs = resolveBulbTarget(target);
      const ips = bulbs.map((b) => b.ip);
      const colorDesc = color || (temp ? `${temp}K` : (r !== undefined ? `RGB(${r},${g},${b})` : "Electric Blue"));
      const res = startAudioSyncProcess({
        ips,
        mode: "color_pulse",
        color: color || (r === undefined && temp === undefined ? "blue" : undefined),
        r,
        g,
        b,
        temp,
        sensitivity: sensitivity ?? 8.0,
        intensity: intensity ?? 9.5,
        durationSeconds: duration_seconds ?? 0,
      });
      const names = bulbs.map((b) => `${b.name} (${b.ip})`).join(", ");
      return {
        content: [
          {
            type: "text" as const,
            text: `🎨 Single-Color Audio Sync Started!\n- Locked Color: ${colorDesc}\n- Sensitivity: ${sensitivity ?? 8.0}/10\n- Intensity: ${intensity ?? 9.5}/10\n- Target(s): ${names}\n- Duration: ${duration_seconds ? `${duration_seconds}s` : "Continuous"}\n- PID: ${res.pid}\n\nYour light is now pulsing to the music beat locked on ${colorDesc}!`,
          },
        ],
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Failed to start single-color audio sync: ${msg}` }],
        isError: true,
      };
    }
  });

  server.registerTool("stop_audio_sync", {
    description: "Stop active audio/music synchronization and restore the light to a pleasant static state",
    inputSchema: {
      target: z.string().optional().describe("Bulb target name or IP to restore"),
    },
  }, async ({ target }) => {
    try {
      const stopped = stopAudioSyncProcess();
      let restoreMsg = "";
      try {
        const bulbs = resolveBulbTarget(target);
        for (const bulb of bulbs) {
          await sendCommandWithRetry(bulb.ip, "setPilot", { state: true, temp: 2700, dimming: 80 });
        }
        restoreMsg = " (Restored bulb to Warm White at 80%)";
      } catch {
        // Ignored
      }
      return {
        content: [
          {
            type: "text" as const,
            text: stopped
              ? `🎵 Audio Sync Stopped.${restoreMsg}`
              : `No active audio sync process was running.${restoreMsg}`,
          },
        ],
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error stopping audio sync: ${msg}` }],
        isError: true,
      };
    }
  });

  server.registerTool("get_audio_sync_status", {
    description: "Get current status of real-time audio/music synchronization",
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    const status = getAudioSyncProcessStatus();
    if (!status.running) {
      return {
        content: [
          {
            type: "text" as const,
            text: "Audio Sync is currently INACTIVE. Call start_audio_sync to begin listening to audio.",
          },
        ],
      };
    }
    return {
      content: [
        {
          type: "text" as const,
          text: `Audio Sync is ACTIVE:\n- Mode: ${status.mode}\n- Sensitivity: ${status.sensitivity}/10\n- Targets: ${status.targets?.join(", ")}\n- Started At: ${status.startedAt}\n- PID: ${status.pid}`,
        },
      ],
    };
  });
}


