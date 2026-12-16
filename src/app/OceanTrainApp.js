import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { WATER_VERT, WATER_FRAG, TRACK_FRAG } from '../shaders/ocean.js';
import { SKY_VERT, SKY_FRAG } from '../shaders/sky.js';
import { CarriageInterior } from '../scene/CarriageInterior.js';
import { SeaLandmarks } from '../scene/SeaLandmarks.js';
import {
  detectSafeHDRType,
  detectGPUName,
  CinematicPipeline,
} from '../render/CinematicPipeline.js';
import { FirstPersonController } from '../controls/FirstPersonController.js';
import { SpatialAudioEngine } from '../audio/SpatialAudioEngine.js';

export class OceanTrainApp {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.skyScene = new THREE.Scene();
    this.clock = new THREE.Clock();

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.gpuName = detectGPUName(this.renderer);
    const isIntegratedGPU = /intel|uhd|iris|hd graphics|swiftshader|llvmpipe/i.test(this.gpuName);
    this.qualityIndex = isIntegratedGPU ? 1 : 0;
    this.quality = CONFIG.qualityPresets[this.qualityIndex];

    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.dprCap));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.autoUpdate = false;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 1200);
    this.refCamera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 1200);

    // Reflection projection bias matrix (NDC [-1,1] -> UV [0,1])
    this.refBiasMatrix = new THREE.Matrix4().set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.refMatrix = new THREE.Matrix4();
    this.refClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02);

    this.timeOfDay = CONFIG.timePresets.sunset;
    this.timeDir = 1;
    this.lastEnvTimeOfDay = -1.0;
    this._envUpdateStep = -1; // -1 idle, 0..5 render 1 cubemap face/frame, 6 commit PMREM
    this._shadowNeedsInit = true;
    this._poleShadowActive = false;
    this._lastShadowLightDir = new THREE.Vector3();
    this._landmarkAudioPos = { lighthouseX: 74.0, lighthouseZ: -140.0, stationX: -28.0, stationZ: -240.0 };
    this.autoTimeFlow = true;

    this.speedIndex = 0;
    this.currentSpeed = CONFIG.speeds[0].mps;
    this.targetSpeed = CONFIG.speeds[0].mps;
    this.distance = 0.0;

    this.isMuted = false;
    this.showTelemetry = false;
    this.photoMode = false;
    this.lastPhaseIndex = -1;
    this._lastHintText = null;
    this._lastStatusText = '';
    this._rafId = 0;
    this._isPageHidden = false;
    this._lockHintUntil = 0;
    this.fpsFrames = 0;
    this.lastFpsUpdate = performance.now();
    this._lastFrameTime = performance.now();
    this._frameMsBuf = new Float32Array(120);
    this._frameMsSorted = new Float32Array(120);
    this._frameMsCursor = 0;
    this._frameMsCount = 0;
    this._prevClearColor = new THREE.Color();

    this._sunDir = new THREE.Vector3();
    this._waterLightDir = new THREE.Vector3();
    this._moonDir = new THREE.Vector3(0.76, 0.24, -0.60).normalize();
    this._sunsetCol = new THREE.Color('#ff9d5c');
    this._twilightCol = new THREE.Color('#d46ca6');
    this._moonCol = new THREE.Color('#86aee8');
    this._activeKeyColor = new THREE.Color();
    this._horizonSunset = new THREE.Color('#eb8c68');
    this._horizonTwilight = new THREE.Color('#6a4582');
    this._horizonMoon = new THREE.Color('#131b30');
    this._horizonCol = new THREE.Color();
    this._zenithSunset = new THREE.Color('#2c3c6c');
    this._zenithMoon = new THREE.Color('#090e1e');
    this._ambientNight = new THREE.Color('#0c1224');
    this._zenithCol = new THREE.Color();
    this._lightingOut = { activeKeyColor: this._activeKeyColor, elev: 0.1 };
    this._camForward = new THREE.Vector3();
    this._refTarget = new THREE.Vector3();

    const hdrInfo = detectSafeHDRType(this.renderer);
    this.hdrType = hdrInfo.type;

    // 1. Offscreen Planar Mirror Reflection RT (reflects train, poles, cables, lighthouse, sea station & sky!)
    const pRefW = Math.max(1, Math.floor(window.innerWidth * this.quality.reflectionScale));
    const pRefH = Math.max(1, Math.floor(window.innerHeight * this.quality.reflectionScale));
    this.planarRefRT = new THREE.WebGLRenderTarget(pRefW, pRefH, {
      type: this.hdrType,
      samples: 0,
    });
    this.planarRefLabel = `${pRefW}×${pRefH}`;

    // 2. Offscreen Seabed Refraction RT (with DepthTexture)
    const refW = Math.max(1, Math.floor(window.innerWidth * this.quality.refractionScale));
    const refH = Math.max(1, Math.floor(window.innerHeight * this.quality.refractionScale));
    this.refractionRT = new THREE.WebGLRenderTarget(refW, refH, {
      type: this.hdrType,
      samples: 0,
      depthTexture: new THREE.DepthTexture(refW, refH, THREE.UnsignedIntType),
    });
    this.refractionRT.depthTexture.format = THREE.DepthFormat;

    // 3. 128x128 Environment Cubemap & PMREM for interior IBL + water edge fallback
    this.envCubeRT = new THREE.WebGLCubeRenderTarget(CONFIG.rendering.envCubeSize, {
      type: this.hdrType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.envCubeCamera = new THREE.CubeCamera(0.1, 1000, this.envCubeRT);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.currentPmremRT = null;

    // 4. Sky Dome (renderOrder = 10 for hardware Early-Z culling behind carriage & ocean!)
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uTimeOfDay: { value: this.timeOfDay },
        uSunDir: { value: new THREE.Vector3(0.88, 0.095, -0.46).normalize() },
        uMoonDir: { value: this._moonDir.clone() },
        uCloudCoverage: { value: 0.54 },
        uCloudSteps: { value: this.quality.cloudSteps },
        uIsEnvPass: { value: 0.0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 24), this.skyMat);
    this.skyMesh.renderOrder = 10;
    this.scene.add(this.skyMesh);
    this.skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(500, 20, 14), this.skyMat));

    // 5. Seabed with Natural Coastal Bathymetry (shallow -0.30m trackbed sloping gently to -3.2m deeper sea)
    this.trackMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDistance: { value: 0 },
        uTimeOfDay: { value: this.timeOfDay },
        uWaterLightDir: { value: new THREE.Vector3(0.88, 0.12, -0.46).normalize() },
        uSunColor: { value: new THREE.Color('#ffaa66') },
        uAmbientColor: { value: new THREE.Color('#3b465c') },
      },
      vertexShader: `
        varying vec3 vWorldPos; varying vec3 vNormal;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: TRACK_FRAG,
    });
    const seabedGeo = new THREE.PlaneGeometry(520, 520, 48, 8);
    seabedGeo.rotateX(-Math.PI / 2);
    const sbPos = seabedGeo.attributes.position;
    for (let i = 0; i < sbPos.count; i++) {
      const x = sbPos.getX(i);
      const distFromTrack = Math.max(0, Math.min(Math.abs(x), Math.abs(x - 3.6)) - 4.8);
      const depthDrop = THREE.MathUtils.smoothstep(distFromTrack, 0.0, 18.0) * 2.9;
      sbPos.setY(i, -0.30 - depthDrop);
    }
    seabedGeo.computeVertexNormals();
    this.seabedMesh = new THREE.Mesh(seabedGeo, this.trackMat);
    this.scene.add(this.seabedMesh);

    // 6. Adaptive-Density Ocean Mesh (high resolution near train, smooth expansion toward horizon)
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDistance: { value: 0 },
        uSpeedNorm: { value: 1.0 },
        uRefMatrix: { value: this.refMatrix },
        uCameraNear: { value: this.camera.near },
        uCameraFar: { value: this.camera.far },
        uWaterLightDir: { value: new THREE.Vector3(0.88, 0.12, -0.46).normalize() },
        uSunColor: { value: new THREE.Color('#ffb578') },
        uSkyHorizonColor: { value: new THREE.Color('#e88a68') },
        uSkyZenithColor: { value: new THREE.Color('#2c3c6c') },
        uPlanarRefMap: { value: this.planarRefRT.texture },
        uRefractionMap: { value: this.refractionRT.texture },
        uSceneDepthMap: { value: this.refractionRT.depthTexture },
        uEnvMap: { value: this.envCubeRT.texture },
        uLighthousePos: { value: new THREE.Vector2(74.0, -140.0) },
        uStationPos: { value: new THREE.Vector2(-28.0, -240.0) },
        uPoleOffsetZ: { value: 0.0 },
      },
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
    });
    this._waterSegments = this.quality.waterSegments;
    this.waterMesh = new THREE.Mesh(this.buildWaterGeometry(this._waterSegments), this.waterMat);
    this.waterMesh.rotation.x = -Math.PI / 2;
    this.waterMesh.position.y = 0.0;
    this.scene.add(this.waterMesh);

    // 7. Multi-Car Carriage & Recycled Sea Landmarks
    this.carriage = new CarriageInterior();
    this.scene.add(this.carriage.group);

    this.landmarks = new SeaLandmarks();
    this.scene.add(this.landmarks.group);

    // 8. Lighting (2048px Directional Sun + Hemisphere + 2 Wide Warm Interior Pendant Lights)
    this.sunLight = new THREE.DirectionalLight('#ffb068', 3.4);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.quality.shadowSize, this.quality.shadowSize);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 42;
    const d = 10.5;
    Object.assign(this.sunLight.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight('#f29f85', '#1b263b', 0.65);
    this.scene.add(this.hemiLight);

    this.lampLights = [];
    for (const z of [-2.8, 2.8]) {
      const lamp = new THREE.PointLight('#ffaa58', 2.8, 10.5, 1.65);
      lamp.position.set(0, 2.68, z);
      this.scene.add(lamp);
      this.lampLights.push(lamp);
    }

    // 9. Post-Processing, Controller & Audio
    this.pipeline = new CinematicPipeline(
      this.renderer,
      this.scene,
      this.carriage.glassScene,
      this.carriage.windowGlassMat,
      this.camera,
      this.quality
    );
    this.fpsController = new FirstPersonController(this.camera, this.renderer.domElement);
    this.audioEngine = new SpatialAudioEngine();
    this.fpsController.onFootstep = (onDeck) => this.audioEngine.playFootstep(onDeck);
    this.fpsController.onStateChange = () => this.updateHUDButtons();
    this.fpsController.isInputBlocked = () => this.isOverlayActive();

    this.syncTimeOfDayLighting(0);
    this.updateEnvironmentReflection();

    this.setupUI();
    this.bindEvents();
    this.animate();
  }

  buildWaterGeometry(segs) {
    const waterGeo = new THREE.PlaneGeometry(600, 600, segs, segs);
    const wp = waterGeo.attributes.position;
    const warp = (v) => { const t = v / 300; return 48 * t + 252 * t * t * t; };
    for (let i = 0; i < wp.count; i++) wp.setXY(i, warp(wp.getX(i)), warp(wp.getY(i)));
    return waterGeo;
  }

  captureEnvironmentCubemap() {
    this._envUpdateStep = -1;
    this.skyMat.uniforms.uIsEnvPass.value = 1.0;
    this.envCubeCamera.update(this.renderer, this.skyScene);
    this.skyMat.uniforms.uIsEnvPass.value = 0.0;
    this.lastEnvTimeOfDay = this.timeOfDay;
  }

  stepEnvironmentCubemapFace(faceIdx) {
    const prevTarget = this.renderer.getRenderTarget();
    const prevShadow = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.enabled = false;
    this.envCubeCamera.updateMatrixWorld();
    this.envCubeRT.texture.generateMipmaps = (faceIdx === 5);
    this.skyMat.uniforms.uIsEnvPass.value = 1.0;
    this.renderer.setRenderTarget(this.envCubeRT, faceIdx);
    this.renderer.render(this.skyScene, this.envCubeCamera.children[faceIdx]);
    this.skyMat.uniforms.uIsEnvPass.value = 0.0;
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.shadowMap.enabled = prevShadow;
  }

  commitEnvironmentPMREM() {
    const nextPmremRT = this.pmrem.fromCubemap(this.envCubeRT.texture);
    if (this.currentPmremRT) this.currentPmremRT.dispose();
    this.currentPmremRT = nextPmremRT;
    this.scene.environment = nextPmremRT.texture;
    this.lastEnvTimeOfDay = this.timeOfDay;
    this._envUpdateStep = -1;
  }

  updateEnvironmentReflection(staggered = false) {
    if (staggered) {
      if (this._envUpdateStep < 0) this._envUpdateStep = 0;
    } else {
      this.captureEnvironmentCubemap();
      this.commitEnvironmentPMREM();
    }
  }

  setTimePreset(val) {
    this.timeOfDay = val;
    this.syncTimeOfDayLighting(this.clock.getElapsedTime());
    this.updateEnvironmentReflection();
    this.updateHUDButtons();
  }

  cycleSpeed(step = 1) {
    this.speedIndex = (this.speedIndex + step + CONFIG.speeds.length) % CONFIG.speeds.length;
    this.targetSpeed = CONFIG.speeds[this.speedIndex].mps;
    this.updateHUDButtons();
  }

  toggleQuality() {
    this.qualityIndex = (this.qualityIndex + 1) % CONFIG.qualityPresets.length;
    this.quality = CONFIG.qualityPresets[this.qualityIndex];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.dprCap));
    this.skyMat.uniforms.uCloudSteps.value = this.quality.cloudSteps;
    this.carriage.dustMat.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();

    if (this.quality.waterSegments !== this._waterSegments) {
      this._waterSegments = this.quality.waterSegments;
      const oldGeo = this.waterMesh.geometry;
      this.waterMesh.geometry = this.buildWaterGeometry(this._waterSegments);
      oldGeo.dispose();
    }

    this.sunLight.shadow.mapSize.set(this.quality.shadowSize, this.quality.shadowSize);
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;

    this.handleResize();
    this.updateHUDButtons();
  }

  isOverlayActive() {
    return !!(this.elOverlay && this.elOverlay.isConnected && this.elOverlay.dataset.entered !== '1');
  }

  togglePhotoMode() {
    this.photoMode = !this.photoMode;
    for (const id of ['hud-bar', 'gaze-hint', 'telemetry-panel', 'touch-pad']) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('photo-hidden', this.photoMode);
    }
    this.updateHUDButtons();
  }

  toggleAudio() {
    this.isMuted = this.audioEngine.toggleMute();
    if (!this.isMuted && !this.elOverlay.isConnected) {
      this.audioEngine.initAndStart().catch((err) => console.warn('Audio toggle skipped:', err));
    }
    this.updateHUDButtons();
  }

  toggleTelemetry() {
    this.showTelemetry = !this.showTelemetry;
    this.elTelemetry.classList.toggle('hidden', !this.showTelemetry);
    this.updateHUDButtons();
  }

  setBtnActive(btn, isActive) {
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  }

  updateHUDButtons() {
    const f = this.fpsController;
    this.setBtnActive(this.btnSunset, this.timeOfDay < 0.35);
    this.setBtnActive(this.btnTwilight, this.timeOfDay >= 0.35 && this.timeOfDay < 0.72);
    this.setBtnActive(this.btnMoonlit, this.timeOfDay >= 0.72);
    this.setBtnActive(this.btnGaze, f.isWindowGaze);
    this.setBtnActive(this.btnSit, f.isSitting);
    const sp = CONFIG.speeds[this.speedIndex];
    this.btnSpeed.textContent = `[Q/R] ${sp.label}`;
    this.setBtnActive(this.btnSpeed, sp.mps > 0);
    this.setBtnActive(this.btnFlow, this.autoTimeFlow);
    this.setBtnActive(this.btnMute, !this.isMuted);
    this.btnMute.textContent = this.isMuted ? '[M] 已静音' : '[M] 空间声场';
    this.btnQuality.textContent = `[G] ${this.quality.shortLabel}`;
    this.setBtnActive(this.btnPhoto, this.photoMode);
    this.setBtnActive(this.btnPerf, this.showTelemetry);
    this.elTelQuality.textContent = this.quality.label;
  }

  syncTimeOfDayLighting(elapsed) {
    const tod = this.timeOfDay;
    const elev = tod < 0.5
      ? THREE.MathUtils.lerp(0.135, 0.008, tod * 2.0)
      : THREE.MathUtils.lerp(0.008, -0.26, (tod - 0.5) * 2.0);
    const azim = -0.45;
    this._sunDir.set(Math.cos(elev) * Math.cos(azim), Math.sin(elev), Math.cos(elev) * Math.sin(azim)).normalize();
    const nightMask = THREE.MathUtils.smoothstep(tod, 0.56, 0.92);

    if (tod < 0.5) {
      const t = tod * 2.0;
      this._activeKeyColor.copy(this._sunsetCol).lerp(this._twilightCol, t);
      this._horizonCol.copy(this._horizonSunset).lerp(this._horizonTwilight, t);
    } else {
      const t = (tod - 0.5) * 2.0;
      this._activeKeyColor.copy(this._twilightCol).lerp(this._moonCol, t);
      this._horizonCol.copy(this._horizonTwilight).lerp(this._horizonMoon, t);
    }
    this._zenithCol.copy(this._zenithSunset).lerp(this._zenithMoon, nightMask);

    // 水面/海底光源：日落 → 暮光 → 月光平滑过渡，且始终保持在海平线之上
    this._waterLightDir.copy(this._sunDir).lerp(this._moonDir, nightMask);
    this._waterLightDir.y = Math.max(this._waterLightDir.y, 0.05);
    this._waterLightDir.normalize();

    const su = this.skyMat.uniforms;
    su.uTime.value = elapsed;
    su.uTimeOfDay.value = tod;
    su.uSunDir.value.copy(this._sunDir);

    this.sunLight.position.copy(this._waterLightDir).multiplyScalar(18);
    this.sunLight.color.copy(this._activeKeyColor);
    this.sunLight.intensity = THREE.MathUtils.lerp(3.5, 0.95, tod);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.68, 0.34, nightMask);
    const lampBoost = THREE.MathUtils.lerp(1.6, 4.2, tod);
    for (const l of this.lampLights) l.intensity = lampBoost;

    const wu = this.waterMat.uniforms;
    wu.uTime.value = elapsed;
    wu.uWaterLightDir.value.copy(this._waterLightDir);
    wu.uSunColor.value.copy(this._activeKeyColor);
    wu.uSkyHorizonColor.value.copy(this._horizonCol);
    wu.uSkyZenithColor.value.copy(this._zenithCol);

    const tu = this.trackMat.uniforms;
    tu.uTime.value = elapsed;
    tu.uTimeOfDay.value = tod;
    tu.uWaterLightDir.value.copy(this._waterLightDir);
    tu.uSunColor.value.copy(this._activeKeyColor);
    tu.uAmbientColor.value.set('#3b465c').lerp(this._ambientNight, nightMask);

    this._lightingOut.elev = elev;
    this._lightingOut.nightMask = nightMask;
    return this._lightingOut;
  }

  setupUI() {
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
    this.elTelHdr.textContent = this.pipeline.hdrLabel;
    $('tel-gpu').textContent = this.gpuName;
    this.elTelRef.textContent = this.planarRefLabel;

    this.btnSunset = $('btn-sunset');
    this.btnTwilight = $('btn-twilight');
    this.btnMoonlit = $('btn-moonlit');
    this.btnGaze = $('btn-gaze');
    this.btnSit = $('btn-sit');
    this.btnSpeed = $('btn-speed');
    this.btnFlow = $('btn-flow');
    this.btnMute = $('btn-mute');
    this.btnQuality = $('btn-quality');
    this.btnPhoto = $('btn-photo');
    this.btnPerf = $('btn-perf');

    const enterCarriage = async () => {
      if (!this.elOverlay || this.elOverlay.dataset.entered === '1') return;
      this.elOverlay.dataset.entered = '1';
      this.fpsController.requestLock();
      this.elOverlay.style.opacity = '0';
      setTimeout(() => this.elOverlay.remove(), 850);
      try {
        await this.audioEngine.initAndStart();
      } catch (err) {
        console.warn('Audio initialization skipped:', err);
      }
    };
    this.elOverlay.addEventListener('click', enterCarriage);
    this.elEntryBtn.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        enterCarriage();
      }
    });

    this.btnSunset.addEventListener('click', () => this.setTimePreset(CONFIG.timePresets.sunset));
    this.btnTwilight.addEventListener('click', () => this.setTimePreset(CONFIG.timePresets.twilight));
    this.btnMoonlit.addEventListener('click', () => this.setTimePreset(CONFIG.timePresets.moonlit));
    this.btnGaze.addEventListener('click', () => this.fpsController.toggleWindowGaze());
    this.btnSit.addEventListener('click', () => this.fpsController.toggleSit());
    this.btnSpeed.addEventListener('click', () => this.cycleSpeed(1));
    this.btnFlow.addEventListener('click', () => { this.autoTimeFlow = !this.autoTimeFlow; this.updateHUDButtons(); });
    this.btnMute.addEventListener('click', () => this.toggleAudio());
    this.btnQuality.addEventListener('click', () => this.toggleQuality());
    this.btnPhoto.addEventListener('click', () => this.togglePhotoMode());
    this.btnPerf.addEventListener('click', () => this.toggleTelemetry());
    this.updateHUDButtons();
  }

  bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat || this.isOverlayActive()) return;
      if (e.code === 'Digit1') this.setTimePreset(CONFIG.timePresets.sunset);
      else if (e.code === 'Digit2') this.setTimePreset(CONFIG.timePresets.twilight);
      else if (e.code === 'Digit3') this.setTimePreset(CONFIG.timePresets.moonlit);
      else if (e.code === 'KeyQ') this.cycleSpeed(1);
      else if (e.code === 'KeyR') this.cycleSpeed(-1);
      else if (e.code === 'KeyG') this.toggleQuality();
      else if (e.code === 'KeyM') this.toggleAudio();
      else if (e.code === 'KeyH') this.togglePhotoMode();
      else if (e.code === 'KeyP') this.toggleTelemetry();
      else if (e.code === 'Space') {
        e.preventDefault();
        this.autoTimeFlow = !this.autoTimeFlow;
        this.updateHUDButtons();
      }
    });

    document.addEventListener('visibilitychange', () => {
      this._isPageHidden = document.hidden;
      if (document.hidden) {
        this.audioEngine.suspend();
        if (this._rafId) {
          cancelAnimationFrame(this._rafId);
          this._rafId = 0;
        }
      } else {
        this.audioEngine.resume();
        this.clock.getDelta();
        this._lastFrameTime = performance.now();
        this.fpsFrames = 0;
        this.lastFpsUpdate = this._lastFrameTime;
        if (!this._rafId) this._rafId = requestAnimationFrame(this.animate);
      }
    });

    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.renderer.domElement) {
        this._lockHintUntil = performance.now() + 3400;
      } else {
        this._lockHintUntil = 0;
      }
    });

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      if (this.elTelHealth) {
        this.elTelHealth.textContent = 'CONTEXT LOST';
        this.elTelHealth.className = 'tel-warn';
      }
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      if (this.elTelHealth) {
        this.elTelHealth.textContent = 'OK';
        this.elTelHealth.className = 'tel-ok';
      }
      this.updateEnvironmentReflection();
      this.renderer.shadowMap.needsUpdate = true;
    });
    window.addEventListener('resize', () => this.handleResize());
  }

  handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const q = this.quality;
    const pr = Math.min(window.devicePixelRatio, q.dprCap);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.refCamera.aspect = w / h;
    this.refCamera.updateProjectionMatrix();
    this.refractionRT.setSize(Math.max(1, Math.floor(w * q.refractionScale)), Math.max(1, Math.floor(h * q.refractionScale)));
    const rw = Math.max(1, Math.floor(w * q.reflectionScale));
    const rh = Math.max(1, Math.floor(h * q.reflectionScale));
    this.planarRefRT.setSize(rw, rh);
    this.planarRefLabel = `${rw}×${rh}`;
    if (this.elTelRef) this.elTelRef.textContent = this.planarRefLabel;
    this.carriage.dustMat.uniforms.uPixelRatio.value = pr;
    this.pipeline.applyQuality(q, w, h);
  }

  // 平面反射：以水面 y=0 镜像相机，跳过昂贵的天空体积云（由 uEnvMap 兜底），仅渲染地标与前节联挂车厢/车头灯
  renderPlanarReflection() {
    const cam = this.camera;
    const rc = this.refCamera;
    cam.getWorldDirection(this._camForward);
    rc.position.set(cam.position.x, -cam.position.y, cam.position.z);
    this._refTarget.set(
      cam.position.x + this._camForward.x,
      -(cam.position.y + this._camForward.y),
      cam.position.z + this._camForward.z
    );
    rc.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    rc.up.y = -rc.up.y;
    rc.lookAt(this._refTarget);
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(cam.projectionMatrix);
    this.refMatrix.copy(this.refBiasMatrix).multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);

    this.waterMesh.visible = false;
    this.seabedMesh.visible = false;
    this.skyMesh.visible = false;
    this.carriage.mainCarGroup.visible = false;

    this.renderer.getClearColor(this._prevClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clippingPlanes = [this.refClipPlane];
    this.renderer.setRenderTarget(this.planarRefRT);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, rc);
    this.renderer.setRenderTarget(null);
    this.renderer.clippingPlanes = [];
    this.renderer.setClearColor(this._prevClearColor, prevClearAlpha);

    this.waterMesh.visible = true;
    this.seabedMesh.visible = true;
    this.skyMesh.visible = true;
    this.carriage.mainCarGroup.visible = true;
  }

  animate = () => {
    if (this._isPageHidden) {
      this._rafId = 0;
      return;
    }
    this._rafId = requestAnimationFrame(this.animate);
    if (this.contextLost) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();
    this.renderer.info.reset();

    if (this.autoTimeFlow) {
      this.timeOfDay += dt * CONFIG.rendering.autoTimeRate * this.timeDir;
      if (this.timeOfDay >= 1 || this.timeOfDay <= 0) {
        this.timeOfDay = THREE.MathUtils.clamp(this.timeOfDay, 0, 1);
        this.timeDir *= -1;
      }
    }

    this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, this.targetSpeed, 1.0 - Math.exp(-dt * 1.8));
    if (Math.abs(this.currentSpeed - this.targetSpeed) < 0.02) this.currentSpeed = this.targetSpeed;
    const speedNorm = THREE.MathUtils.clamp(this.currentSpeed / CONFIG.speeds[0].mps, 0, 1);
    this.distance += this.currentSpeed * dt;

    this.waterMat.uniforms.uDistance.value = this.distance;
    this.waterMat.uniforms.uSpeedNorm.value = speedNorm;
    this.trackMat.uniforms.uDistance.value = this.distance;

    // Update landmarks first so ocean waterline foam, sunset pole shadows & spatial audio share exact current-frame positions
    this.landmarks.update(elapsed, this.distance, this.timeOfDay);
    const lhPos = this.landmarks.lighthouseGroup.position;
    const stPos = this.landmarks.stationGroup.position;
    const poleOffsetZ = this.landmarks.poleCorridor.position.z;
    this.waterMat.uniforms.uLighthousePos.value.set(lhPos.x, lhPos.z);
    this.waterMat.uniforms.uStationPos.value.set(stPos.x, stPos.z);
    this.waterMat.uniforms.uPoleOffsetZ.value = poleOffsetZ;
    this._landmarkAudioPos.lighthouseX = lhPos.x;
    this._landmarkAudioPos.lighthouseZ = lhPos.z;
    this._landmarkAudioPos.stationX = stPos.x;
    this._landmarkAudioPos.stationZ = stPos.z;

    const prev = this.fpsController._state;
    const railClackImpulse = this.audioEngine.update(
      this.camera, elapsed, dt, this.currentSpeed, speedNorm, prev.windowProximity, prev.deckFactor, this._landmarkAudioPos
    );
    const state = this.fpsController.update(elapsed, dt, railClackImpulse, speedNorm);
    const lighting = this.syncTimeOfDayLighting(elapsed);

    this.carriage.update(
      elapsed, dt, this.distance, speedNorm, lighting.activeKeyColor, lighting.elev,
      railClackImpulse, this.timeOfDay, this.fpsController.reducedMotion
    );
    this.pipeline.setFocusByGaze(state.isWindowGaze, state.pitch, this.camera.position.y);
    this.skyMesh.position.copy(this.camera.position);

    const hint = this.elGazeHint;
    let hintText = '';
    if (state.isWindowGaze) {
      hintText = state.isOnDeck
        ? '按 [E] 离开护栏 · 俯视可观车尾破水白沫与铁轨'
        : '按 [E] 返回走廊 · 向下俯视观察水下铁轨焦散';
    } else if (state.isSitting) {
      hintText = '已落座墨绿丝绒椅 · 按 [C] 或 WASD 起身';
    } else if (state.isOnDeck && state.windowProximity > 0.45) {
      hintText = '按 [E] 倚靠露天观景护栏';
    } else if (!state.isOnDeck && state.windowProximity > 0.42) {
      hintText = '按 [E] 倚窗看海 · 按 [C] 落座';
    } else if (this._lockHintUntil > performance.now()) {
      hintText = '视角已锁定 · 按 [ESC] 释放鼠标操作底部控制栏';
    }
    if (hintText !== this._lastHintText) {
      this._lastHintText = hintText;
      if (hintText) {
        this.elGazeHintText.textContent = hintText;
        hint.style.opacity = '0.9';
        hint.style.transform = 'translate(-50%, 0)';
      } else {
        hint.style.opacity = '0';
        hint.style.transform = 'translate(-50%, 8px)';
      }
    }

    const phaseIndex = this.timeOfDay < 0.35 ? 0 : this.timeOfDay < 0.72 ? 1 : 2;
    const phaseLabel = phaseIndex === 0 ? '粉金日落' : phaseIndex === 1 ? '紫罗兰暮光' : '月光星海';
    const zoneLabel = state.isOnDeck ? '车尾露天观景台' : (state.isSitting ? '丝绒座椅' : '复古主厢');
    const speedKmh = Math.round(this.currentSpeed * 3.6);
    const statusText = `${phaseLabel} · ${speedKmh} km/h · ${zoneLabel} · ${this.isMuted ? '已静音' : '空间声场'}`;
    if (statusText !== this._lastStatusText) {
      this._lastStatusText = statusText;
      this.elStatus.textContent = statusText;
    }
    if (phaseIndex !== this.lastPhaseIndex) {
      this.lastPhaseIndex = phaseIndex;
      this.updateHUDButtons();
    }

    if (this._envUpdateStep >= 0 && this._envUpdateStep < 6) {
      this.stepEnvironmentCubemapFace(this._envUpdateStep);
      this._envUpdateStep++;
    } else if (this._envUpdateStep === 6) {
      this.commitEnvironmentPMREM();
    } else if (this.autoTimeFlow && Math.abs(this.timeOfDay - this.lastEnvTimeOfDay) >= CONFIG.rendering.envUpdateThreshold) {
      this.updateEnvironmentReflection(true);
    }

    // Pass 1：水面平面反射（跳过天空，仅渲染地标与前节车厢/大灯）
    this.renderPlanarReflection();

    // Pass 2：0.5x 折射（仅海底与铁轨）
    this.waterMesh.visible = false;
    this.carriage.group.visible = false;
    this.landmarks.group.visible = false;
    this.skyMesh.visible = false;
    this.renderer.setRenderTarget(this.refractionRT);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.carriage.group.visible = true;
    this.landmarks.group.visible = true;
    this.waterMesh.visible = true;
    this.skyMesh.visible = true;

    // Dynamic sunset utility pole shadows sweeping through right panoramic windows (disabled at night / outside shadow window)
    const poleSpacing = CONFIG.landmarks.poleSpacing;
    const nearestPoleZ = poleOffsetZ > poleSpacing * 0.5 ? poleOffsetZ - poleSpacing : poleOffsetZ;
    const poleShadowInZone = this.timeOfDay < 0.50 && nearestPoleZ >= -13.5 && nearestPoleZ <= 7.5;
    let needsShadowUpdate = this._shadowNeedsInit || this._waterLightDir.distanceToSquared(this._lastShadowLightDir) > 1e-5;

    if (poleShadowInZone || this._poleShadowActive) {
      this.landmarks.setPoleShadowEnabled(poleShadowInZone);
      if (poleShadowInZone !== this._poleShadowActive || this.currentSpeed > 0.05) {
        needsShadowUpdate = true;
      }
      this._poleShadowActive = poleShadowInZone;
    }

    if (needsShadowUpdate) {
      this.renderer.shadowMap.needsUpdate = true;
      this._lastShadowLightDir.copy(this._waterLightDir);
      this._shadowNeedsInit = false;
    }

    // 站在车尾露天阳台且面向车尾海面时，车厢玻璃与车内浮尘完全位于视锥后方，跳过全屏 HDR 抓屏拷贝
    this.pipeline.skipGlassPass = this.camera.position.z > 7.1 && this._camForward.z > 0.72;

    // Pass 3：主场景 + 景深 + 车窗折射 + 泛光 + 调色
    this.pipeline.update(elapsed, dt);
    this.pipeline.render();

    const now = performance.now();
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
        this.elTelCalls.textContent = String(this.renderer.info.render.calls);
        this.elTelTris.textContent = this.renderer.info.render.triangles.toLocaleString();
        this.elTelSpeed.textContent = `${speedKmh} km/h`;
        this.elTelZone.textContent = zoneLabel;
      }
      this.fpsFrames = 0;
      this.lastFpsUpdate = now;
    }
  };
}
