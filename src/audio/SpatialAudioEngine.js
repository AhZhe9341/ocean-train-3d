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
    this.deckWindGain = null;
    this.noiseBuffer = null;

    this.isMuted = false;
    this.isStarted = false;
    this.distanceAccum = 0;
    this.railSegmentLength = 25.0;
    this.clackImpulse = 0;
    this.nextRainDropTime = 0;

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

    this.isStarted = true;
    this.nextRainDropTime = this.ctx.currentTime + 0.35;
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

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.ctx && this.masterGain) {
      const target = this.isMuted ? 0.0001 : 0.85;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.14);
    }
    return this.isMuted;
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

  update(camera, elapsed, dt, trainSpeed, speedNorm, windowProximity, deckFactor) {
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

    // Undercarriage rumble smoothly fades to silence when stopped at sea
    this.rumbleGain.gain.setTargetAtTime(0.015 + 0.38 * speedNorm, now, 0.25);

    // Open-air rear deck sea breeze
    this.deckWindGain.gain.setTargetAtTime(deckFactor * (0.04 + 0.14 * speedNorm), now, 0.2);

    if (!this.isMuted && deckFactor < 0.5 && now >= this.nextRainDropTime) {
      this.triggerGlassDroplet(now, windowProximity);
      this.nextRainDropTime = now + 0.14 + Math.random() * 0.32;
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

    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.04;
    src.connect(bp);
    bp.connect(hissGain);
    hissGain.connect(this.rainPanner);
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

  triggerGlassDroplet(startTime, windowProximity) {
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

    const amp = (0.020 + Math.random() * 0.028) * (0.65 + windowProximity * 0.65);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(amp, startTime + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.028);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.rainPanner);
    osc.start(startTime);
    osc.stop(startTime + 0.035);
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
