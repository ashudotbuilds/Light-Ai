"""
Ultra-Responsive High-Intensity Audio Reactive Light Engine for WiZ Smart Bulbs.
Features:
- Single-Color Audio Sync (locked to any RGB color, color name, hex, or White Temperature)
- Dynamic Auto-Gain Control (AGC)
- Dual-Band Transient Punch (Sub-bass drops & snare hits)
- Dynamic Multi-color Modes (hyper_beat, spectrum, chill, rave)
- Auto-tracking of active Windows default audio driver
"""

import sys
import os
import time
import socket
import json
import argparse
import signal
import colorsys
import re
import warnings

# Suppress all runtime warnings (including SoundcardRuntimeWarning)
warnings.filterwarnings("ignore")
os.environ["PYTHONWARNINGS"] = "ignore"

import numpy as np

try:
    import soundcard as sc
    warnings.filterwarnings("ignore")
except ImportError:
    print("Error: 'soundcard' package is required. Install with 'pip install soundcard'", file=sys.stderr)
    sys.exit(1)

warnings.filterwarnings("ignore")

WIZ_PORT = 38899
RUNNING = True
GOLDEN_RATIO = 0.618033988749895

COLOR_NAMES = {
    "red": (255, 0, 0),
    "crimson": (220, 20, 60),
    "blue": (0, 50, 255),
    "deep_blue": (0, 0, 255),
    "cyan": (0, 240, 255),
    "electric_blue": (0, 160, 255),
    "green": (0, 255, 0),
    "lime": (50, 255, 0),
    "neon_green": (0, 255, 80),
    "purple": (160, 0, 255),
    "violet": (138, 43, 226),
    "magenta": (255, 0, 255),
    "pink": (255, 20, 147),
    "hot_pink": (255, 0, 120),
    "yellow": (255, 220, 0),
    "gold": (255, 180, 0),
    "orange": (255, 90, 0),
    "amber": (255, 130, 0),
    "aqua": (0, 255, 200),
    "teal": (0, 200, 160),
    "white": (255, 255, 255),
}

def signal_handler(sig, frame):
    global RUNNING
    RUNNING = False

signal.signal(signal.SIGINT, signal_handler)
signal.signal(signal.SIGTERM, signal_handler)


def parse_color(color_str):
    """Parse color string into (r, g, b) or temp."""
    if not color_str:
        return None, None
    s = color_str.strip().lower()

    # Temperature match (e.g. 4000k, 3500k, warm_white, cool_white)
    if "k" in s and re.match(r"^\d{4}k?$", s):
        try:
            val = int(s.replace("k", ""))
            return None, max(2200, min(6500, val))
        except ValueError:
            pass

    if s in ("warm", "warm_white", "warmwhite"):
        return None, 3000
    if s in ("daylight", "neutral"):
        return None, 4000
    if s in ("cool", "cool_white", "coolwhite"):
        return None, 6000

    # Named color lookup
    clean_name = s.replace(" ", "_").replace("-", "_")
    if clean_name in COLOR_NAMES:
        return COLOR_NAMES[clean_name], None

    # Hex color lookup (#RRGGBB or #RGB)
    if s.startswith("#"):
        hex_str = s.lstrip("#")
        if len(hex_str) == 6:
            r = int(hex_str[0:2], 16)
            g = int(hex_str[2:4], 16)
            b = int(hex_str[4:6], 16)
            return (r, g, b), None
        elif len(hex_str) == 3:
            r = int(hex_str[0]*2, 16)
            g = int(hex_str[1]*2, 16)
            b = int(hex_str[2]*2, 16)
            return (r, g, b), None

    # RGB comma-separated (255,0,100)
    if "," in s:
        parts = [int(p.strip()) for p in s.split(",") if p.strip().isdigit()]
        if len(parts) == 3:
            return (parts[0], parts[1], parts[2]), None

    # Default fallback
    return (0, 150, 255), None


def resolve_active_default_driver():
    """Finds the current active Windows default audio output speaker/headset and its loopback mic."""
    try:
        default_spk = sc.default_speaker()
        loopbacks = [m for m in sc.all_microphones(include_loopback=True) if m.isloopback]
        for lb in loopbacks:
            if str(default_spk.id) in str(lb.id):
                return lb, default_spk.name
        for lb in loopbacks:
            if default_spk.name in lb.name:
                return lb, default_spk.name
        if loopbacks:
            return loopbacks[0], loopbacks[0].name
    except Exception:
        pass
    return sc.default_microphone(), "Default Audio Device"


class UltraIntensityWizAudioSync:
    def __init__(
        self,
        target_ips,
        mode="hyper_beat",
        color=None,
        r=None,
        g=None,
        b=None,
        temp=None,
        sensitivity=7.5,
        intensity=9.0,
        min_brightness=2,
        max_brightness=100,
        update_rate_hz=16
    ):
        self.target_ips = list(dict.fromkeys(target_ips if isinstance(target_ips, list) else [target_ips]))
        self.mode = mode.lower()
        self.sensitivity = max(1.0, min(10.0, float(sensitivity)))
        self.intensity = max(1.0, min(10.0, float(intensity)))
        self.min_brightness = int(min_brightness)
        self.max_brightness = int(max_brightness)
        self.min_interval = 1.0 / max(5, min(30, update_rate_hz))
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.setblocking(False)

        # Parse fixed color / temp if provided
        self.fixed_rgb = None
        self.fixed_temp = None

        if r is not None and g is not None and b is not None:
            self.fixed_rgb = (int(r), int(g), int(b))
        elif temp is not None:
            self.fixed_temp = int(temp)
        elif color is not None:
            rgb, parsed_temp = parse_color(color)
            if rgb:
                self.fixed_rgb = rgb
            elif parsed_temp:
                self.fixed_temp = parsed_temp

        # If a fixed color or temp is specified, set mode to color_pulse
        if self.fixed_rgb is not None or self.fixed_temp is not None:
            self.mode = "color_pulse"

        # Dynamic State
        self.last_send_time = 0.0
        self.current_hue = np.random.random()
        self.current_saturation = 1.0
        self.current_brightness = self.min_brightness
        self.last_r, self.last_g, self.last_b = (
            self.fixed_rgb if self.fixed_rgb else (255, 0, 120)
        )

        # Adaptive Auto-Gain Control (AGC) Buffers
        self.peak_rms_history = []
        self.floor_rms_history = []
        self.agc_window_size = 50  # ~2.5 seconds

        # Multi-band Energy Buffers
        self.bass_history = []
        self.snare_history = []
        self.history_size = 20

        self.last_bass = 0.0
        self.last_snare = 0.0

    def send_light_update(self, r, g, b, dimming, temp=None):
        now = time.time()
        if now - self.last_send_time < self.min_interval:
            return
        self.last_send_time = now

        dimming = max(1, min(100, int(dimming)))
        params = {"state": True, "dimming": dimming}

        if temp is not None:
            params["temp"] = max(2200, min(6500, int(temp)))
        elif self.fixed_temp is not None:
            params["temp"] = max(2200, min(6500, int(self.fixed_temp)))
        else:
            params["r"] = max(0, min(255, int(r)))
            params["g"] = max(0, min(255, int(g)))
            params["b"] = max(0, min(255, int(b)))

        payload = json.dumps({
            "method": "setPilot",
            "params": params
        }).encode('utf-8')

        for ip in self.target_ips:
            try:
                self.sock.sendto(payload, (ip, WIZ_PORT))
            except Exception:
                pass

    def run(self, duration_seconds=0):
        global RUNNING
        sample_rate = 44100
        chunk_size = 2048  # ~46ms chunks

        mic, driver_name = resolve_active_default_driver()
        if not mic:
            print("Error: No audio output capture device found.", file=sys.stderr)
            sys.exit(1)

        color_desc = ""
        if self.fixed_rgb:
            color_desc = f" | Color: RGB{self.fixed_rgb}"
        elif self.fixed_temp:
            color_desc = f" | Temp: {self.fixed_temp}K"

        print(f"Audio Sync locked to Default Driver: {driver_name}", flush=True)
        print(f"Mode: {self.mode}{color_desc} | Sensitivity: {self.sensitivity} | Intensity: {self.intensity} | Targets: {self.target_ips}", flush=True)

        start_time = time.time()
        freqs = np.fft.rfftfreq(chunk_size, 1.0 / sample_rate)

        sub_bass_mask = (freqs >= 20) & (freqs <= 80)
        kick_mask = (freqs >= 40) & (freqs <= 180)
        snare_mask = (freqs >= 800) & (freqs <= 3500)
        high_mask = (freqs >= 3500) & (freqs <= 14000)

        decay_rate = 0.40 + (self.intensity * 0.045)

        while RUNNING:
            if duration_seconds > 0 and (time.time() - start_time) >= duration_seconds:
                break

            mic, driver_name = resolve_active_default_driver()
            if not mic:
                print("Error: No audio capture device available. Retrying...", file=sys.stderr, flush=True)
                time.sleep(0.5)
                continue

            active_driver_id = str(getattr(mic, "id", ""))
            last_device_check = time.time()
            try:
                with mic.recorder(samplerate=sample_rate, channels=1) as recorder:
                    print(f"Listening on: {driver_name}", flush=True)
                    while RUNNING:
                        now = time.time()
                        if duration_seconds > 0 and (now - start_time) >= duration_seconds:
                            break

                        # Periodically check if Windows default audio output changed
                        if now - last_device_check >= 1.0:
                            last_device_check = now
                            new_mic, new_driver_name = resolve_active_default_driver()
                            if new_mic and str(getattr(new_mic, "id", "")) != active_driver_id:
                                print(f"Default audio device changed: {driver_name} -> {new_driver_name}", flush=True)
                                break

                        try:
                            data = recorder.record(numframes=chunk_size)
                        except Exception as rec_err:
                            print(f"Recorder error on {driver_name}: {rec_err}", file=sys.stderr, flush=True)
                            time.sleep(0.04)
                            break

                        if data is None or len(data) == 0:
                            time.sleep(0.02)
                            continue

                        mono = data[:, 0] if data.ndim > 1 else data
                        if len(mono) == 0:
                            time.sleep(0.02)
                            continue

                        mean_sq = float(np.mean(mono**2)) if len(mono) > 0 else 0.0
                        raw_rms = float(np.sqrt(mean_sq)) if mean_sq > 0 else 0.0
                        if np.isnan(raw_rms) or np.isinf(raw_rms):
                            raw_rms = 0.0

                        # 1. Dynamic Auto-Gain Control (AGC)
                        self.peak_rms_history.append(raw_rms)
                        self.floor_rms_history.append(raw_rms)
                        if len(self.peak_rms_history) > self.agc_window_size:
                            self.peak_rms_history.pop(0)
                            self.floor_rms_history.pop(0)

                        dynamic_peak = max(0.005, float(np.percentile(self.peak_rms_history, 95)))
                        dynamic_floor = min(dynamic_peak * 0.5, max(0.0002, float(np.percentile(self.floor_rms_history, 10))))

                        if dynamic_peak > dynamic_floor:
                            norm_amp = (raw_rms - dynamic_floor) / (dynamic_peak - dynamic_floor)
                        else:
                            norm_amp = 0.0

                        norm_amp = max(0.0, min(1.0, norm_amp * (self.sensitivity / 5.0)))
                        gamma = max(0.6, 2.0 - (self.intensity * 0.12))
                        hdr_amp = norm_amp ** gamma

                        # 2. Multi-Band FFT & Transients
                        fft_vals = np.abs(np.fft.rfft(mono))
                        sub_energy = float(np.mean(fft_vals[sub_bass_mask])) if np.any(sub_bass_mask) else 0.0
                        kick_energy = float(np.mean(fft_vals[kick_mask])) if np.any(kick_mask) else 0.0
                        snare_energy = float(np.mean(fft_vals[snare_mask])) if np.any(snare_mask) else 0.0
                        high_energy = float(np.mean(fft_vals[high_mask])) if np.any(high_mask) else 0.0

                        kick_delta = max(0.0, kick_energy - self.last_bass)
                        snare_delta = max(0.0, snare_energy - self.last_snare)
                        self.last_bass = kick_energy
                        self.last_snare = snare_energy

                        self.bass_history.append(kick_energy)
                        self.snare_history.append(snare_energy)
                        if len(self.bass_history) > self.history_size:
                            self.bass_history.pop(0)
                            self.snare_history.pop(0)

                        avg_kick = float(np.mean(self.bass_history)) if self.bass_history else 0.001
                        std_kick = float(np.std(self.bass_history)) if len(self.bass_history) > 3 else 0.001

                        avg_snare = float(np.mean(self.snare_history)) if self.snare_history else 0.001
                        std_snare = float(np.std(self.snare_history)) if len(self.snare_history) > 3 else 0.001

                        is_kick_beat = (
                            (kick_energy > (avg_kick * 1.25) and norm_amp > 0.08) or
                            (kick_delta > (std_kick * 1.4) and norm_amp > 0.10)
                        )
                        is_snare_hit = (
                            (snare_energy > (avg_snare * 1.35) and norm_amp > 0.12) or
                            (snare_delta > (std_snare * 1.6) and norm_amp > 0.12)
                        )
                        is_sub_drop = sub_energy > (avg_kick * 1.6) and norm_amp > 0.25

                        # 3. Mode Execution
                        if self.mode == "color_pulse":
                            # Single fixed color / temp pulsing dynamically to audio
                            r, g, b = self.fixed_rgb if self.fixed_rgb else (255, 255, 255)
                            temp_val = self.fixed_temp

                            if is_sub_drop or is_kick_beat:
                                target_dim = self.max_brightness
                            elif is_snare_hit:
                                target_dim = int(self.max_brightness * (0.80 + 0.20 * hdr_amp))
                            else:
                                baseline = int(self.min_brightness + (hdr_amp ** 1.8) * (self.max_brightness - self.min_brightness))
                                target_dim = baseline

                            if target_dim > self.current_brightness:
                                self.current_brightness = target_dim
                            else:
                                self.current_brightness = int(
                                    (1.0 - decay_rate) * self.current_brightness + decay_rate * target_dim
                                )

                            self.send_light_update(r, g, b, self.current_brightness, temp=temp_val)

                        elif self.mode in ("hyper_beat", "beat_sync"):
                            if is_sub_drop:
                                self.current_hue = (self.current_hue + GOLDEN_RATIO * 2.0) % 1.0
                                self.current_saturation = 1.0
                                target_dim = self.max_brightness
                                r, g, b = [int(c * 255) for c in colorsys.hsv_to_rgb(self.current_hue, 1.0, 1.0)]

                            elif is_kick_beat:
                                self.current_hue = (self.current_hue + GOLDEN_RATIO) % 1.0
                                self.current_saturation = 1.0
                                target_dim = self.max_brightness
                                r, g, b = [int(c * 255) for c in colorsys.hsv_to_rgb(self.current_hue, 1.0, 1.0)]

                            elif is_snare_hit:
                                self.current_hue = (self.current_hue + 0.25) % 1.0
                                self.current_saturation = 0.85
                                target_dim = int(self.max_brightness * (0.80 + 0.20 * hdr_amp))
                                r, g, b = [int(c * 255) for c in colorsys.hsv_to_rgb(self.current_hue, 0.9, 1.0)]

                            else:
                                baseline = int(self.min_brightness + (hdr_amp ** 1.8) * (self.max_brightness - self.min_brightness))
                                target_dim = baseline
                                r, g, b = self.last_r, self.last_g, self.last_b

                            if target_dim > self.current_brightness:
                                self.current_brightness = target_dim
                            else:
                                self.current_brightness = int(
                                    (1.0 - decay_rate) * self.current_brightness + decay_rate * target_dim
                                )

                            self.send_light_update(r, g, b, self.current_brightness)

                        elif self.mode == "spectrum":
                            total_energy = kick_energy + snare_energy + high_energy + 1e-6
                            k_ratio = kick_energy / total_energy
                            s_ratio = snare_energy / total_energy
                            h_ratio = high_energy / total_energy

                            r = int(min(255, (k_ratio * 450 + 20) * hdr_amp))
                            g = int(min(255, (s_ratio * 450 + 10) * hdr_amp))
                            b = int(min(255, (h_ratio * 450 + 30) * hdr_amp))

                            if is_kick_beat or is_snare_hit:
                                target_dim = self.max_brightness
                            else:
                                target_dim = int(self.min_brightness + hdr_amp * (self.max_brightness - self.min_brightness))
                            self.current_brightness = target_dim
                            self.send_light_update(r, g, b, self.current_brightness)

                        elif self.mode in ("rave", "disco"):
                            if is_kick_beat or is_sub_drop:
                                self.current_hue = (self.current_hue + GOLDEN_RATIO + np.random.uniform(0.1, 0.4)) % 1.0
                                r, g, b = [int(c * 255) for c in colorsys.hsv_to_rgb(self.current_hue, 1.0, 1.0)]
                                self.current_brightness = self.max_brightness
                            elif is_snare_hit:
                                r, g, b = 255, 255, 255
                                self.current_brightness = self.max_brightness
                            elif hdr_amp > 0.2:
                                self.current_hue = (self.current_hue + 0.15) % 1.0
                                r, g, b = [int(c * 255) for c in colorsys.hsv_to_rgb(self.current_hue, 1.0, 1.0)]
                                self.current_brightness = int(self.min_brightness + hdr_amp * (self.max_brightness - self.min_brightness))
                            else:
                                r, g, b = self.last_r, self.last_g, self.last_b
                                self.current_brightness = max(1, int(self.current_brightness * 0.4))
                            self.send_light_update(r, g, b, self.current_brightness)

                        elif self.mode == "chill":
                            self.current_hue = (self.current_hue + 0.01 + hdr_amp * 0.02) % 1.0
                            target_dim = int(self.min_brightness + hdr_amp * 0.85 * (self.max_brightness - self.min_brightness))
                            self.current_brightness = int(0.82 * self.current_brightness + 0.18 * target_dim)
                            r, g, b = [int(c * 255) for c in colorsys.hsv_to_rgb(self.current_hue, 0.85, 1.0)]
                            self.send_light_update(r, g, b, self.current_brightness)

                        self.last_r, self.last_g, self.last_b = r, g, b
            except Exception as outer_err:
                print(f"Audio stream error on {driver_name}: {outer_err}", file=sys.stderr, flush=True)
                time.sleep(0.25)

        print("Audio Sync stopped.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="WiZ Light Ultra-Intensity Audio Sync")
    parser.add_argument("--ips", nargs="+", default=["192.168.29.162"], help="WiZ Bulb IP address(es)")
    parser.add_argument("--mode", default="hyper_beat", choices=["hyper_beat", "beat_sync", "color_pulse", "spectrum", "chill", "rave", "disco"], help="Sync mode")
    parser.add_argument("--color", type=str, default=None, help="Specific color name (e.g. blue, red, cyan, purple, gold, 4000k) or hex (#00ffcc)")
    parser.add_argument("--r", type=int, default=None, help="Red channel (0-255)")
    parser.add_argument("--g", type=int, default=None, help="Green channel (0-255)")
    parser.add_argument("--b", type=int, default=None, help="Blue channel (0-255)")
    parser.add_argument("--temp", type=int, default=None, help="Color temperature (2200-6500K)")
    parser.add_argument("--sensitivity", type=float, default=8.0, help="Audio sensitivity (1.0 - 10.0)")
    parser.add_argument("--intensity", type=float, default=9.5, help="Dynamic punch intensity (1.0 - 10.0)")
    parser.add_argument("--min-brightness", type=int, default=2, help="Minimum baseline brightness (1 - 50)")
    parser.add_argument("--max-brightness", type=int, default=100, help="Maximum peak brightness (50 - 100)")
    parser.add_argument("--duration", type=int, default=0, help="Duration in seconds (0 for indefinite)")
    parser.add_argument("--rate", type=int, default=16, help="Update frequency in Hz (5 - 25)")
    args = parser.parse_args()

    syncer = UltraIntensityWizAudioSync(
        target_ips=args.ips,
        mode=args.mode,
        color=args.color,
        r=args.r,
        g=args.g,
        b=args.b,
        temp=args.temp,
        sensitivity=args.sensitivity,
        intensity=args.intensity,
        min_brightness=args.min_brightness,
        max_brightness=args.max_brightness,
        update_rate_hz=args.rate
    )
    syncer.run(duration_seconds=args.duration)
