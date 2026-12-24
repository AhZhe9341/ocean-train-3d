import * as THREE from 'three';

export class SpatialAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.oceanPannerRight = null;
    this.oceanPannerLeft = null;
    this.oceanWaveFilterR = null;
    this.oceanWaveFilterL = null;
    this.oceanWindowFilter = null;
    this.rumbleGain = null;
    this.railPanner = null;
    this.rainPanner = null;
    this.rainHissGain = null;
    this.deckWindGain = null;
    this.pianoBus = null;
    this.landmarkFilter = null;
    this.lighthousePanner = null;
    this.stationPanner = null;
    this.gullPanner = null;
    this.whistlePanner = null;
    this.creakPanner = null;
    this.noiseBuffer = null;

    this.isMuted = false;
    this.isStarted = false;
    this.pianoEnabled = false;
    this.distanceAccum = 0;
    this.railSegmentLength = 25.0;
    this.clackImpulse = 0;
    this.nextRainDropTime = 0;
    this.nextFoghornTime = 0;
    this.nextChimeTime = 0;
    this.nextGullTime = 0;
    this.nextPilingLapTime = 0;
    this.nextPianoTime = 0;
    this.nextCreakTime = 0;

    this.tmpForward = new THREE.Vector3();
    this.tmpUp = new THREE.Vector3();
  }

  async initAndStart() {
    if (this.isStarted) {
      if (this.ctx && this.ctx.state === 'suspended' && !this.isMuted) await this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    this.masterGain.gain.exponentialRampToValueAtTime(this.isMuted ? 0.0001 : 0.85, this.ctx.currentTime + 1.8);
    this.masterGain.connect(this.ctx.destination);

    this.noiseBuffer = this.createPinkNoiseBuffer(this.ctx, 6.0);
    this.setupOceanLayers();
    this.setupUndercarriageRumble();
    this.setupRailPanner();
    this.setupWindowAndDeckWind();
    this.setupLandmarkAndCarriagePanners();
    this.setupPianoBus();

    this.isStarted = true;
    const t0 = this.ctx.currentTime;
    this.nextRainDropTime = t0 + 0.35;
    this.nextFoghornTime = t0 + 3.0;
    this.nextChimeTime = t0 + 1.5;
    this.nextGullTime = t0 + 4.5;
    this.nextPilingLapTime = t0 + 2.0;
    this.nextPianoTime = t0 + 2.5;
    this.nextCreakTime = t0 + 5.5;
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended' && !this.isMuted) {
      this.ctx.resume().catch(() => {});
    }
  }

  dispose() {
    this.isStarted = false;
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.noiseBuffer = null;
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.ctx && this.masterGain) {
      const target = this.isMuted ? 0.0001 : 0.85;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.14);
    }
    return this.isMuted;
  }

  togglePiano(timeOfDay = 0.14) {
    this.pianoEnabled = !this.pianoEnabled;
    if (this.pianoEnabled && this.isStarted && this.ctx && !this.isMuted) {
      const now = this.ctx.currentTime;
      this.triggerPianoPhrase(now + 0.05, timeOfDay);
      this.nextPianoTime = now + 3.6 + Math.random() * 2.2;
    }
    return this.pianoEnabled;
  }

  playFootstep(onDeck) {
    if (!this.isStarted || !this.ctx || this.isMuted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = onDeck ? (260 + Math.random() * 80) : (165 + Math.random() * 45);
    bp.Q.value = onDeck ? 2.4 : 1.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(onDeck ? 0.11 : 0.075, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 4.0, 0.09);
  }

  update(camera, elapsed, dt, trainSpeed, speedNorm, windowProximity, deckFactor, landmarkPos = null, rainIntensity = 0.0) {
    this.distanceAccum += trainSpeed * dt;
    this.clackImpulse = Math.max(0, this.clackImpulse - dt * 5.2);

    if (trainSpeed > 0.5 && this.distanceAccum >= this.railSegmentLength) {
      this.distanceAccum -= this.railSegmentLength;
      this.clackImpulse = 1.0 * Math.max(0.35, speedNorm);
      if (this.isStarted && this.ctx && !this.isMuted) {
        this.scheduleBogieClackSequence(trainSpeed, speedNorm);
      }
    }

    if (!this.isStarted || !this.ctx || !this.oceanPannerRight) {
      return this.clackImpulse;
    }

    const now = this.ctx.currentTime;
    this.syncListener(camera, now);

    const camZ = camera.position.z;
    const nearGlassX = camera.position.x >= 0 ? 1.35 : -1.35;
    this.setPannerPos(this.oceanPannerRight, 8.5, 0.2, camZ, now);
    this.setPannerPos(this.oceanPannerLeft, -8.5, 0.2, camZ, now);
    this.setPannerPos(this.railPanner, 0.0, -0.35, camZ, now);
    this.setPannerPos(this.rainPanner, nearGlassX, 2.05, camZ, now);

    // Independent L/R swell modulation
    const swellR = 0.5 + 0.32 * Math.sin(elapsed * 0.42) + 0.18 * Math.sin(elapsed * 0.71 + 1.3);
    const swellL = 0.5 + 0.32 * Math.sin(elapsed * 0.37 + 2.1) + 0.18 * Math.sin(elapsed * 0.65 + 0.4);
    this.oceanWaveFilterR.frequency.setTargetAtTime(260 + swellR * 460, now, 0.12);
    this.oceanWaveFilterL.frequency.setTargetAtTime(260 + swellL * 460, now, 0.12);

    const openCutoff = THREE.MathUtils.lerp(420, 2600, Math.max(windowProximity * 0.65, deckFactor));
    this.oceanWindowFilter.frequency.setTargetAtTime(openCutoff, now, 0.18);

    // Exterior landmark audio opens up when leaning out the window or stepping onto the rear balcony
    const landmarkCutoff = THREE.MathUtils.lerp(950, 5200, Math.max(windowProximity * 0.6, deckFactor));
    this.landmarkFilter.frequency.setTargetAtTime(landmarkCutoff, now, 0.20);

    // Undercarriage rumble smoothly fades to silence when stopped at sea
    this.rumbleGain.gain.setTargetAtTime(0.015 + 0.38 * speedNorm, now, 0.25);

    // Open-air rear deck sea breeze & weather-driven window rain hiss
    this.deckWindGain.gain.setTargetAtTime(deckFactor * (0.04 + 0.14 * speedNorm) + rainIntensity * 0.035, now, 0.2);
    if (this.rainHissGain) {
      const hissTarget = THREE.MathUtils.lerp(0.022, 0.125, rainIntensity) * (0.55 + 0.45 * Math.max(windowProximity, deckFactor));
      this.rainHissGain.gain.setTargetAtTime(hissTarget, now, 0.25);
    }

    if (!this.isMuted && deckFactor < 0.65 && now >= this.nextRainDropTime) {
      this.triggerGlassDroplet(now, windowProximity, rainIntensity);
      const minGap = THREE.MathUtils.lerp(0.30, 0.055, rainIntensity);
      const spread = THREE.MathUtils.lerp(0.52, 0.12, rainIntensity);
      this.nextRainDropTime = now + minGap + Math.random() * spread;
    }

    // Optional minimalist generative felt-piano notes harmonized to time of day
    if (this.pianoEnabled && !this.isMuted && now >= this.nextPianoTime) {
      const tod = landmarkPos ? landmarkPos.timeOfDay : 0.14;
      this.triggerPianoPhrase(now, tod);
      this.nextPianoTime = now + 3.2 + Math.random() * 3.4;
    }

    // Spatial landmark sounds (lighthouse distant foghorn & sea station wind chimes)
    if (landmarkPos) {
      this.setPannerPos(this.lighthousePanner, landmarkPos.lighthouseX, 18.0, landmarkPos.lighthouseZ, now);
      this.setPannerPos(this.stationPanner, landmarkPos.stationX, 3.8, landmarkPos.stationZ, now);

      if (!this.isMuted) {
        const lhDistZ = Math.abs(landmarkPos.lighthouseZ - camZ);
        if (lhDistZ < 190.0 && now >= this.nextFoghornTime) {
          this.triggerLighthouseFoghorn(now);
          this.nextFoghornTime = now + 11.5 + Math.random() * 4.5;
        }

        const stDistZ = Math.abs(landmarkPos.stationZ - camZ);
        if (stDistZ < 95.0 && now >= this.nextChimeTime) {
          this.triggerStationWindChimes(now, !!landmarkPos.atStation);
          this.nextChimeTime = landmarkPos.atStation
            ? (now + 1.9 + Math.random() * 1.9)
            : (now + 3.2 + Math.random() * 2.8);
        }

        // Gentle resonant sea water lapping against wooden station pilings while docked
        if (landmarkPos.atStation && now >= this.nextPilingLapTime) {
          this.triggerPilingLap(now);
          this.nextPilingLapTime = now + 2.4 + Math.random() * 2.6;
        }

        // Distant coastal seagull cries during sunset & twilight (silent at night)
        if (landmarkPos.timeOfDay < 0.56 && now >= this.nextGullTime) {
          const gullZ = THREE.MathUtils.clamp(landmarkPos.lighthouseZ, -65, 45) + (Math.random() - 0.5) * 18;
          this.setPannerPos(this.gullPanner, 34.0 + Math.random() * 18.0, 14.0 + Math.random() * 8.0, gullZ, now);
          this.triggerSeagullCall(now);
          this.nextGullTime = now + 8.5 + Math.random() * 9.0;
        }
      }
    }

    // Subtle vintage mahogany carriage creak on lateral sway peaks when inside the cabin
    if (!this.isMuted && deckFactor < 0.4 && speedNorm > 0.15 && now >= this.nextCreakTime) {
      const swayPeak = Math.abs(Math.sin(elapsed * 1.35));
      if (swayPeak > 0.92) {
        const sideX = Math.sin(elapsed * 1.35) >= 0 ? 1.15 : -1.15;
        this.setPannerPos(this.creakPanner, sideX, 2.35, camZ + (Math.random() - 0.5) * 2.4, now);
        this.triggerTimberCreak(now, speedNorm);
        this.nextCreakTime = now + 6.5 + Math.random() * 6.5;
      }
    }

    return this.clackImpulse;
  }

  // Decorrelated dual ocean sources (offset by 2.7s) to eliminate comb-filtering phase interference
  setupOceanLayers() {
    const ctx = this.ctx;
    this.oceanWindowFilter = ctx.createBiquadFilter();
    this.oceanWindowFilter.type = 'lowpass';
    this.oceanWindowFilter.frequency.value = 600;
    this.oceanWindowFilter.connect(this.masterGain);

    this.oceanPannerRight = this.createPanner(ctx, 1.5, 26);
    this.oceanPannerLeft = this.createPanner(ctx, 1.5, 26);
    this.oceanPannerRight.connect(this.oceanWindowFilter);
    this.oceanPannerLeft.connect(this.oceanWindowFilter);

    const srcR = ctx.createBufferSource();
    srcR.buffer = this.noiseBuffer;
    srcR.loop = true;
    this.oceanWaveFilterR = ctx.createBiquadFilter();
    this.oceanWaveFilterR.type = 'lowpass';
    this.oceanWaveFilterR.frequency.value = 420;
    const gainR = ctx.createGain();
    gainR.gain.value = 0.18;
    srcR.connect(this.oceanWaveFilterR);
    this.oceanWaveFilterR.connect(gainR);
    gainR.connect(this.oceanPannerRight);
    srcR.start(0, 0.0);

    const srcL = ctx.createBufferSource();
    srcL.buffer = this.noiseBuffer;
    srcL.loop = true;
    this.oceanWaveFilterL = ctx.createBiquadFilter();
    this.oceanWaveFilterL.type = 'lowpass';
    this.oceanWaveFilterL.frequency.value = 420;
    const gainL = ctx.createGain();
    gainL.gain.value = 0.18;
    srcL.connect(this.oceanWaveFilterL);
    this.oceanWaveFilterL.connect(gainL);
    gainL.connect(this.oceanPannerLeft);
    srcL.start(0, 2.7);
  }

  setupUndercarriageRumble() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 105;
    lp.Q.value = 1.2;

    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0.38;

    src.connect(lp);
    lp.connect(this.rumbleGain);
    this.rumbleGain.connect(this.masterGain);
    src.start(0, 1.3);
  }

  setupRailPanner() {
    this.railPanner = this.createPanner(this.ctx, 1.0, 14);
    this.railPanner.connect(this.masterGain);
  }

  scheduleBogieClackSequence(trainSpeed, speedNorm) {
    const now = this.ctx.currentTime;
    const speed = Math.max(trainSpeed, 4.0);
    const axleDelay = 2.2 / speed;
    const bogieDelay = 10.5 / speed;
    const vol = 0.45 + 0.55 * speedNorm;

    this.playSingleRailImpact(now, 0.54 * vol, 1.0);
    this.playSingleRailImpact(now + axleDelay, 0.42 * vol, 0.94);
    this.playSingleRailImpact(now + bogieDelay, 0.32 * vol, 0.86);
    this.playSingleRailImpact(now + bogieDelay + axleDelay, 0.26 * vol, 0.82);
  }

  playSingleRailImpact(startTime, volume, pitchScale) {
    const ctx = this.ctx;
    if (!this.railPanner || !this.noiseBuffer) return;

    const thumpOsc = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thumpOsc.type = 'triangle';
    thumpOsc.frequency.setValueAtTime(145 * pitchScale, startTime);
    thumpOsc.frequency.exponentialRampToValueAtTime(48 * pitchScale, startTime + 0.065);

    thumpGain.gain.setValueAtTime(0.0001, startTime);
    thumpGain.gain.linearRampToValueAtTime(volume * 0.50, startTime + 0.004);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.085);

    thumpOsc.connect(thumpGain);
    thumpGain.connect(this.railPanner);
    thumpOsc.start(startTime);
    thumpOsc.stop(startTime + 0.095);

    const burst = ctx.createBufferSource();
    burst.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(460 * pitchScale, startTime);
    bp.Q.value = 2.2;

    const burstGain = ctx.createGain();
    burstGain.gain.setValueAtTime(0.0001, startTime);
    burstGain.gain.linearRampToValueAtTime(volume * 0.42, startTime + 0.003);
    burstGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.055);

    burst.connect(bp);
    bp.connect(burstGain);
    burstGain.connect(this.railPanner);
    burst.start(startTime, Math.random() * 4.0, 0.07);
  }

  setupWindowAndDeckWind() {
    const ctx = this.ctx;
    this.rainPanner = this.createPanner(ctx, 0.6, 8);
    this.rainPanner.connect(this.masterGain);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 920;
    bp.Q.value = 1.4;

    this.rainHissGain = ctx.createGain();
    this.rainHissGain.gain.value = 0.03;
    src.connect(bp);
    bp.connect(this.rainHissGain);
    this.rainHissGain.connect(this.rainPanner);
    src.start(0, 3.9);

    // Open-air balcony sea wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windBp = ctx.createBiquadFilter();
    windBp.type = 'bandpass';
    windBp.frequency.value = 520;
    windBp.Q.value = 0.8;
    this.deckWindGain = ctx.createGain();
    this.deckWindGain.gain.value = 0.0001;
    windSrc.connect(windBp);
    windBp.connect(this.deckWindGain);
    this.deckWindGain.connect(this.masterGain);
    windSrc.start(0, 4.6);
  }

  triggerGlassDroplet(startTime, windowProximity, rainIntensity = 0.0) {
    const ctx = this.ctx;
    if (!this.rainPanner) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    const baseFreq = 260 + Math.random() * 290;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.48, startTime + 0.022);

    filter.type = 'lowpass';
    filter.frequency.value = 480 + windowProximity * 380;

    const amp = (0.016 + Math.random() * 0.026) * (0.65 + windowProximity * 0.65) * THREE.MathUtils.lerp(0.72, 1.45, rainIntensity);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(amp, startTime + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.028);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.rainPanner);
    osc.start(startTime);
    osc.stop(startTime + 0.035);
  }

  setupLandmarkAndCarriagePanners() {
    const ctx = this.ctx;
    this.landmarkFilter = ctx.createBiquadFilter();
    this.landmarkFilter.type = 'lowpass';
    this.landmarkFilter.frequency.value = 1200;
    this.landmarkFilter.connect(this.masterGain);

    this.lighthousePanner = this.createPanner(ctx, 28.0, 260.0);
    this.lighthousePanner.rolloffFactor = 1.1;
    this.lighthousePanner.connect(this.landmarkFilter);

    this.stationPanner = this.createPanner(ctx, 14.0, 120.0);
    this.stationPanner.rolloffFactor = 1.25;
    this.stationPanner.connect(this.landmarkFilter);

    this.gullPanner = this.createPanner(ctx, 18.0, 140.0);
    this.gullPanner.rolloffFactor = 1.2;
    this.gullPanner.connect(this.landmarkFilter);

    this.whistlePanner = this.createPanner(ctx, 12.0, 120.0);
    this.whistlePanner.rolloffFactor = 0.85;
    this.whistlePanner.connect(this.masterGain);
    this.setPannerPos(this.whistlePanner, 0.0, 3.2, -22.0, ctx.currentTime);

    this.creakPanner = this.createPanner(ctx, 0.9, 8.0);
    this.creakPanner.connect(this.masterGain);
  }

  // Nostalgic warm three-chime vintage train whistle with open-sea echo & landmark replies
  playTrainWhistle({ nearLighthouse = false, nearStation = false } = {}) {
    if (!this.isStarted || !this.ctx || this.isMuted || !this.whistlePanner || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const triggerChimePass = (startTime, volScale, dur) => {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1150, startTime);
      lp.Q.value = 1.2;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(0.20 * volScale, startTime + 0.14);
      env.gain.setValueAtTime(0.18 * volScale, startTime + dur - 0.36);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

      lp.connect(env);
      env.connect(this.whistlePanner);

      // Warm D-major 3-pipe vintage brass steam whistle chord
      const pipes = [
        { f: 293.66, type: 'triangle', gain: 0.48 },
        { f: 369.99, type: 'triangle', gain: 0.38 },
        { f: 440.00, type: 'sine',     gain: 0.30 },
        { f: 587.33, type: 'sine',     gain: 0.12 },
      ];
      for (const p of pipes) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(p.f * 0.96, startTime);
        osc.frequency.exponentialRampToValueAtTime(p.f, startTime + 0.12);
        osc.frequency.linearRampToValueAtTime(p.f * 0.992, startTime + dur);
        g.gain.value = p.gain;
        osc.connect(g);
        g.connect(lp);
        osc.start(startTime);
        osc.stop(startTime + dur + 0.06);
      }

      // Soft steam chiff breath
      const steam = ctx.createBufferSource();
      steam.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1450;
      bp.Q.value = 2.4;
      const sg = ctx.createGain();
      sg.gain.value = 0.22 * volScale;
      steam.connect(bp);
      bp.connect(sg);
      sg.connect(lp);
      steam.start(startTime, Math.random() * 2.5, dur + 0.05);
    };

    // Primary whistle blow + subtle distant ocean horizon echo
    triggerChimePass(now, 1.0, 1.45);
    triggerChimePass(now + 0.72, 0.26, 1.35);

    if (nearLighthouse) {
      this.triggerLighthouseFoghorn(now + 1.85);
      this.nextFoghornTime = Math.max(this.nextFoghornTime, now + 14.0);
    }
    if (nearStation) {
      this.triggerStationWindChimes(now + 0.85, true);
      this.nextChimeTime = Math.max(this.nextChimeTime, now + 4.0);
    }
  }

  // Distant coastal seagull cry (1-2 gentle pitch-gliding cries)
  triggerSeagullCall(startTime) {
    const ctx = this.ctx;
    if (!this.gullPanner) return;
    const calls = Math.random() < 0.55 ? 2 : 1;
    let offset = 0;

    for (let i = 0; i < calls; i++) {
      const t = startTime + offset;
      const dur = 0.42 + Math.random() * 0.22;
      const peakF = 1520 + Math.random() * 340;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(peakF * 0.82, t);
      osc.frequency.exponentialRampToValueAtTime(peakF, t + dur * 0.24);
      osc.frequency.exponentialRampToValueAtTime(peakF * 0.56, t + dur);

      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(peakF * 0.95, t);
      formant.frequency.exponentialRampToValueAtTime(peakF * 0.65, t + dur);
      formant.Q.value = 4.2;

      const env = ctx.createGain();
      const vol = 0.085 + Math.random() * 0.035;
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vol, t + 0.04);
      env.gain.setValueAtTime(vol * 0.82, t + dur * 0.48);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(formant);
      formant.connect(env);
      env.connect(this.gullPanner);
      osc.start(t);
      osc.stop(t + dur + 0.05);

      offset += dur + 0.18 + Math.random() * 0.14;
    }
  }

  // Deep warm maritime foghorn (detuned D2 + fifth harmonic + ocean air breath)
  triggerLighthouseFoghorn(startTime) {
    const ctx = this.ctx;
    if (!this.lighthousePanner || !this.noiseBuffer) return;

    const hornLp = ctx.createBiquadFilter();
    hornLp.type = 'lowpass';
    hornLp.frequency.setValueAtTime(270, startTime);
    hornLp.Q.value = 1.1;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(0.24, startTime + 0.65);
    env.gain.setValueAtTime(0.22, startTime + 2.15);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 3.85);

    hornLp.connect(env);
    env.connect(this.lighthousePanner);

    const freqs = [
      { f: 73.42, type: 'sawtooth', gain: 0.55 },
      { f: 73.95, type: 'triangle', gain: 0.45 },
      { f: 110.0, type: 'sine',     gain: 0.30 },
    ];
    for (const h of freqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = h.type;
      osc.frequency.setValueAtTime(h.f * 0.985, startTime);
      osc.frequency.linearRampToValueAtTime(h.f, startTime + 0.45);
      osc.frequency.linearRampToValueAtTime(h.f * 0.992, startTime + 3.6);
      g.gain.value = h.gain;
      osc.connect(g);
      g.connect(hornLp);
      osc.start(startTime);
      osc.stop(startTime + 3.95);
    }

    const breath = ctx.createBufferSource();
    breath.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 185;
    bp.Q.value = 3.2;
    const bg = ctx.createGain();
    bg.gain.value = 0.25;
    breath.connect(bp);
    bp.connect(bg);
    bg.connect(hornLp);
    breath.start(startTime, Math.random() * 2.0, 3.9);
  }

  // Pneumatic air-brake release hiss + soft bogie settle thump when coming to a halt
  playBrakeRelease(atStation = false) {
    if (!this.isStarted || !this.ctx || this.isMuted || !this.noiseBuffer || !this.railPanner) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1900, now);
    hp.frequency.exponentialRampToValueAtTime(820, now + 0.95);
    hp.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

    hiss.connect(hp);
    hp.connect(gain);
    gain.connect(this.railPanner);
    hiss.start(now, Math.random() * 3.0, 1.15);

    // Gentle carriage suspension settle thump
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(72, now + 0.08);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.34);
    tGain.gain.setValueAtTime(0.0001, now + 0.08);
    tGain.gain.linearRampToValueAtTime(0.22, now + 0.11);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    thump.connect(tGain);
    tGain.connect(this.railPanner);
    thump.start(now + 0.08);
    thump.stop(now + 0.42);

    // If docked beside the floating sea station, answer with a warm welcoming chime phrase
    if (atStation) {
      this.triggerStationWindChimes(now + 0.55, true);
      this.nextChimeTime = now + 2.8;
    }
  }

  // Gentle hollow wooden piling water lap when stopped beside the floating sea station
  triggerPilingLap(startTime) {
    const ctx = this.ctx;
    if (!this.stationPanner || !this.noiseBuffer) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const f0 = 135 + Math.random() * 55;
    bp.frequency.setValueAtTime(f0 * 1.35, startTime);
    bp.frequency.exponentialRampToValueAtTime(f0 * 0.78, startTime + 0.58);
    bp.Q.value = 3.2;

    const env = ctx.createGain();
    const amp = 0.14 + Math.random() * 0.07;
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(amp, startTime + 0.11);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.65);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.stationPanner);
    src.start(startTime, Math.random() * 3.5, 0.72);
  }

  // Warm vintage low-end wheel-rail & electric-traction startup roll when pulling away from a halt
  playDepartureRoll() {
    if (!this.isStarted || !this.ctx || this.isMuted || !this.railPanner || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const motor = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    motor.type = 'triangle';
    motor.frequency.setValueAtTime(46, now);
    motor.frequency.exponentialRampToValueAtTime(98, now + 2.4);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(140, now);
    lp.frequency.linearRampToValueAtTime(240, now + 2.4);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.65);

    motor.connect(lp);
    lp.connect(gain);
    gain.connect(this.railPanner);
    motor.start(now);
    motor.stop(now + 2.75);

    // First slow iron coupler & wheel-rail settle
    this.playSingleRailImpact(now + 0.35, 0.22, 0.76);
    this.playSingleRailImpact(now + 1.15, 0.26, 0.84);
  }

  // Soft nostalgic distant brass departure bell from the floating sea station
  playStationDepartureBell() {
    if (!this.isStarted || !this.ctx || this.isMuted || !this.stationPanner) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const strikeOffsets = [0.0, 0.52];
    for (const off of strikeOffsets) {
      const t = now + off;
      const f = 587.33; // D5 vintage station bell
      for (const [mult, amp, decay] of [[1.0, 0.14, 1.65], [2.01, 0.06, 0.95], [3.04, 0.03, 0.50]]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * mult, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
        osc.connect(g);
        g.connect(this.stationPanner);
        osc.start(t);
        osc.stop(t + decay + 0.05);
      }
    }
  }

  // Delicate Japanese sea-station glass/brass wind chimes (pentatonic cluster)
  triggerStationWindChimes(startTime, warmCluster = false) {
    const ctx = this.ctx;
    if (!this.stationPanner) return;

    const pentatonic = [1046.5, 1174.66, 1318.51, 1567.98, 1760.0];
    const noteCount = (warmCluster ? 3 : 2) + Math.floor(Math.random() * 2);
    let offset = 0;

    for (let i = 0; i < noteCount; i++) {
      const t = startTime + offset;
      const baseFreq = pentatonic[Math.floor(Math.random() * pentatonic.length)];
      const amp = 0.055 + Math.random() * 0.03;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(baseFreq, t);
      g1.gain.setValueAtTime(0.0001, t);
      g1.gain.linearRampToValueAtTime(amp, t + 0.008);
      g1.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(baseFreq * 2.756, t);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(amp * 0.24, t + 0.004);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);

      osc1.connect(g1);
      g1.connect(this.stationPanner);
      osc2.connect(g2);
      g2.connect(this.stationPanner);

      osc1.start(t);
      osc1.stop(t + 1.5);
      osc2.start(t);
      osc2.stop(t + 0.46);

      offset += 0.16 + Math.random() * 0.28;
    }
  }

  // Warm stereo-delayed felt-piano bus for optional minimalist generative soundtrack
  setupPianoBus() {
    const ctx = this.ctx;
    this.pianoBus = ctx.createGain();
    this.pianoBus.gain.value = 0.62;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.78;
    this.pianoBus.connect(dryGain);
    dryGain.connect(this.masterGain);

    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.44;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 1280;
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.42;

    this.pianoBus.connect(delay);
    delay.connect(damp);
    damp.connect(fb);
    fb.connect(delay);
    damp.connect(wetGain);
    wetGain.connect(this.masterGain);
  }

  triggerPianoPhrase(startTime, timeOfDay) {
    const ctx = this.ctx;
    if (!this.pianoBus) return;

    // Harmonic scales matched to Sunset (warm D pentatonic), Twilight (dreamy Bm9), Moonlit (sparse Am/Cmaj9)
    let scale;
    if (timeOfDay < 0.38) {
      scale = [293.66, 329.63, 369.99, 440.00, 493.88, 587.33, 659.25, 739.99];
    } else if (timeOfDay < 0.72) {
      scale = [246.94, 293.66, 369.99, 440.00, 493.88, 554.37, 587.33, 659.25];
    } else {
      scale = [220.00, 329.63, 392.00, 493.88, 523.25, 659.25, 783.99];
    }

    const playNote = (freq, t, vel, decaySec) => {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(freq * 4.2, 2400), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(freq * 1.4, 340), t + decaySec * 0.65);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel, t + 0.018);
      env.gain.exponentialRampToValueAtTime(vel * 0.35, t + 0.45);
      env.gain.exponentialRampToValueAtTime(0.0001, t + decaySec);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, t);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2.0, t);
      const g2 = ctx.createGain();
      g2.gain.value = 0.16;

      osc1.connect(lp);
      osc2.connect(g2);
      g2.connect(lp);
      lp.connect(env);
      env.connect(this.pianoBus);

      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + decaySec + 0.08);
      osc2.stop(t + decaySec + 0.08);
    };

    const idx = Math.floor(Math.random() * scale.length);
    const f1 = scale[idx];
    playNote(f1, startTime, 0.085 + Math.random() * 0.025, 3.2 + Math.random() * 1.2);

    // 48% chance of a gentle companion fifth or echoing upper note
    if (Math.random() < 0.48) {
      const idx2 = (idx + 2 + Math.floor(Math.random() * 2)) % scale.length;
      const delayOff = 0.42 + Math.random() * 0.55;
      playNote(scale[idx2], startTime + delayOff, 0.055 + Math.random() * 0.02, 3.4);
    }
  }

  // Tactile prop SFX: delicate porcelain teacup clink
  playTeaClink() {
    if (!this.isStarted || !this.ctx || this.isMuted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    for (const [f, amp, dec] of [[2480, 0.055, 0.28], [4120, 0.028, 0.14]]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dec);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + dec + 0.04);
    }
  }

  // Tactile prop SFX: soft vintage paper page-turn rustle
  playPageTurn() {
    if (!this.isStarted || !this.ctx || this.isMuted || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(2800, now + 0.12);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 0.26);
    bp.Q.value = 1.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.085, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 3.0, 0.32);
  }

  // Tactile prop SFX: crisp vintage brass door latch click
  playDoorLatch() {
    if (!this.isStarted || !this.ctx || this.isMuted || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    for (const [off, f, amp] of [[0.0, 920, 0.08], [0.065, 640, 0.06]]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + off);
      osc.frequency.exponentialRampToValueAtTime(f * 0.45, now + off + 0.032);
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.linearRampToValueAtTime(amp, now + off + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.04);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + off);
      osc.stop(now + off + 0.05);
    }
  }

  // Soft resonant old-mahogany coach creak on gentle roll peaks
  triggerTimberCreak(startTime, speedNorm) {
    const ctx = this.ctx;
    if (!this.creakPanner || !this.noiseBuffer) return;

    const dur = 0.34 + Math.random() * 0.24;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    const f1 = 185 + Math.random() * 55;
    bp1.frequency.setValueAtTime(f1, startTime);
    bp1.frequency.exponentialRampToValueAtTime(f1 * 0.82, startTime + dur);
    bp1.Q.value = 9.0;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    const f2 = 420 + Math.random() * 90;
    bp2.frequency.setValueAtTime(f2, startTime);
    bp2.frequency.exponentialRampToValueAtTime(f2 * 0.86, startTime + dur);
    bp2.Q.value = 11.0;

    const env = ctx.createGain();
    const peak = (0.032 + Math.random() * 0.022) * (0.5 + 0.5 * speedNorm);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    src.connect(bp1);
    src.connect(bp2);
    bp1.connect(env);
    bp2.connect(env);
    env.connect(this.creakPanner);
    src.start(startTime, Math.random() * 3.5, dur + 0.05);
  }

  createPinkNoiseBuffer(ctx, durationSec) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  createPanner(ctx, refDist, maxDist) {
    const p = ctx.createPanner();
    p.panningModel = navigator.webdriver ? 'equalpower' : 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = 1.25;
    return p;
  }

  setPannerPos(p, x, y, z, now) {
    if (p.positionX) {
      p.positionX.setTargetAtTime(x, now, 0.05);
      p.positionY.setTargetAtTime(y, now, 0.05);
      p.positionZ.setTargetAtTime(z, now, 0.05);
    } else {
      p.setPosition(x, y, z);
    }
  }

  syncListener(camera, now) {
    const listener = this.ctx.listener;
    camera.getWorldDirection(this.tmpForward);
    this.tmpUp.copy(camera.up).applyQuaternion(camera.quaternion);

    if (listener.positionX) {
      listener.positionX.setTargetAtTime(camera.position.x, now, 0.02);
      listener.positionY.setTargetAtTime(camera.position.y, now, 0.02);
      listener.positionZ.setTargetAtTime(camera.position.z, now, 0.02);
      listener.forwardX.setTargetAtTime(this.tmpForward.x, now, 0.02);
      listener.forwardY.setTargetAtTime(this.tmpForward.y, now, 0.02);
      listener.forwardZ.setTargetAtTime(this.tmpForward.z, now, 0.02);
      listener.upX.setTargetAtTime(this.tmpUp.x, now, 0.02);
      listener.upY.setTargetAtTime(this.tmpUp.y, now, 0.02);
      listener.upZ.setTargetAtTime(this.tmpUp.z, now, 0.02);
    } else {
      listener.setPosition(camera.position.x, camera.position.y, camera.position.z);
      listener.setOrientation(
        this.tmpForward.x, this.tmpForward.y, this.tmpForward.z,
        this.tmpUp.x, this.tmpUp.y, this.tmpUp.z
      );
    }
  }
}
