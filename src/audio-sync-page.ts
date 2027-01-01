export const AUDIO_SYNC_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ailight — Remote Audio Sync</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0c0d10;
      --card: #15171d;
      --border: #262a35;
      --text: #eef0f4;
      --muted: #8b93a5;
      --accent: #6c8cff;
      --danger: #ff5c6c;
      --ok: #3ddc97;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: radial-gradient(circle at 50% 0%, #1a1f2e 0%, var(--bg) 60%);
      color: var(--text);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 24px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 20px;
    }
    h1 {
      font-size: 18px;
      font-weight: 600;
      margin: 0;
      letter-spacing: -0.01em;
    }
    .subtitle {
      font-size: 12px;
      color: var(--muted);
      margin-top: 2px;
    }
    .badge {
      font-size: 11px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(139, 147, 165, 0.14);
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .badge.live {
      background: rgba(61, 220, 151, 0.16);
      color: var(--ok);
    }
    .preview {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 22px 0;
      gap: 14px;
    }
    .orb {
      width: 84px;
      height: 84px;
      border-radius: 50%;
      background: rgb(255, 220, 180);
      box-shadow: 0 0 32px rgba(255, 220, 180, 0.35);
      transition: background 80ms linear, box-shadow 80ms linear, transform 80ms linear;
    }
    .meter-wrap {
      width: 100%;
      height: 8px;
      background: #0e1015;
      border-radius: 999px;
      overflow: hidden;
      border: 1px solid var(--border);
    }
    .meter {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #6c8cff, #a86cff, #ff5c8a);
      transition: width 60ms linear;
    }
    .stats {
      font-size: 12px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      min-height: 16px;
    }
    .field {
      margin-bottom: 14px;
    }
    label {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 6px;
    }
    select, input[type="range"], input[type="color"] {
      width: 100%;
    }
    select {
      background: #0e1015;
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 13px;
      outline: none;
    }
    input[type="color"] {
      height: 36px;
      padding: 2px;
      background: #0e1015;
      border: 1px solid var(--border);
      border-radius: 10px;
      cursor: pointer;
    }
    input[type="range"] {
      accent-color: var(--accent);
    }
    .modes {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-bottom: 14px;
    }
    .mode-btn {
      padding: 9px 10px;
      font-size: 13px;
      font-weight: 500;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: #0e1015;
      color: var(--muted);
      cursor: pointer;
    }
    .mode-btn.active {
      border-color: var(--accent);
      background: rgba(108, 140, 255, 0.14);
      color: var(--text);
    }
    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: 16px;
    }
    button.primary, button.secondary, button.danger {
      padding: 11px 14px;
      border: none;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    button.primary {
      background: var(--accent);
      color: #fff;
    }
    button.secondary {
      background: #232734;
      color: var(--text);
      border: 1px solid var(--border);
    }
    button.danger {
      grid-column: 1 / -1;
      background: rgba(255, 92, 108, 0.16);
      color: var(--danger);
      border: 1px solid rgba(255, 92, 108, 0.35);
    }
    button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .error {
      margin-top: 12px;
      font-size: 12px;
      color: var(--danger);
      min-height: 16px;
    }
    .hint {
      margin-top: 14px;
      font-size: 11px;
      color: var(--muted);
      line-height: 1.45;
    }
    .hidden { display: none; }
  </style>
</head>
<body>
  <main class="card">
    <div class="header">
      <div>
        <h1>Remote Audio Sync</h1>
        <div class="subtitle">Analyzes your audio locally &amp; sends colors to the bulb</div>
      </div>
      <span id="badge" class="badge">Idle</span>
    </div>

    <div class="preview">
      <div id="orb" class="orb"></div>
      <div class="meter-wrap"><div id="meter" class="meter"></div></div>
      <div id="stats" class="stats">Pick an audio source to start</div>
    </div>

    <div class="modes">
      <button type="button" id="modeColor" class="mode-btn active">Color Sync</button>
      <button type="button" id="modePulse" class="mode-btn">Pulse Brightness</button>
    </div>

    <div class="field">
      <label for="bulbSelect"><span>Target Bulb</span></label>
      <select id="bulbSelect">
        <option value="all">All bulbs</option>
      </select>
    </div>

    <div id="pulseColorField" class="field hidden">
      <label for="pulseColor"><span>Pulse Color</span></label>
      <input id="pulseColor" type="color" value="#ff9a3d" />
    </div>

    <div class="field">
      <label for="sensitivity">
        <span>Sensitivity</span>
        <span id="sensitivityVal">1.4x</span>
      </label>
      <input id="sensitivity" type="range" min="0.5" max="3.0" step="0.1" value="1.4" />
    </div>

    <div class="field">
      <label for="fps">
        <span>Update Rate</span>
        <span id="fpsVal">10 Hz</span>
      </label>
      <input id="fps" type="range" min="4" max="15" step="1" value="10" />
    </div>

    <div class="actions">
      <button type="button" id="startSystem" class="primary">Tab / System Audio</button>
      <button type="button" id="startMic" class="secondary">Microphone</button>
      <button type="button" id="stopBtn" class="danger" disabled>Stop Sync</button>
    </div>

    <div id="error" class="error"></div>
    <div class="hint">
      Tip: For Spotify / YouTube / system audio, click <strong>Tab / System Audio</strong> in Chrome or Edge and check <strong>Also share tab/system audio</strong>.
    </div>
  </main>

  <script>
    const orb = document.getElementById("orb");
    const meter = document.getElementById("meter");
    const stats = document.getElementById("stats");
    const badge = document.getElementById("badge");
    const errorEl = document.getElementById("error");
    const bulbSelect = document.getElementById("bulbSelect");
    const modeColorBtn = document.getElementById("modeColor");
    const modePulseBtn = document.getElementById("modePulse");
    const pulseColorField = document.getElementById("pulseColorField");
    const pulseColorInput = document.getElementById("pulseColor");
    const sensitivityInput = document.getElementById("sensitivity");
    const sensitivityVal = document.getElementById("sensitivityVal");
    const fpsInput = document.getElementById("fps");
    const fpsVal = document.getElementById("fpsVal");
    const startSystemBtn = document.getElementById("startSystem");
    const startMicBtn = document.getElementById("startMic");
    const stopBtn = document.getElementById("stopBtn");

    let mode = "color";
    let audioCtx = null;
    let analyser = null;
    let stream = null;
    let rafId = null;
    let lastSend = 0;
    let inFlight = false;
    let smoothLevel = 0;
    let smoothR = 255, smoothG = 140, smoothB = 60;
    let freqData = null;

    function hexToRgb(hex) {
      const n = parseInt(hex.slice(1), 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }

    function avgBand(arr, start, end) {
      let sum = 0;
      const count = Math.max(1, end - start);
      for (let i = start; i < end; i++) sum += arr[i];
      return sum / (count * 255);
    }

    async function loadBulbs() {
      try {
        const res = await fetch("/audio-sync/bulbs");
        const data = await res.json();
        if (Array.isArray(data.bulbs) && data.bulbs.length > 0) {
          bulbSelect.innerHTML = '<option value="all">All bulbs (' + data.bulbs.length + ')</option>';
          for (const b of data.bulbs) {
            const opt = document.createElement("option");
            opt.value = b.ip;
            opt.textContent = b.name + " (" + b.ip + ")";
            bulbSelect.appendChild(opt);
          }
        }
      } catch {}
    }

    modeColorBtn.addEventListener("click", () => {
      mode = "color";
      modeColorBtn.classList.add("active");
      modePulseBtn.classList.remove("active");
      pulseColorField.classList.add("hidden");
    });

    modePulseBtn.addEventListener("click", () => {
      mode = "pulse";
      modePulseBtn.classList.add("active");
      modeColorBtn.classList.remove("active");
      pulseColorField.classList.remove("hidden");
    });

    sensitivityInput.addEventListener("input", () => {
      sensitivityVal.textContent = Number(sensitivityInput.value).toFixed(1) + "x";
    });

    fpsInput.addEventListener("input", () => {
      fpsVal.textContent = fpsInput.value + " Hz";
    });

    function setRunningUI(running) {
      badge.textContent = running ? "Live" : "Idle";
      badge.classList.toggle("live", running);
      startSystemBtn.disabled = running;
      startMicBtn.disabled = running;
      stopBtn.disabled = !running;
    }

    function stopSync() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      if (audioCtx) {
        void audioCtx.close();
        audioCtx = null;
      }
      analyser = null;
      freqData = null;
      meter.style.width = "0%";
      stats.textContent = "Stopped";
      setRunningUI(false);
    }

    function tick(now) {
      if (!analyser || !freqData) return;
      analyser.getByteFrequencyData(freqData);

      const sens = Number(sensitivityInput.value);
      const n = freqData.length;
      const bass = Math.min(1, avgBand(freqData, 0, Math.floor(n * 0.12)) * sens * 1.1);
      const mid = Math.min(1, avgBand(freqData, Math.floor(n * 0.12), Math.floor(n * 0.42)) * sens * 1.4);
      const high = Math.min(1, avgBand(freqData, Math.floor(n * 0.42), Math.floor(n * 0.85)) * sens * 1.9);
      const energy = Math.min(1, Math.max(bass, (bass * 0.5 + mid * 0.35 + high * 0.15)));

      smoothLevel = smoothLevel * 0.45 + energy * 0.55;
      const dimming = Math.max(10, Math.min(100, Math.round(12 + smoothLevel * 88)));

      let r, g, b;
      if (mode === "pulse") {
        const base = hexToRgb(pulseColorInput.value);
        r = base.r;
        g = base.g;
        b = base.b;
      } else {
        const total = bass + mid + high + 0.001;
        const targetR = Math.min(255, Math.round(((bass * 1.35 + mid * 0.25) / total) * 255));
        const targetG = Math.min(255, Math.round(((mid * 1.25 + high * 0.2) / total) * 255));
        const targetB = Math.min(255, Math.round(((high * 1.45 + bass * 0.15) / total) * 255));
        smoothR = Math.round(smoothR * 0.4 + targetR * 0.6);
        smoothG = Math.round(smoothG * 0.4 + targetG * 0.6);
        smoothB = Math.round(smoothB * 0.4 + targetB * 0.6);
        r = smoothR;
        g = smoothG;
        b = smoothB;
      }

      const scale = 0.92 + smoothLevel * 0.18;
      orb.style.background = "rgb(" + r + "," + g + "," + b + ")";
      orb.style.boxShadow = "0 0 " + Math.round(18 + smoothLevel * 42) + "px rgba(" + r + "," + g + "," + b + ",0.65)";
      orb.style.transform = "scale(" + scale.toFixed(3) + ")";
      meter.style.width = Math.round(smoothLevel * 100) + "%";
      stats.textContent = "RGB(" + r + ", " + g + ", " + b + ")  •  Brightness " + dimming + "%";

      const intervalMs = 1000 / Number(fpsInput.value);
      if (!inFlight && now - lastSend >= intervalMs) {
        lastSend = now;
        inFlight = true;
        fetch("/audio-sync/frame", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            target: bulbSelect.value === "all" ? undefined : bulbSelect.value,
            r, g, b, dimming,
          }),
        }).catch(() => {}).finally(() => {
          inFlight = false;
        });
      }

      rafId = requestAnimationFrame(tick);
    }

    async function start(source) {
      errorEl.textContent = "";
      try {
        if (source === "system") {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });
          // We only need audio; stop the video track right away
          stream.getVideoTracks().forEach((t) => t.stop());
          if (stream.getAudioTracks().length === 0) {
            stopSync();
            errorEl.textContent = 'No audio track shared. Make sure to check "Also share tab/system audio".';
            return;
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });
        }

        const audioTrack = stream.getAudioTracks()[0];
        audioTrack.addEventListener("ended", stopSync);

        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const src = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.5;
        src.connect(analyser);
        freqData = new Uint8Array(analyser.frequencyBinCount);

        setRunningUI(true);
        rafId = requestAnimationFrame(tick);
      } catch (err) {
        stopSync();
        errorEl.textContent = err && err.message ? err.message : "Could not capture audio.";
      }
    }

    startSystemBtn.addEventListener("click", () => start("system"));
    startMicBtn.addEventListener("click", () => start("mic"));
    stopBtn.addEventListener("click", stopSync);

    loadBulbs();
  </script>
</body>
</html>`;
