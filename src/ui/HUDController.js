import { CONFIG } from '../config.js';

export class HUDController {
  constructor({ hdrLabel, gpuName, planarRefLabel, qualityLabel }) {
    const $ = (id) => document.getElementById(id);

    this.elOverlay = $('entry-overlay');
    this.elEntryBtn = $('entry-btn');
    this.elCornerActions = $('corner-actions');
    this.elReticle = $('reticle-wrap');
    this.elReticleLabel = $('reticle-label');
    this.elOnboard = $('onboard-tip');
    this.elSubtitle = $('subtitle-text');
    this.elActionPrompt = $('action-prompt');
    this.elMenuBackdrop = $('menu-backdrop');
    this.elMenu = $('game-menu');
    this.elMenuStatus = $('menu-status');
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

    this.btnPostcardTop = $('btn-postcard-top');
    this.btnMenu = $('btn-menu');
    this.btnMenuClose = $('btn-menu-close');

    this.btnSunset = $('btn-sunset');
    this.btnTwilight = $('btn-twilight');
    this.btnMoonlit = $('btn-moonlit');
    this.btnWeather = $('btn-weather');
    this.btnFlow = $('btn-flow');
    this.btnLamp = $('btn-lamp');
    this.btnSpeed = $('btn-speed');
    this.btnGaze = $('btn-gaze');
    this.btnSit = $('btn-sit');
    this.btnWhistle = $('btn-whistle');
    this.btnMute = $('btn-mute');
    this.btnPiano = $('btn-piano');
    this.btnPostcard = $('btn-postcard');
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
    this.menuOpen = false;
    this._lastSubtitle = null;
    this._lastPrompt = null;
    this._lastStatusText = '';
    this._lastReticleVisible = null;
    this._lastReticleLabel = null;
    this._idleTimer = 0;
    this._onboardTimer = 0;
    this._revealTimer = 0;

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

  isMenuOpen() {
    return this.menuOpen;
  }

  bumpCornerActivity() {
    if (!this.elCornerActions) return;
    this.elCornerActions.classList.remove('idle');
    if (this._idleTimer) clearTimeout(this._idleTimer);
    if (!this.menuOpen && !this.isOverlayActive()) {
      this._idleTimer = setTimeout(() => {
        if (!this.menuOpen && this.elCornerActions) {
          this.elCornerActions.classList.add('idle');
        }
      }, 3800);
    }
  }

  showBriefOnboarding() {
    if (!this.elOnboard) return;
    this.elOnboard.classList.add('visible');
    if (this._onboardTimer) clearTimeout(this._onboardTimer);
    this._onboardTimer = setTimeout(() => {
      if (this.elOnboard) this.elOnboard.classList.remove('visible');
    }, 6500);
  }

  setMenuOpen(open, restoreFocus = false) {
    this.menuOpen = !!open;
    if (this.menuOpen && document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
    if (this.elMenu) this.elMenu.classList.toggle('hidden', !this.menuOpen);
    if (this.elMenuBackdrop) this.elMenuBackdrop.classList.toggle('hidden', !this.menuOpen);
    if (this.btnMenu) {
      this.btnMenu.setAttribute('aria-expanded', String(this.menuOpen));
    }
    if (this.menuOpen) {
      this.bumpCornerActivity();
      if (this.btnMenuClose) this.btnMenuClose.focus();
    } else {
      this.bumpCornerActivity();
      if (restoreFocus && this.btnMenu) this.btnMenu.focus();
    }
  }

  setBtnLabel(btn, text) {
    if (!btn) return;
    const labelEl = btn.querySelector('.btn-label');
    if (labelEl) labelEl.textContent = text;
    else btn.textContent = text;
  }

  bindActions(actions) {
    const enterCarriage = async () => {
      if (!this.elOverlay || this.elOverlay.dataset.entered === '1') return;
      this.elOverlay.dataset.entered = '1';
      this.elOverlay.classList.add('leaving');
      setTimeout(() => {
        if (this.elOverlay && this.elOverlay.isConnected) this.elOverlay.remove();
      }, 920);
      if (this._revealTimer) clearTimeout(this._revealTimer);
      this._revealTimer = setTimeout(() => {
        if (this.elCornerActions) this.elCornerActions.classList.remove('cover-hidden');
        this.showBriefOnboarding();
        this.bumpCornerActivity();
      }, 800);
      await actions.onEnter();
    };

    const sig = { signal: this._abort.signal };
    const passiveSig = { passive: true, signal: this._abort.signal };

    if (this.elOverlay) this.elOverlay.addEventListener('click', enterCarriage, sig);
    if (this.elEntryBtn) {
      this.elEntryBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        enterCarriage();
      }, sig);
    }
    window.addEventListener('keydown', (e) => {
      if (e.repeat || !this.isOverlayActive()) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        enterCarriage();
      }
    }, sig);

    window.addEventListener('pointermove', () => this.bumpCornerActivity(), passiveSig);
    window.addEventListener('pointerdown', () => this.bumpCornerActivity(), passiveSig);

    this.btnPostcardTop.addEventListener('click', () => {
      this.setMenuOpen(false);
      actions.onExportPostcard();
    }, sig);
    this.btnMenu.addEventListener('click', () => this.setMenuOpen(!this.menuOpen), sig);
    this.btnMenuClose.addEventListener('click', () => this.setMenuOpen(false, true), sig);
    this.elMenuBackdrop.addEventListener('click', () => this.setMenuOpen(false), sig);

    this.btnSunset.addEventListener('click', () => actions.onTimePreset(CONFIG.timePresets.sunset), sig);
    this.btnTwilight.addEventListener('click', () => actions.onTimePreset(CONFIG.timePresets.twilight), sig);
    this.btnMoonlit.addEventListener('click', () => actions.onTimePreset(CONFIG.timePresets.moonlit), sig);
    this.btnWeather.addEventListener('click', () => actions.onToggleWeather(), sig);
    this.btnFlow.addEventListener('click', () => actions.onToggleFlow(), sig);
    this.btnLamp.addEventListener('click', () => actions.onToggleLamp(), sig);
    this.btnSpeed.addEventListener('click', () => actions.onCycleSpeed(1), sig);
    this.btnGaze.addEventListener('click', () => {
      this.setMenuOpen(false);
      actions.onToggleGaze();
    }, sig);
    this.btnSit.addEventListener('click', () => {
      this.setMenuOpen(false);
      actions.onToggleSit();
    }, sig);
    this.btnWhistle.addEventListener('click', () => actions.onWhistle(), sig);
    this.btnMute.addEventListener('click', () => actions.onToggleAudio(), sig);
    this.btnPiano.addEventListener('click', () => actions.onTogglePiano(), sig);
    this.btnPostcard.addEventListener('click', () => {
      this.setMenuOpen(false);
      actions.onExportPostcard();
    }, sig);
    this.btnQuality.addEventListener('click', () => actions.onToggleQuality(), sig);
    this.btnPhoto.addEventListener('click', () => {
      this.setMenuOpen(false);
      actions.onTogglePhoto();
    }, sig);
    this.btnPerf.addEventListener('click', () => actions.onToggleTelemetry(), sig);

    window.addEventListener('keydown', (e) => {
      if (e.repeat || this.isOverlayActive()) return;
      if (e.code === 'Tab') {
        e.preventDefault();
        if (this.photoMode) actions.onTogglePhoto();
        this.setMenuOpen(!this.menuOpen, this.menuOpen);
        return;
      }
      if (e.code === 'Escape' && this.menuOpen) {
        this.setMenuOpen(false, true);
        return;
      }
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
      else if (e.code === 'Space' && !this.menuOpen) {
        e.preventDefault();
        actions.onToggleFlow();
      }
    }, sig);
  }

  dispose() {
    if (this._idleTimer) clearTimeout(this._idleTimer);
    if (this._onboardTimer) clearTimeout(this._onboardTimer);
    if (this._revealTimer) clearTimeout(this._revealTimer);
    this._abort.abort();
  }

  togglePhotoMode() {
    this.photoMode = !this.photoMode;
    if (this.photoMode) this.setMenuOpen(false);
    for (const id of ['corner-actions', 'reticle-wrap', 'subtitle-stage', 'onboard-tip', 'telemetry-panel', 'touch-pad']) {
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
    if (!btn) return;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  }

  syncButtons({ timeOfDay, isWindowGaze, isSitting, speedIndex, autoTimeFlow, isRaining, cabinDim, pianoEnabled, isMuted, quality }) {
    const phase = timeOfDay < 0.35 ? 0 : timeOfDay < 0.72 ? 1 : 2;
    this.setBtnActive(this.btnSunset, phase === 0);
    this.setBtnActive(this.btnTwilight, phase === 1);
    this.setBtnActive(this.btnMoonlit, phase === 2);

    this.setBtnActive(this.btnWeather, isRaining);
    this.setBtnLabel(this.btnWeather, isRaining ? '天气 · 海雨' : '天气 · 晴朗');

    this.setBtnActive(this.btnFlow, autoTimeFlow);
    this.setBtnActive(this.btnLamp, !cabinDim);
    this.setBtnLabel(this.btnLamp, cabinDim ? '观星微光' : '车厢暖灯');

    const sp = CONFIG.speeds[speedIndex];
    this.setBtnLabel(this.btnSpeed, sp.mps > 0 ? `车速 · ${sp.kmh}` : '已停靠');
    this.setBtnActive(this.btnSpeed, sp.mps > 0);

    this.setBtnActive(this.btnGaze, isWindowGaze);
    this.setBtnActive(this.btnSit, isSitting);

    this.setBtnActive(this.btnMute, !isMuted);
    this.setBtnLabel(this.btnMute, isMuted ? '声音 · 静音' : '空间声场');

    this.setBtnActive(this.btnPiano, pianoEnabled);
    this.setBtnLabel(this.btnPiano, pianoEnabled ? '钢琴 · 开' : '氛围钢琴');

    this.setBtnLabel(this.btnQuality, `画质 · ${quality.shortLabel}`);
    this.setBtnActive(this.btnPhoto, this.photoMode);
    this.setBtnActive(this.btnPerf, this.showTelemetry);
    this.elTelQuality.textContent = quality.label;
  }

  updateReticle(showReticle, aimLabel) {
    if (showReticle !== this._lastReticleVisible) {
      this._lastReticleVisible = showReticle;
      if (this.elReticle) this.elReticle.classList.toggle('visible', showReticle);
    }
    if (aimLabel !== this._lastReticleLabel) {
      this._lastReticleLabel = aimLabel;
      if (this.elReticle) this.elReticle.classList.toggle('active', !!aimLabel);
      if (this.elReticleLabel) this.elReticleLabel.textContent = aimLabel || '';
    }
  }

  // Safely render short prompt strings with [Key] badges using pure DOM nodes
  renderPromptContent(container, text) {
    container.textContent = '';
    if (!text) return;
    let cursor = 0;
    while (cursor < text.length) {
      const openIdx = text.indexOf('[', cursor);
      if (openIdx === -1) {
        container.appendChild(document.createTextNode(text.slice(cursor)));
        break;
      }
      const closeIdx = text.indexOf(']', openIdx + 1);
      if (closeIdx === -1) {
        container.appendChild(document.createTextNode(text.slice(cursor)));
        break;
      }
      if (openIdx > cursor) {
        container.appendChild(document.createTextNode(text.slice(cursor, openIdx)));
      }
      const kbd = document.createElement('kbd');
      kbd.textContent = text.slice(openIdx + 1, closeIdx);
      container.appendChild(kbd);
      cursor = closeIdx + 1;
    }
  }

  updateFrameUI(subtitleText, promptText, statusText) {
    if (subtitleText !== this._lastSubtitle) {
      this._lastSubtitle = subtitleText;
      if (subtitleText) {
        this.elSubtitle.textContent = subtitleText;
        this.elSubtitle.classList.add('visible');
      } else {
        this.elSubtitle.classList.remove('visible');
      }
    }

    if (promptText !== this._lastPrompt) {
      this._lastPrompt = promptText;
      if (promptText) {
        this.renderPromptContent(this.elActionPrompt, promptText);
        this.elActionPrompt.classList.add('visible');
      } else {
        this.elActionPrompt.classList.remove('visible');
      }
    }

    if (statusText !== this._lastStatusText) {
      this._lastStatusText = statusText;
      if (this.elMenuStatus) this.elMenuStatus.textContent = statusText;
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
