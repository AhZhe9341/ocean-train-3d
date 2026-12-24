import { CONFIG } from '../config.js';

export class HUDController {
  constructor({ hdrLabel, gpuName, planarRefLabel, qualityLabel }) {
    const $ = (id) => document.getElementById(id);

    this.elOverlay = $('entry-overlay');
    this.elEntryBtn = $('entry-btn');
    this.elGazeHint = $('gaze-hint');
    this.elGazeHintText = $('gaze-hint-pill');
    this.elStatus = $('hud-status');
    this.elTelemetry = $('telemetry-panel');
    this.elTelHealth = $('tel-health');
    this.elTelFps = $('tel-fps');
    this.elTelP95 = $('tel-p95');
    this.elTelCalls = $('tel-calls');
    this.elTelTris = $('tel-tris');
    this.elTelSpeed = $('tel-speed');
    this.elTelZone = $('tel-zone');
    this.elTelQuality = $('tel-quality');
    this.elTelRef = $('tel-ref');
    this.elTelHdr = $('tel-hdr');

    this.btnSunset = $('btn-sunset');
    this.btnTwilight = $('btn-twilight');
    this.btnMoonlit = $('btn-moonlit');
    this.btnGaze = $('btn-gaze');
    this.btnSit = $('btn-sit');
    this.btnSpeed = $('btn-speed');
    this.elControls = $('hud-controls');
    this.btnMore = $('btn-more');
    this.btnWeather = $('btn-weather');
    this.btnFlow = $('btn-flow');
    this.btnLamp = $('btn-lamp');
    this.btnWhistle = $('btn-whistle');
    this.btnPiano = $('btn-piano');
    this.btnPostcard = $('btn-postcard');
    this.btnMute = $('btn-mute');
    this.btnQuality = $('btn-quality');
    this.btnPhoto = $('btn-photo');
    this.btnPerf = $('btn-perf');

    this.elTelHdr.textContent = hdrLabel;
    $('tel-gpu').textContent = gpuName;
    this.elTelRef.textContent = planarRefLabel;
    this.elTelQuality.textContent = qualityLabel;

    this._abort = new AbortController();
    this.showTelemetry = false;
    this.photoMode = false;
    this._lastHintText = null;
    this._lastStatusText = '';

    // 120-frame ring buffer for p95 / Max frame time observability
    this.fpsFrames = 0;
    this.lastFpsUpdate = performance.now();
    this._lastFrameTime = this.lastFpsUpdate;
    this._frameMsBuf = new Float32Array(120);
    this._frameMsSorted = new Float32Array(120);
    this._frameMsCursor = 0;
    this._frameMsCount = 0;
  }

  isOverlayActive() {
    return !!(this.elOverlay && this.elOverlay.isConnected && this.elOverlay.dataset.entered !== '1');
  }

  isOverlayRemoved() {
    return !this.elOverlay || !this.elOverlay.isConnected;
  }

  bindActions(actions) {
    const enterCarriage = async () => {
      if (!this.elOverlay || this.elOverlay.dataset.entered === '1') return;
      this.elOverlay.dataset.entered = '1';
      this.elOverlay.style.opacity = '0';
      setTimeout(() => this.elOverlay.remove(), 850);
      await actions.onEnter();
    };

    const sig = { signal: this._abort.signal };
    if (this.elOverlay) this.elOverlay.addEventListener('click', enterCarriage, sig);
    if (this.elEntryBtn) {
      this.elEntryBtn.addEventListener('keydown', (e) => {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          enterCarriage();
        }
      }, sig);
    }

    this.btnSunset.addEventListener('click', () => actions.onTimePreset(CONFIG.timePresets.sunset), sig);
    this.btnTwilight.addEventListener('click', () => actions.onTimePreset(CONFIG.timePresets.twilight), sig);
    this.btnMoonlit.addEventListener('click', () => actions.onTimePreset(CONFIG.timePresets.moonlit), sig);
    this.btnGaze.addEventListener('click', () => actions.onToggleGaze(), sig);
    this.btnSit.addEventListener('click', () => actions.onToggleSit(), sig);
    this.btnSpeed.addEventListener('click', () => actions.onCycleSpeed(1), sig);
    if (this.btnMore && this.elControls) {
      this.btnMore.addEventListener('click', () => {
        const expanded = this.elControls.classList.toggle('expanded');
        this.btnMore.setAttribute('aria-expanded', String(expanded));
        this.btnMore.textContent = expanded ? '[−] 收起' : '[+] 更多';
      }, sig);
    }
    this.btnWeather.addEventListener('click', () => actions.onToggleWeather(), sig);
    this.btnFlow.addEventListener('click', () => actions.onToggleFlow(), sig);
    this.btnLamp.addEventListener('click', () => actions.onToggleLamp(), sig);
    this.btnWhistle.addEventListener('click', () => actions.onWhistle(), sig);
    this.btnPiano.addEventListener('click', () => actions.onTogglePiano(), sig);
    this.btnPostcard.addEventListener('click', () => actions.onExportPostcard(), sig);
    this.btnMute.addEventListener('click', () => actions.onToggleAudio(), sig);
    this.btnQuality.addEventListener('click', () => actions.onToggleQuality(), sig);
    this.btnPhoto.addEventListener('click', () => actions.onTogglePhoto(), sig);
    this.btnPerf.addEventListener('click', () => actions.onToggleTelemetry(), sig);

    window.addEventListener('keydown', (e) => {
      if (e.repeat || this.isOverlayActive()) return;
      if (e.code === 'Digit1') actions.onTimePreset(CONFIG.timePresets.sunset);
      else if (e.code === 'Digit2') actions.onTimePreset(CONFIG.timePresets.twilight);
      else if (e.code === 'Digit3') actions.onTimePreset(CONFIG.timePresets.moonlit);
      else if (e.code === 'KeyQ') actions.onCycleSpeed(1);
      else if (e.code === 'KeyR') actions.onCycleSpeed(-1);
      else if (e.code === 'KeyT') actions.onToggleWeather();
      else if (e.code === 'KeyL') actions.onToggleLamp();
      else if (e.code === 'KeyF') actions.onWhistle();
      else if (e.code === 'KeyN') actions.onTogglePiano();
      else if (e.code === 'KeyK') actions.onExportPostcard();
      else if (e.code === 'KeyG') actions.onToggleQuality();
      else if (e.code === 'KeyM') actions.onToggleAudio();
      else if (e.code === 'KeyH') actions.onTogglePhoto();
      else if (e.code === 'KeyP') actions.onToggleTelemetry();
      else if (e.code === 'Space') {
        e.preventDefault();
        actions.onToggleFlow();
      }
    }, sig);
  }

  dispose() {
    this._abort.abort();
  }

  togglePhotoMode() {
    this.photoMode = !this.photoMode;
    for (const id of ['hud-bar', 'gaze-hint', 'telemetry-panel', 'touch-pad']) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('photo-hidden', this.photoMode);
    }
    return this.photoMode;
  }

  toggleTelemetry() {
    this.showTelemetry = !this.showTelemetry;
    this.elTelemetry.classList.toggle('hidden', !this.showTelemetry);
    return this.showTelemetry;
  }

  setHealth(text, isOk) {
    if (!this.elTelHealth) return;
    this.elTelHealth.textContent = text;
    this.elTelHealth.className = isOk ? 'tel-ok' : 'tel-warn';
  }

  setPlanarRefLabel(label) {
    if (this.elTelRef) this.elTelRef.textContent = label;
  }

  setBtnActive(btn, isActive) {
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  }

  syncButtons({ timeOfDay, isWindowGaze, isSitting, speedIndex, autoTimeFlow, isRaining, cabinDim, pianoEnabled, isMuted, quality }) {
    this.setBtnActive(this.btnSunset, timeOfDay < 0.35);
    this.setBtnActive(this.btnTwilight, timeOfDay >= 0.35 && timeOfDay < 0.72);
    this.setBtnActive(this.btnMoonlit, timeOfDay >= 0.72);
    this.setBtnActive(this.btnGaze, isWindowGaze);
    this.setBtnActive(this.btnSit, isSitting);

    const sp = CONFIG.speeds[speedIndex];
    this.btnSpeed.textContent = `[Q/R] ${sp.label}`;
    this.setBtnActive(this.btnSpeed, sp.mps > 0);
    this.setBtnActive(this.btnWeather, isRaining);
    this.btnWeather.textContent = isRaining ? '[T] 海雨' : '[T] 晴朗';
    this.setBtnActive(this.btnFlow, autoTimeFlow);
    this.setBtnActive(this.btnLamp, !cabinDim);
    this.btnLamp.textContent = cabinDim ? '[L] 观星微光' : '[L] 暖灯';
    this.setBtnActive(this.btnPiano, pianoEnabled);
    this.btnPiano.textContent = pianoEnabled ? '[N] 钢琴 · 开' : '[N] 钢琴';
    this.setBtnActive(this.btnMute, !isMuted);
    this.btnMute.textContent = isMuted ? '[M] 已静音' : '[M] 空间声场';
    this.btnQuality.textContent = `[G] ${quality.shortLabel}`;
    this.setBtnActive(this.btnPhoto, this.photoMode);
    this.setBtnActive(this.btnPerf, this.showTelemetry);
    this.elTelQuality.textContent = quality.label;
  }

  updateFrameUI(hintText, statusText) {
    if (hintText !== this._lastHintText) {
      this._lastHintText = hintText;
      if (hintText) {
        this.elGazeHintText.textContent = hintText;
        this.elGazeHint.style.opacity = '0.9';
        this.elGazeHint.style.transform = 'translate(-50%, 0)';
      } else {
        this.elGazeHint.style.opacity = '0';
        this.elGazeHint.style.transform = 'translate(-50%, 8px)';
      }
    }

    if (statusText !== this._lastStatusText) {
      this._lastStatusText = statusText;
      this.elStatus.textContent = statusText;
    }
  }

  resetFrameTimer() {
    const now = performance.now();
    this._lastFrameTime = now;
    this.fpsFrames = 0;
    this.lastFpsUpdate = now;
  }

  recordFrameSample(now, renderInfo, speedKmh, zoneLabel) {
    const frameMs = now - this._lastFrameTime;
    this._lastFrameTime = now;
    if (frameMs > 0 && frameMs < 500) {
      this._frameMsBuf[this._frameMsCursor] = frameMs;
      this._frameMsCursor = (this._frameMsCursor + 1) % this._frameMsBuf.length;
      if (this._frameMsCount < this._frameMsBuf.length) this._frameMsCount++;
    }

    this.fpsFrames++;
    if (now - this.lastFpsUpdate >= 400) {
      if (this.showTelemetry) {
        const fps = Math.round((this.fpsFrames * 1000) / (now - this.lastFpsUpdate));
        const ms = ((now - this.lastFpsUpdate) / Math.max(this.fpsFrames, 1)).toFixed(1);
        this.elTelFps.textContent = `${fps} / ${ms} ms`;
        if (this._frameMsCount > 0 && this.elTelP95) {
          const n = this._frameMsCount;
          const view = this._frameMsSorted.subarray(0, n);
          view.set(this._frameMsBuf.subarray(0, n));
          view.sort();
          const p95 = view[Math.min(n - 1, Math.floor(n * 0.95))].toFixed(1);
          const maxMs = view[n - 1].toFixed(1);
          this.elTelP95.textContent = `${p95} / ${maxMs} ms`;
        }
        this.elTelCalls.textContent = String(renderInfo.calls);
        this.elTelTris.textContent = renderInfo.triangles.toLocaleString();
        this.elTelSpeed.textContent = `${speedKmh} km/h`;
        this.elTelZone.textContent = zoneLabel;
      }
      this.fpsFrames = 0;
      this.lastFpsUpdate = now;
    }
  }
}
