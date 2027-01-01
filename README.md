# wiz-light-mcp

MCP server for controlling [WiZ](https://www.wizconnected.com/) smart lights from Claude, Gemini, Antigravity, and other MCP clients.

> "Turn my light blue" / "Sync light with my music" / "Set focus mode" / "Discover all my lights" — right from AI conversations.

## Features

- **Real-Time Audio Reactive Music Sync** — synchronizes light color, brightness, and pulses to whatever music/audio is playing on your laptop in real-time (Spotify, YouTube, media).
- **Discover** WiZ bulbs on your local network automatically via UDP broadcast.
- **Power** control — on, off, toggle.
- **Color** — set any RGB color with custom brightness/dimming.
- **Temperature** — warm white (2200K) to cool daylight (6500K).
- **Scenes** — 32 built-in scenes (Ocean, Focus, Party, Sunset, Spring, Club, and more).
- **Multi-bulb** — control individual bulbs by name, MAC, IP, or all at once.
- **Zero cloud latency** — direct UDP local control on your WiFi network.

## Quick Start

### 1. Start Server via PowerShell / Terminal

If running or testing directly from the command line in Windows PowerShell:

```powershell
cd .\wiz-light-mcp\
npm.cmd run build
npm.cmd start
```

Or using `node` directly:
```powershell
node dist/index.js
```

Or link it once to run via `npx.cmd` / CLI binary:
```powershell
npm.cmd link
npx.cmd wiz-light-mcp
```

> **Note for Windows PowerShell users:** If script execution is restricted on your system (e.g. `npm.ps1 cannot be loaded`), use `npm.cmd` and `npx.cmd` instead of `npm`/`npx`.

---

### 2. Antigravity & Gemini IDE Configuration

Add to your `.agents/mcp_config.json` or `~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "ailight": {
      "command": "node",
      "args": ["d:/vibe/smart_bulb/wiz-light-mcp/dist/index.js"]
    }
  }
}
```

---

### 3. Cursor / Windsurf / Claude Desktop / Cline / Roo Code

Add to your MCP settings (`mcpSettings.json` or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "wiz-light": {
      "command": "node",
      "args": ["D:/vibe/smart_bulb/wiz-light-mcp/dist/index.js"]
    }
  }
}
```

---

### 4. Claude Code (CLI)

```bash
claude mcp add wiz-light -- npx -y wiz-light-mcp
```

---

### Example Prompts

```
You: discover my lights
You: turn the light to sunset mode
You: sync light with my music in beat mode
You: change color to blue
You: stop audio sync
```

## 🎵 High-Intensity Audio Reactive Music Sync

The MCP server includes a real-time audio sync engine (`src/audio_sync.py`) that captures audio playback directly from your laptop (WASAPI Loopback) and maps frequency spectrum (Sub-bass, Bass, Mids, Treble) and beat energy to the light at a fast 14 Hz rate with high dynamic contrast.

### Sync Modes

| Mode | Description | Best For |
| :--- | :--- | :--- |
| **`color_pulse`** *(New)* | Locks to a **single specific color** (e.g. Red, Electric Blue, Cyan, Purple) or **color temperature** (e.g. 3000K, 4000K) and dynamically pulses brightness to beats/transients without changing color | Ambient sessions, Single-theme gaming/movie setups, Study music |
| **`hyper_beat`** | Maximum dynamic contrast: deep dim baseline with explosive 100% brightness surges and complementary neon color flips on bass kicks & drops | Trap, Dubstep, EDM, Bass-heavy tracks |
| **`beat_sync`** | Pulses brightness with volume dynamics and shifts vibrant colors on heavy beat & bass drops | EDM, Hip-Hop, Pop, Rock, Dance |
| **`spectrum`** | Real-time frequency mapping: Lows $\rightarrow$ Red, Mids $\rightarrow$ Green, Highs $\rightarrow$ Blue | Acoustic, Instrumental, Live Concerts |
| **`chill`** | Smooth, warm ambient breathing transitions that gently pulse with melody | Lo-Fi, Ambient, Classical, Study Music |
| **`rave` / `disco`** | Ultra-high energy strobe, rapid saturated color bursts, and peak flash | Techno, House, Party / Club tracks |

### Dynamic Intensity Tuning

You can dial the **`intensity`** (1.0 to 10.0) to control the punchiness and contrast:
- **Higher Intensity (8 - 10)**: Steeper dynamic range, sharper bass attacks, rapid snappy decays, and high-contrast color shifts.
- **Lower Intensity (1 - 4)**: Softer, smoother breathing transitions.

### Standalone CLI Usage

You can also run audio sync directly from the command line:

```bash
# Sync audio on a single specific color (e.g. Electric Blue, Red, Cyan, Gold, or #00ffcc)
npm run audio-sync -- --color blue --intensity 9

# Sync audio on warm white temperature (e.g. 3500k, 4000k)
npm run audio-sync -- --temp 4000 --intensity 8

# Start high-intensity hyper beat mode (multi-color)
npm run audio-sync -- --mode hyper_beat --intensity 9 --sensitivity 8

# Custom rave strobe
python src/audio_sync.py --mode rave --intensity 10 --sensitivity 7 --ips 192.168.29.162
```

## Tools

| Tool | Description |
|------|-------------|
| `discover_lights` | Scan the network for WiZ bulbs |
| `list_lights` | List previously discovered bulbs |
| `turn_on` | Turn on a light (optional brightness/dimming) |
| `turn_off` | Turn off a light |
| `toggle` | Toggle a light's power state |
| `set_color` | Set RGB color with brightness |
| `set_temperature` | Set white color temperature (2200-6500K) |
| `set_scene` | Activate a built-in scene by name or ID |
| `get_status` | Get current state of a light (power, color, scene, RSSI) |
| `list_scenes` | List all 32 available scenes |
| `start_color_audio_sync`| **Sync audio on a single locked color or color temperature** (`color`, `r`, `g`, `b`, `temp`, `intensity`) |
| `start_audio_sync` | Start real-time multi-color audio sync (`mode`, `color`, `sensitivity`, `intensity`, `duration_seconds`) |
| `stop_audio_sync` | Stop active audio sync and restore light to warm white |
| `get_audio_sync_status`| Check if audio sync is currently active |

## Scenes (32 Built-in)

Ocean, Romance, Sunset, Party, Fireplace, Cozy, Forest, Pastel Colors, Wake Up, Bedtime, Warm White, Daylight, Cool White, Night Light, Focus, Relax, True Colors, TV Time, Plant Growth, Spring, Summer, Fall, Deep Dive, Jungle, Mojito, Club, Christmas, Halloween, Candlelight, Golden White, Pulse, Steampunk

## Requirements

- A [WiZ](https://www.wizconnected.com/) smart bulb on the same WiFi network
- Node.js 18+
- Python 3.10+ with `soundcard`, `numpy` (for audio sync)
- "Allow Local Communication" enabled in the WiZ mobile app (**Settings ➔ Security / Integrations**)

## How It Works

WiZ bulbs run a local UDP server on port 38899 that accepts JSON commands — no cloud, no API keys, no authentication. This MCP server communicates directly with your bulbs over UDP for zero-latency control.

## Troubleshooting

- **Bulb not responding:** Ensure "Allow local communication" is turned ON in your WiZ mobile app (**Settings ➔ Security**).
- **No bulbs found:** Make sure bulbs are powered on and connected to the same 2.4 GHz WiFi network as your laptop.
- **Audio capture:** On Windows, WASAPI Loopback automatically captures your default playback device (speakers/headphones).

## License

MIT

