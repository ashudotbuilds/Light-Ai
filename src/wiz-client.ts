import dgram from "node:dgram";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import os from "node:os";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WIZ_PORT = 38899;
const TIMEOUT_MS = 3000;
const DISCOVERY_TIMEOUT_MS = 3000;

export interface WizResponse {
  method: string;
  env?: string;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export interface BulbInfo {
  ip: string;
  mac: string;
  name: string;
}

export interface BulbState {
  state: boolean;
  dimming?: number;
  temp?: number;
  r?: number;
  g?: number;
  b?: number;
  sceneId?: number;
  speed?: number;
  rssi?: number;
}

// In-memory registry of discovered bulbs
const bulbRegistry: Map<string, BulbInfo> = new Map();

// Load any static IPs specified in environment variables
const initialEnvIps = (process.env.WIZ_BULB_IPS || process.env.WIZ_IP || "")
  .split(/[,;\s]+/)
  .map((s) => s.trim())
  .filter((s) => /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(s));

for (const ip of initialEnvIps) {
  bulbRegistry.set(ip, { ip, mac: "unknown", name: `WiZ-${ip}` });
}

// Active Audio Sync Process state
let activeAudioProcess: ChildProcess | null = null;
let activeAudioConfig: { mode: string; sensitivity: number; targets: string[]; startedAt: string } | null = null;

export function getAudioSyncProcessStatus(): {
  running: boolean;
  mode?: string;
  sensitivity?: number;
  targets?: string[];
  startedAt?: string;
  pid?: number;
} {
  if (activeAudioProcess && !activeAudioProcess.killed) {
    return {
      running: true,
      pid: activeAudioProcess.pid,
      ...activeAudioConfig,
    };
  }
  return { running: false };
}

export function stopAudioSyncProcess(): boolean {
  if (activeAudioProcess) {
    try {
      activeAudioProcess.kill("SIGINT");
    } catch {
      // Ignored
    }
    activeAudioProcess = null;
    activeAudioConfig = null;
    return true;
  }
  return false;
}

export function startAudioSyncProcess(options: {
  ips: string[];
  mode?: string;
  color?: string;
  r?: number;
  g?: number;
  b?: number;
  temp?: number;
  sensitivity?: number;
  intensity?: number;
  durationSeconds?: number;
}): { success: boolean; pid?: number; message: string } {
  // Stop existing if any
  stopAudioSyncProcess();

  const mode = options.mode || (options.color || options.r !== undefined || options.temp !== undefined ? "color_pulse" : "hyper_beat");
  const sensitivity = options.sensitivity ?? 7.5;
  const intensity = options.intensity ?? 9.0;
  const duration = options.durationSeconds ?? 0;

  // Resolve Python script location
  let scriptPath = path.resolve(__dirname, "audio_sync.py");
  if (!fs.existsSync(scriptPath)) {
    scriptPath = path.resolve(__dirname, "../src/audio_sync.py");
  }

  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Audio sync script not found at: ${scriptPath}`);
  }

  const uniqueIps = Array.from(new Set(options.ips));
  const args = [
    "-W",
    "ignore",
    scriptPath,
    "--ips",
    ...uniqueIps,
    "--mode",
    mode,
    "--sensitivity",
    String(sensitivity),
    "--intensity",
    String(intensity),
    "--duration",
    String(duration),
  ];

  if (options.color) {
    args.push("--color", options.color);
  }
  if (options.r !== undefined && options.g !== undefined && options.b !== undefined) {
    args.push("--r", String(options.r), "--g", String(options.g), "--b", String(options.b));
  }
  if (options.temp !== undefined) {
    args.push("--temp", String(options.temp));
  }

  const proc = spawn("python", args, {
    stdio: ["ignore", "pipe", "pipe"],
  });

  activeAudioProcess = proc;
  activeAudioConfig = {
    mode,
    sensitivity,
    targets: uniqueIps,
    startedAt: new Date().toISOString(),
  };

  proc.stdout?.on("data", (data) => {
    console.error(`[AudioSync] ${data.toString().trim()}`);
  });

  proc.stderr?.on("data", (data) => {
    console.error(`[AudioSync Error] ${data.toString().trim()}`);
  });

  proc.on("error", (err) => {
    console.error(`[AudioSync] Failed to start process: ${err.message}`);
    if (activeAudioProcess === proc) {
      activeAudioProcess = null;
      activeAudioConfig = null;
    }
  });

  proc.on("exit", (code) => {
    console.error(`[AudioSync] Process exited with code ${code}`);
    if (activeAudioProcess === proc) {
      activeAudioProcess = null;
      activeAudioConfig = null;
    }
  });

  return {
    success: true,
    pid: proc.pid,
    message: `Audio sync started in ${mode} mode targeting ${uniqueIps.join(", ")}`,
  };
}


export function sendCommand(
  ip: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<WizResponse> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    const message = JSON.stringify({ method, params });
    const buffer = Buffer.from(message);

    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`Timeout: no response from ${ip} after ${TIMEOUT_MS}ms`));
    }, TIMEOUT_MS);

    socket.on("message", (data) => {
      clearTimeout(timer);
      socket.close();
      try {
        resolve(JSON.parse(data.toString()) as WizResponse);
      } catch {
        reject(new Error(`Invalid JSON response from ${ip}`));
      }
    });

    socket.on("error", (err) => {
      clearTimeout(timer);
      socket.close();
      reject(err);
    });

    socket.send(buffer, 0, buffer.length, WIZ_PORT, ip);
  });
}

export async function sendCommandWithRetry(
  ip: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<WizResponse> {
  try {
    return await sendCommand(ip, method, params);
  } catch {
    // One retry
    return await sendCommand(ip, method, params);
  }
}

function getBroadcastAddresses(): string[] {
  const broadcasts = new Set<string>(["255.255.255.255"]);
  try {
    const ifaces = os.networkInterfaces();
    for (const addrs of Object.values(ifaces)) {
      if (!addrs) continue;
      for (const a of addrs) {
        if (a.family === "IPv4" && !a.internal && a.address && a.netmask) {
          const ipParts = a.address.split(".").map(Number);
          const maskParts = a.netmask.split(".").map(Number);
          if (ipParts.length === 4 && maskParts.length === 4) {
            const bcast = ipParts.map((b, i) => (b | (~maskParts[i] & 255)) >>> 0).join(".");
            broadcasts.add(bcast);
          }
        }
      }
    }
  } catch {
    // Fallback
  }
  return Array.from(broadcasts);
}

export function discover(): Promise<BulbInfo[]> {
  return new Promise((resolve) => {
    const found: BulbInfo[] = [];
    const socket = dgram.createSocket("udp4");

    const envIps = (process.env.WIZ_BULB_IPS || process.env.WIZ_IP || "")
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(s));

    const regMessage = JSON.stringify({
      method: "registration",
      params: {
        phoneMac: "AAAAAAAAAAAA",
        register: false,
        phoneIp: "0.0.0.0",
        id: "1",
      },
    });
    const cfgMessage = JSON.stringify({
      method: "getSystemConfig",
      params: {},
    });

    const regBuffer = Buffer.from(regMessage);
    const cfgBuffer = Buffer.from(cfgMessage);

    const timer = setTimeout(() => {
      try {
        socket.close();
      } catch {
        // Ignored
      }
      // Update registry with found bulbs, replacing any placeholder entry for the same IP
      for (const bulb of found) {
        const placeholder = bulbRegistry.get(bulb.ip);
        if (placeholder && placeholder.mac === "unknown" && bulb.mac !== "unknown") {
          bulbRegistry.delete(bulb.ip);
        }
        bulbRegistry.set(bulb.mac || bulb.ip, bulb);
      }
      resolve(found);
    }, DISCOVERY_TIMEOUT_MS);

    socket.on("message", (data, rinfo) => {
      try {
        const response = JSON.parse(data.toString());
        if (response.result?.mac) {
          const name = response.result.moduleName || `WiZ-${response.result.mac.slice(-6)}`;
          const existing = found.find((b) => b.mac === response.result.mac || b.ip === rinfo.address);
          if (!existing) {
            found.push({
              ip: rinfo.address,
              mac: response.result.mac,
              name,
            });
          } else if (response.result.moduleName && existing.name.startsWith("WiZ-")) {
            existing.name = response.result.moduleName;
          }
        }
      } catch {
        // Skip unparseable responses
      }
    });

    socket.on("error", () => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // Ignored
      }
      resolve(found);
    });

    socket.bind(() => {
      socket.setBroadcast(true);
      const targets = getBroadcastAddresses();
      for (const target of targets) {
        socket.send(regBuffer, 0, regBuffer.length, WIZ_PORT, target);
        socket.send(cfgBuffer, 0, cfgBuffer.length, WIZ_PORT, target);
      }
      for (const ip of envIps) {
        socket.send(regBuffer, 0, regBuffer.length, WIZ_PORT, ip);
        socket.send(cfgBuffer, 0, cfgBuffer.length, WIZ_PORT, ip);
      }
    });
  });
}

export function getRegistry(): BulbInfo[] {
  return Array.from(bulbRegistry.values());
}

export function registerBulb(bulb: BulbInfo): void {
  bulbRegistry.set(bulb.mac || bulb.ip, bulb);
}

export function resolveBulbTarget(target?: string): BulbInfo[] {
  const all = getRegistry();

  if (!target || target.trim() === "" || target.toLowerCase() === "all") {
    if (all.length === 0) {
      throw new Error(
        "No bulbs discovered yet. Run discover_lights first, or pass an IP address directly."
      );
    }
    return all;
  }

  const query = target.trim();

  // Check by IP pattern
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(query)) {
    const existing = all.find((b) => b.ip === query);
    return [existing || { ip: query, mac: "unknown", name: query }];
  }

  // Check by MAC address (with or without colons/dashes)
  const cleanMac = query.toLowerCase().replace(/[:-]/g, "");
  const byMac = all.find((b) => b.mac.toLowerCase().replace(/[:-]/g, "") === cleanMac);
  if (byMac) return [byMac];

  // Check by exact name (case-insensitive)
  const byName = all.find(
    (b) => b.name.toLowerCase() === query.toLowerCase()
  );
  if (byName) return [byName];

  // Check by partial name match
  const partial = all.filter((b) =>
    b.name.toLowerCase().includes(query.toLowerCase())
  );
  if (partial.length > 0) return partial;

  const known = all
    .map((b) => `  - "${b.name}" (${b.ip})`)
    .join("\n");
  throw new Error(
    `Unknown bulb "${query}". Known bulbs:\n${known || "  (none — run discover_lights first)"}`
  );
}

