import dgram from "node:dgram";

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

export function discover(): Promise<BulbInfo[]> {
  return new Promise((resolve) => {
    const found: BulbInfo[] = [];
    const socket = dgram.createSocket("udp4");
    const message = JSON.stringify({
      method: "registration",
      params: {
        phoneMac: "AAAAAAAAAAAA",
        register: false,
        phoneIp: "0.0.0.0",
        id: "1",
      },
    });
    const buffer = Buffer.from(message);

    const timer = setTimeout(() => {
      socket.close();
      // Update registry with found bulbs
      for (const bulb of found) {
        bulbRegistry.set(bulb.mac, bulb);
      }
      resolve(found);
    }, DISCOVERY_TIMEOUT_MS);

    socket.on("message", (data, rinfo) => {
      try {
        const response = JSON.parse(data.toString());
        if (response.result?.mac) {
          const bulb: BulbInfo = {
            ip: rinfo.address,
            mac: response.result.mac,
            name: response.result.moduleName || `WiZ-${response.result.mac.slice(-6)}`,
          };
          // Avoid duplicates
          if (!found.some((b) => b.mac === bulb.mac)) {
            found.push(bulb);
          }
        }
      } catch {
        // Skip unparseable responses
      }
    });

    socket.on("error", () => {
      clearTimeout(timer);
      socket.close();
      resolve(found);
    });

    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(buffer, 0, buffer.length, WIZ_PORT, "255.255.255.255");
    });
  });
}

export function getRegistry(): BulbInfo[] {
  return Array.from(bulbRegistry.values());
}

export function resolveBulbTarget(target: string): BulbInfo[] {
  if (target.toLowerCase() === "all") {
    const all = getRegistry();
    if (all.length === 0) {
      throw new Error(
        "No bulbs discovered yet. Run discover_lights first, or pass an IP address directly."
      );
    }
    return all;
  }

  // Check by IP pattern
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(target)) {
    // Direct IP — may not be in registry, create an ad-hoc entry
    const existing = Array.from(bulbRegistry.values()).find((b) => b.ip === target);
    return [existing || { ip: target, mac: "unknown", name: target }];
  }

  // Check by name (case-insensitive)
  const byName = Array.from(bulbRegistry.values()).find(
    (b) => b.name.toLowerCase() === target.toLowerCase()
  );
  if (byName) return [byName];

  // Check by partial name match
  const partial = Array.from(bulbRegistry.values()).filter((b) =>
    b.name.toLowerCase().includes(target.toLowerCase())
  );
  if (partial.length > 0) return partial;

  const known = getRegistry()
    .map((b) => `  - "${b.name}" (${b.ip})`)
    .join("\n");
  throw new Error(
    `Unknown bulb "${target}". Known bulbs:\n${known || "  (none — run discover_lights first)"}`
  );
}
