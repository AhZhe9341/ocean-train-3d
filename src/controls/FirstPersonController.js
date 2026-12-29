import * as THREE from 'three';

export class FirstPersonController {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;

    // Standing first-person arrival pose (clean panoramic view out the open bay with tea table on right)
    this.playerPos = new THREE.Vector3(-0.18, 1.94, 0.95);
    this.velocity = new THREE.Vector3();
    this.yaw = -1.32;
    this.pitch = -0.04;

    // Cinematic cover hero camera pose (unobstructed sunset sea right-of-center, warm pillar/curtain framing bottom-left)
    this.isIntroActive = true;
    this._introTransitioning = false;
    this._introProgress = 0;
    this._introDuration = 1.35;
    this._coverBasePos = new THREE.Vector3(0.12, 1.84, 0.88);
    this._coverBaseYaw = -0.98;
    this._coverBasePitch = -0.015;
    this._introStartPos = this._coverBasePos.clone();
    this._introStartYaw = this._coverBaseYaw;
    this._introStartPitch = this._coverBasePitch;
    this._introMouseX = 0;
    this._introMouseY = 0;
    this._introParallaxX = 0;
    this._introParallaxY = 0;

    this.isWindowGaze = false;
    this.isSitting = false;
    this.gazeAnchorPos = new THREE.Vector3();
    this.gazeBaseYaw = -Math.PI * 0.5;
    this.gazeYawOffset = 0;
    this.gazePitch = -0.06;
    this.sitAnchorPos = new THREE.Vector3();
    this.savedStandingYaw = this.yaw;
    this.savedStandingPos = this.playerPos.clone();

    this.keys = new Set();
    this.isPointerLocked = false;
    this.pointerLockBlocked = !!navigator.webdriver;
    this.isDragging = false;
    this.touchId = null;
    this.lastMouseX = 0;
    this.lastMouseY = 0;
    this.stepCycle = 0;
    this.lastStepPhase = 0;

    this._abort = new AbortController();
    this._motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.reducedMotion = !!(this._motionQuery && this._motionQuery.matches);
    this.windowCenters = [-4.8, -2.4, 0.0, 2.4, 4.8];
    this.onStateChange = null;
    this.onFootstep = null;
    this.isInputBlocked = null;

    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._moveDir = new THREE.Vector3();
    this._zero = new THREE.Vector3();
    this._targetPos = new THREE.Vector3();
    this._state = {
      isWindowGaze: false,
      isSitting: false,
      isOnDeck: false,
      deckFactor: 0,
      windowProximity: 0,
      pitch: 0,
    };

    this.camera.rotation.order = 'YXZ';
    this.camera.position.copy(this._coverBasePos);
    this.camera.rotation.set(this._coverBasePitch, this._coverBaseYaw, 0);

    this.bindEvents();
  }

  isIntroTransitioning() {
    return this._introTransitioning;
  }

  startJourney() {
    if (!this.isIntroActive && !this._introTransitioning) return;
    this.isIntroActive = false;
    if (this.reducedMotion) {
      this._introTransitioning = false;
      this.camera.position.copy(this.playerPos);
      this.camera.rotation.set(this.pitch, this.yaw, 0);
      return;
    }
    this._introStartPos.copy(this.camera.position);
    this._introStartYaw = this.camera.rotation.y;
    this._introStartPitch = this.camera.rotation.x;
    this._introProgress = 0;
    this._introTransitioning = true;
  }

  requestLock() {
    if (navigator.webdriver || this.pointerLockBlocked || document.pointerLockElement === this.domElement) return;
    if (typeof this.domElement.requestPointerLock !== 'function') {
      this.pointerLockBlocked = true;
      return;
    }
    try {
      const lockPromise = this.domElement.requestPointerLock();
      if (lockPromise && typeof lockPromise.catch === 'function') {
        lockPromise.catch(() => { this.pointerLockBlocked = true; });
      }
    } catch {
      this.pointerLockBlocked = true;
    }
  }

  toggleWindowGaze() {
    if (this.isSitting) {
      this.isSitting = false;
      this.playerPos.copy(this.savedStandingPos);
    }
    this.isWindowGaze = !this.isWindowGaze;
    if (this.isWindowGaze) {
      this.savedStandingYaw = this.yaw;
      const onDeck = this.playerPos.z >= 7.1;

      if (onDeck) {
        const lookX = -Math.sin(this.yaw);
        const lookZ = -Math.cos(this.yaw);
        if (lookZ > 0.35 || this.playerPos.z > 9.15) {
          // Lean over rear railing facing +Z (wake & receding tracks)
          this.gazeAnchorPos.set(THREE.MathUtils.clamp(this.playerPos.x, -0.95, 0.95), 1.92, 10.22);
          this.gazeBaseYaw = Math.PI;
          this.gazeYawOffset = 0;
          this.gazePitch = -0.10;
        } else {
          const side = Math.abs(lookX) > 0.18 ? Math.sign(lookX) : (this.playerPos.x >= 0 ? 1 : -1);
          this.gazeAnchorPos.set(side * 1.06, 1.92, THREE.MathUtils.clamp(this.playerPos.z, 7.8, 9.8));
          this.gazeBaseYaw = -side * Math.PI * 0.5;
          this.gazeYawOffset = 0;
          this.gazePitch = -0.06;
        }
      } else {
        let nearestZ = this.windowCenters[0];
        let minDist = Infinity;
        for (const wz of this.windowCenters) {
          const d = Math.abs(this.playerPos.z - wz);
          if (d < minDist) { minDist = d; nearestZ = wz; }
        }
        const lookX = -Math.sin(this.yaw);
        const gazeSide = Math.abs(lookX) > 0.18 ? Math.sign(lookX) : (this.playerPos.x >= 0 ? 1 : -1);
        this.gazeAnchorPos.set(gazeSide * 0.96, 1.92, nearestZ);
        this.gazeBaseYaw = -gazeSide * Math.PI * 0.5;
        this.gazeYawOffset = gazeSide * 0.12;
        this.gazePitch = -0.05;
      }
    } else {
      this.yaw = this.savedStandingYaw;
    }
    if (this.onStateChange) this.onStateChange();
  }

  toggleSit() {
    // Only allow sitting inside the main carriage
    if (!this.isSitting && this.playerPos.z > 6.2) return;
    if (this.isWindowGaze) this.isWindowGaze = false;

    this.isSitting = !this.isSitting;
    if (this.isSitting) {
      this.savedStandingPos.copy(this.playerPos);
      this.savedStandingYaw = this.yaw;
      let nearestZ = this.windowCenters[0];
      let minDist = Infinity;
      for (const wz of this.windowCenters) {
        const d = Math.abs(this.playerPos.z - wz);
        if (d < minDist) { minDist = d; nearestZ = wz; }
      }
      const seatSide = this.playerPos.x >= 0 ? 1 : -1;
      this.sitAnchorPos.set(seatSide * 0.88, 1.56, nearestZ);
      // Face across carriage toward opposite panoramic ocean window
      this.yaw = seatSide * Math.PI * 0.5;
      this.pitch = -0.02;
    } else {
      this.playerPos.copy(this.savedStandingPos);
      this.yaw = this.savedStandingYaw;
    }
    if (this.onStateChange) this.onStateChange();
  }

  update(elapsed, dt, railClackImpulse, speedNorm, longitudinalAccel = 0.0) {
    const smooth = 1.0 - Math.exp(-dt * 4.5);
    const motionScale = this.reducedMotion ? 0.0 : 1.0;

    // 1. Live cinematic cover camera (gentle breathing drift + subtle pointer parallax)
    if (this.isIntroActive) {
      const pSmooth = 1.0 - Math.exp(-dt * 3.2);
      this._introParallaxX = THREE.MathUtils.lerp(this._introParallaxX, this._introMouseX, pSmooth);
      this._introParallaxY = THREE.MathUtils.lerp(this._introParallaxY, this._introMouseY, pSmooth);

      const driftX = Math.sin(elapsed * 0.24) * 0.014 * motionScale;
      const driftY = (Math.sin(elapsed * 0.38) * 0.014 + Math.sin(elapsed * 2.1) * 0.0025 * speedNorm - railClackImpulse * 0.004) * motionScale;
      const driftZ = Math.cos(elapsed * 0.20) * 0.036 * motionScale;

      this._targetPos.set(
        this._coverBasePos.x + driftX,
        this._coverBasePos.y + driftY,
        this._coverBasePos.z + driftZ
      );
      this.camera.position.lerp(this._targetPos, 1.0 - Math.exp(-dt * 5.0));

      const targetYaw = this._coverBaseYaw + (Math.sin(elapsed * 0.18) * 0.018 - this._introParallaxX * 0.026) * motionScale;
      const targetPitch = this._coverBasePitch + (Math.cos(elapsed * 0.26) * 0.008 - this._introParallaxY * 0.012) * motionScale;
      this.camera.rotation.x = THREE.MathUtils.lerp(this.camera.rotation.x, targetPitch, 1.0 - Math.exp(-dt * 6.0));
      this.camera.rotation.y = this.lerpAngle(this.camera.rotation.y, targetYaw, 1.0 - Math.exp(-dt * 6.0));
      this.camera.rotation.z = THREE.MathUtils.lerp(
        this.camera.rotation.z,
        Math.sin(elapsed * 1.25) * 0.0032 * speedNorm * motionScale,
        0.1
      );

      this._state.isWindowGaze = false;
      this._state.isSitting = false;
      this._state.isOnDeck = false;
      this._state.deckFactor = 0;
      this._state.windowProximity = 0.2;
      this._state.pitch = this.camera.rotation.x;
      return this._state;
    }

    // 2. Seamless one-take 1.35s cubic glide from hero cover shot into standing corridor pose
    if (this._introTransitioning) {
      this._introProgress = Math.min(1.0, this._introProgress + dt / this._introDuration);
      const t = this._introProgress;
      const ease = t < 0.5 ? 4.0 * t * t * t : 1.0 - Math.pow(-2.0 * t + 2.0, 3) * 0.5;
      const trainSwayY = (Math.sin(elapsed * 2.4) * 0.004 * speedNorm - railClackImpulse * 0.006) * motionScale;

      this._targetPos.set(this.playerPos.x, 1.94 + trainSwayY, this.playerPos.z);
      this.camera.position.lerpVectors(this._introStartPos, this._targetPos, ease);
      this.camera.rotation.x = THREE.MathUtils.lerp(this._introStartPitch, this.pitch, ease);
      this.camera.rotation.y = this.lerpAngle(this._introStartYaw, this.yaw, ease);
      this.camera.rotation.z = THREE.MathUtils.lerp(
        this.camera.rotation.z,
        Math.sin(elapsed * 1.35) * 0.0042 * speedNorm * motionScale,
        0.1
      );
      if (this._introProgress >= 1.0) this._introTransitioning = false;

      this._state.isWindowGaze = false;
      this._state.isSitting = false;
      this._state.isOnDeck = false;
      this._state.deckFactor = 0;
      this._state.windowProximity = THREE.MathUtils.clamp(Math.abs(this.camera.position.x) / 0.66, 0, 1);
      this._state.pitch = this.camera.rotation.x;
      return this._state;
    }

    // Moving with WASD while seated automatically stands up
    if (this.isSitting && (
      this.keys.has('KeyW') || this.keys.has('KeyS') || this.keys.has('KeyA') || this.keys.has('KeyD') ||
      this.keys.has('ArrowUp') || this.keys.has('ArrowDown') || this.keys.has('ArrowLeft') || this.keys.has('ArrowRight')
    )) {
      this.toggleSit();
    }

    if (!this.isWindowGaze && !this.isSitting) {
      this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this._moveDir.set(0, 0, 0);

      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this._moveDir.add(this._forward);
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this._moveDir.sub(this._forward);
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this._moveDir.add(this._right);
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this._moveDir.sub(this._right);

      const walkSpeed = this.keys.has('ShiftLeft') ? 2.4 : 1.60;
      if (this._moveDir.lengthSq() > 0) {
        this._moveDir.normalize().multiplyScalar(walkSpeed);
        this.velocity.lerp(this._moveDir, 1.0 - Math.exp(-dt * 10.0));
      } else {
        this.velocity.lerp(this._zero, 1.0 - Math.exp(-dt * 9.0));
      }

      this.playerPos.addScaledVector(this.velocity, dt);
      this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, -5.55, 10.12);

      // Corridor collision: Main carriage (±0.52m) -> Rear open doorway (±0.38m) -> Open-air balcony (±1.02m)
      let xLimit = 0.52;
      if (this.playerPos.z > 6.65 && this.playerPos.z < 7.35) xLimit = 0.38;
      else if (this.playerPos.z >= 7.35) xLimit = 1.02;
      this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, -xLimit, xLimit);

      const speedMag = this.velocity.length();
      if (speedMag > 0.12) {
        this.stepCycle += dt * (4.4 + speedMag * 2.1);
        const curHalfStep = Math.floor(this.stepCycle / Math.PI);
        if (curHalfStep !== this.lastStepPhase) {
          this.lastStepPhase = curHalfStep;
          if (this.onFootstep) this.onFootstep(this.playerPos.z >= 7.0);
        }
      }

      const headBobY = Math.sin(this.stepCycle * 2.0) * 0.017 * Math.min(speedMag, 1.0) * motionScale;
      const headBobX = Math.cos(this.stepCycle) * 0.007 * Math.min(speedMag, 1.0) * motionScale;
      const trainSwayY = (Math.sin(elapsed * 2.4) * 0.004 * speedNorm - railClackImpulse * 0.007) * motionScale;
      const inertiaZ = longitudinalAccel * 0.032 * motionScale;
      const inertiaPitch = longitudinalAccel * 0.014 * Math.cos(this.yaw) * motionScale;

      this._targetPos.set(
        this.playerPos.x + headBobX,
        1.94 + headBobY + trainSwayY,
        this.playerPos.z + inertiaZ
      );

      this.camera.position.lerp(this._targetPos, 1.0 - Math.exp(-dt * 12.0));
      this.camera.rotation.x = THREE.MathUtils.lerp(this.camera.rotation.x, this.pitch + inertiaPitch, 1.0 - Math.exp(-dt * 16.0));
      this.camera.rotation.y = this.lerpAngle(this.camera.rotation.y, this.yaw, 1.0 - Math.exp(-dt * 16.0));
      this.camera.rotation.z = THREE.MathUtils.lerp(
        this.camera.rotation.z,
        Math.sin(elapsed * 1.35) * 0.0042 * speedNorm * motionScale,
        0.1
      );
    } else if (this.isSitting) {
      this._targetPos.copy(this.sitAnchorPos);
      this._targetPos.y += (Math.sin(elapsed * 2.1) * 0.003 * speedNorm - railClackImpulse * 0.005) * motionScale;
      this._targetPos.z += longitudinalAccel * 0.020 * motionScale;
      this.camera.position.lerp(this._targetPos, smooth);
      this.camera.rotation.x = THREE.MathUtils.lerp(this.camera.rotation.x, this.pitch + longitudinalAccel * 0.010 * Math.cos(this.yaw) * motionScale, 1.0 - Math.exp(-dt * 14.0));
      this.camera.rotation.y = this.lerpAngle(this.camera.rotation.y, this.yaw, 1.0 - Math.exp(-dt * 14.0));
      this.camera.rotation.z = THREE.MathUtils.lerp(
        this.camera.rotation.z,
        Math.sin(elapsed * 1.3) * 0.003 * speedNorm * motionScale,
        0.1
      );
    } else {
      this._targetPos.copy(this.gazeAnchorPos);
      this._targetPos.y += (Math.sin(elapsed * 2.1) * 0.003 * speedNorm - railClackImpulse * 0.005) * motionScale;
      this.camera.position.lerp(this._targetPos, smooth);
      const targetYaw = this.gazeBaseYaw + this.gazeYawOffset;
      this.camera.rotation.x = THREE.MathUtils.lerp(this.camera.rotation.x, this.gazePitch, smooth * 1.6);
      this.camera.rotation.y = this.lerpAngle(this.camera.rotation.y, targetYaw, smooth * 1.6);
      this.camera.rotation.z = THREE.MathUtils.lerp(
        this.camera.rotation.z,
        Math.sin(elapsed * 1.2) * 0.003 * speedNorm * motionScale,
        0.1
      );
    }

    const deckFactor = THREE.MathUtils.smoothstep(this.camera.position.z, 6.6, 7.6);
    this._state.isWindowGaze = this.isWindowGaze;
    this._state.isSitting = this.isSitting;
    this._state.isOnDeck = this.camera.position.z >= 7.0;
    this._state.deckFactor = deckFactor;
    this._state.windowProximity = Math.max(
      THREE.MathUtils.clamp(Math.abs(this.camera.position.x) / 0.66, 0, 1),
      deckFactor
    );
    this._state.pitch = this.camera.rotation.x;
    return this._state;
  }

  lerpAngle(a, b, t) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  applyLookDelta(dx, dy) {
    const sens = 0.0021;
    if (!this.isWindowGaze) {
      this.yaw -= dx * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -Math.PI * 0.38, Math.PI * 0.38);
    } else {
      this.gazeYawOffset = THREE.MathUtils.clamp(this.gazeYawOffset - dx * sens * 0.85, -0.88, 0.88);
      this.gazePitch = THREE.MathUtils.clamp(this.gazePitch - dy * sens * 0.85, -0.58, 0.48);
    }
  }

  bindEvents() {
    const sig = { signal: this._abort.signal };
    const passiveSig = { passive: true, signal: this._abort.signal };

    if (this._motionQuery && this._motionQuery.addEventListener) {
      this._motionQuery.addEventListener('change', (e) => {
        this.reducedMotion = e.matches;
      }, sig);
    }

    const clearInput = () => {
      this.keys.clear();
      this.isDragging = false;
    };
    window.addEventListener('keydown', (e) => {
      if (this.isInputBlocked && this.isInputBlocked()) return;
      this.keys.add(e.code);
      if (e.code === 'KeyE' && !e.repeat) this.toggleWindowGaze();
      if (e.code === 'KeyC' && !e.repeat) this.toggleSit();
    }, sig);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), sig);
    window.addEventListener('blur', clearInput, sig);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearInput();
    }, sig);

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.domElement;
    }, sig);

    this.domElement.addEventListener('mousedown', (e) => {
      if (this.isInputBlocked && this.isInputBlocked()) return;
      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }, sig);
    window.addEventListener('mouseup', () => (this.isDragging = false), sig);

    window.addEventListener('mousemove', (e) => {
      if (this.isIntroActive) {
        this._introMouseX = (e.clientX / Math.max(window.innerWidth, 1)) * 2.0 - 1.0;
        this._introMouseY = (e.clientY / Math.max(window.innerHeight, 1)) * 2.0 - 1.0;
        return;
      }
      if (this._introTransitioning || (this.isInputBlocked && this.isInputBlocked())) return;
      if (this.isPointerLocked) {
        this.applyLookDelta(e.movementX, e.movementY);
      } else if (this.isDragging) {
        const dx = e.clientX - this.lastMouseX;
        const dy = e.clientY - this.lastMouseY;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.applyLookDelta(dx * 1.3, dy * 1.3);
      }
    }, sig);

    for (const b of document.querySelectorAll('#touch-pad button')) {
      const stop = () => this.keys.delete(b.dataset.key);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.keys.add(b.dataset.key);
      }, sig);
      for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, stop, sig);
    }

    const lookTouch = (list) => Array.from(list).find((t) => t.identifier === this.touchId);
    this.domElement.addEventListener('touchstart', (e) => {
      if (this.isInputBlocked && this.isInputBlocked()) return;
      if (!this.isDragging) {
        const t = e.changedTouches[0];
        this.touchId = t.identifier;
        this.isDragging = true;
        this.lastMouseX = t.clientX;
        this.lastMouseY = t.clientY;
      }
    }, passiveSig);
    const endLook = (e) => { if (lookTouch(e.changedTouches)) this.isDragging = false; };
    window.addEventListener('touchend', endLook, sig);
    window.addEventListener('touchcancel', endLook, sig);
    window.addEventListener('touchmove', (e) => {
      const t = lookTouch(e.touches);
      if (this.isDragging && t) {
        const dx = t.clientX - this.lastMouseX;
        const dy = t.clientY - this.lastMouseY;
        this.lastMouseX = t.clientX;
        this.lastMouseY = t.clientY;
        this.applyLookDelta(dx * 1.5, dy * 1.5);
      }
    }, passiveSig);
  }

  dispose() {
    this._abort.abort();
    this.keys.clear();
    if (document.pointerLockElement === this.domElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }
}
