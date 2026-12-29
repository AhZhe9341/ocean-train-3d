import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { WATER_VERT, WATER_FRAG, TRACK_FRAG } from '../shaders/ocean.js';
import { SKY_VERT, SKY_FRAG } from '../shaders/sky.js';
import { CarriageInterior } from '../scene/CarriageInterior.js';
import { SeaLandmarks } from '../scene/SeaLandmarks.js';
import { disposeObject3D } from '../scene/materials.js';
import {
  detectSafeHDRType,
  detectGPUName,
  CinematicPipeline,
} from '../render/CinematicPipeline.js';
import { FirstPersonController } from '../controls/FirstPersonController.js';
import { SpatialAudioEngine } from '../audio/SpatialAudioEngine.js';
import { HUDController } from '../ui/HUDController.js';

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
    this._landmarkAudioPos = { lighthouseX: 74.0, lighthouseZ: -140.0, stationX: CONFIG.landmarks.stationX, stationZ: -240.0, atStation: false, timeOfDay: this.timeOfDay };
    this.autoTimeFlow = true;
    this.isRaining = false;
    this._rainLerp = 0.0;
    this.cabinDim = false;
    this._cabinDimLerp = 0.0;
    this.pianoEnabled = false;
    this._whistleCooldownUntil = 0;
    this._capturePostcardPending = false;
    this._bookEntryIndex = 0;
    this._bookQuotes = [
      '「海面没有路标，只有电线杆一直通往天际。」',
      '「车票上印着：第六号海上列车，单程。」',
      '「下一站停靠海上小站，风铃声比站牌更早到达。」',
      '「夜航时调暗顶灯，车尾浪花会泛起细碎蓝光。」',
      '「灯塔每十二秒转过一圈，像是在替夜行的人数着时间。」',
    ];
    this._raycaster = new THREE.Raycaster();
    this._pointerNdc = new THREE.Vector2();
    this._hitPoint = new THREE.Vector3();
    this._downX = 0;
    this._downY = 0;
    this._hoverNdc = new THREE.Vector2(9, 9);
    this._hasHover = false;
    this._lastHoverCursor = '';
    this._propPrompts = {
      tea: '轻点 · 轻触温茶',
      book: '轻点 · 翻看旧书',
      door: '轻点 · 轻扣前门',
    };
    this._toastText = '';
    this._toastUntil = 0;

    this.speedIndex = 0;
    this.currentSpeed = CONFIG.speeds[0].mps;
    this.targetSpeed = CONFIG.speeds[0].mps;
    this.distance = 0.0;
    this._longitudinalAccel = 0.0;
    this._wasMoving = true;
    this._dockedAtStation = false;

    this.isMuted = false;
    this.lastPhaseIndex = -1;
    this._abort = new AbortController();
    this._disposed = false;
    this._rafId = 0;
    this._isPageHidden = false;
    this._lockHintUntil = 0;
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

    // 2. Offscreen Seabed Refraction RT (32-bit UnsignedByte cuts 50% bandwidth for diffuse LDR seabed + keeps DepthTexture)
    const refW = Math.max(1, Math.floor(window.innerWidth * this.quality.refractionScale));
    const refH = Math.max(1, Math.floor(window.innerHeight * this.quality.refractionScale));
    this.refractionRT = new THREE.WebGLRenderTarget(refW, refH, {
      type: THREE.UnsignedByteType,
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
        uNightMask: { value: 0.0 },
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
        uStationPos: { value: new THREE.Vector2(CONFIG.landmarks.stationX, -240.0) },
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

    // Dynamic warm searchlight sweep entering the right panoramic windows when passing the lighthouse
    this.lighthouseSweepLight = new THREE.PointLight('#ffe2a8', 0.0, 26.0, 1.35);
    this.lighthouseSweepLight.position.set(4.4, 2.55, 0.0);
    this.scene.add(this.lighthouseSweepLight);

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
    this.hud = new HUDController({
      hdrLabel: this.pipeline.hdrLabel,
      gpuName: this.gpuName,
      planarRefLabel: this.planarRefLabel,
      qualityLabel: this.quality.label,
    });
    this.fpsController.onFootstep = (onDeck) => this.audioEngine.playFootstep(onDeck);
    this.fpsController.onStateChange = () => this.syncHUD();
    this.fpsController.isInputBlocked = () => this.hud.isOverlayActive() || this.hud.isMenuOpen() || this.fpsController.isIntroTransitioning();

    this.syncTimeOfDayLighting(0);
    this.updateEnvironmentReflection();

    this.bindUIAndSystemEvents();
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

  syncHUD() {
    this.hud.syncButtons({
      timeOfDay: this.timeOfDay,
      isWindowGaze: this.fpsController.isWindowGaze,
      isSitting: this.fpsController.isSitting,
      speedIndex: this.speedIndex,
      autoTimeFlow: this.autoTimeFlow,
      isRaining: this.isRaining,
      cabinDim: this.cabinDim,
      pianoEnabled: this.pianoEnabled,
      isMuted: this.isMuted,
      quality: this.quality,
    });
  }

  showToast(text, durationMs = 3400) {
    this._toastText = text;
    this._toastUntil = performance.now() + durationMs;
  }

  toggleWeather() {
    this.isRaining = !this.isRaining;
    this.showToast(this.isRaining ? '海风渐起，窗外飘起细密海雨' : '云层散开，海面重归晴朗', 2800);
    this.syncHUD();
  }

  togglePiano() {
    if (!this.isMuted && this.hud.isOverlayRemoved()) {
      this.audioEngine.initAndStart()
        .then(() => {
          this.pianoEnabled = this.audioEngine.togglePiano(this.timeOfDay);
          this.showToast(this.pianoEnabled ? '已开启极简氛围钢琴' : '已关闭氛围钢琴，静听海浪', 2400);
          this.syncHUD();
        })
        .catch(() => {});
    } else {
      this.pianoEnabled = this.audioEngine.togglePiano(this.timeOfDay);
      this.syncHUD();
    }
  }

  requestPostcardCapture() {
    this._capturePostcardPending = true;
  }

  exportFilmPostcard(phaseLabel, zoneLabel) {
    const srcCanvas = this.renderer.domElement;
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;
    if (!sw || !sh) return;

    const padX = Math.round(sw * 0.032);
    const padTop = Math.round(sw * 0.032);
    const padBot = Math.max(88, Math.round(sh * 0.135));
    const out = document.createElement('canvas');
    out.width = sw + padX * 2;
    out.height = sh + padTop + padBot;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    // Warm gallery paper border
    ctx.fillStyle = '#f4eee4';
    ctx.fillRect(0, 0, out.width, out.height);

    // Draw live WebGL frame inside crisp matte opening
    ctx.drawImage(srcCanvas, padX, padTop, sw, sh);
    ctx.strokeStyle = 'rgba(38, 28, 20, 0.18)';
    ctx.lineWidth = Math.max(1, Math.round(sw * 0.0012));
    ctx.strokeRect(padX + 0.5, padTop + 0.5, sw - 1, sh - 1);

    // Caption typography along lower gallery margin
    const baseY = padTop + sh + padBot * 0.50;
    const titlePx = Math.max(18, Math.round(padBot * 0.24));
    const subPx = Math.max(12, Math.round(padBot * 0.145));

    ctx.fillStyle = '#241c17';
    ctx.font = `400 ${titlePx}px "Songti SC", "Noto Serif SC", Georgia, serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('海上列车  ·  OCEAN TRAIN', padX + 4, baseY - subPx * 0.62);

    ctx.fillStyle = 'rgba(54, 42, 34, 0.72)';
    ctx.font = `400 ${subPx}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
    const weatherTag = this.isRaining ? ' · 海雨' : ' · 晴朗';
    ctx.fillText(`${phaseLabel}${weatherTag} · ${zoneLabel}`, padX + 4, baseY + subPx * 0.92);

    const now = new Date();
    const pad2 = (n) => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}.${pad2(now.getMonth() + 1)}.${pad2(now.getDate())}  ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    ctx.textAlign = 'right';
    ctx.font = `400 ${subPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(dateStr, out.width - padX - 4, baseY + subPx * 0.2);

    const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    const filename = `ocean-train-postcard-${stamp}.png`;

    const triggerDownload = (url, revoke = false) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      if (revoke) setTimeout(() => URL.revokeObjectURL(url), 5000);
    };

    if (out.toBlob) {
      out.toBlob((blob) => {
        if (blob) triggerDownload(URL.createObjectURL(blob), true);
      }, 'image/png');
    } else {
      triggerDownload(out.toDataURL('image/png'), false);
    }
    this.showToast('已保存胶片明信片', 2600);
  }

  pickInteractiveProp(ndc) {
    this._raycaster.setFromCamera(ndc, this.camera);
    let closestId = null;
    let closestDistSq = 3.6 * 3.6;
    for (const item of this.carriage.interactiveBoxes) {
      if (this._raycaster.ray.intersectBox(item.box, this._hitPoint)) {
        const dSq = this.camera.position.distanceToSquared(this._hitPoint);
        if (dSq < closestDistSq) {
          closestDistSq = dSq;
          closestId = item.id;
        }
      }
    }
    return closestId;
  }

  handleCanvasInteract(clientX, clientY) {
    if (this.hud.isOverlayActive() || this.hud.isMenuOpen()) return;
    if (document.pointerLockElement === this.renderer.domElement) {
      this._pointerNdc.set(0, 0);
    } else {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this._pointerNdc.set(
        ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1,
        -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1
      );
    }
    const closestId = this.pickInteractiveProp(this._pointerNdc);
    if (!closestId) return;

    if (closestId === 'tea') {
      this.carriage.triggerTeaRipple();
      this.audioEngine.playTeaClink();
      this.showToast('红茶还温热着，茶面轻轻映出窗外海光', 3400);
    } else if (closestId === 'book') {
      this.audioEngine.playPageTurn();
      const quote = this._bookQuotes[this._bookEntryIndex % this._bookQuotes.length];
      this._bookEntryIndex++;
      this.showToast(quote, 4200);
    } else if (closestId === 'door') {
      this.audioEngine.playDoorLatch();
      this.showToast('前车厢门已轻扣，可透过玻璃望见前方暖灯', 3200);
    }
  }

  toggleCabinDim() {
    this.cabinDim = !this.cabinDim;
    this.syncHUD();
  }

  triggerWhistle() {
    const now = performance.now();
    if (now < this._whistleCooldownUntil) return;
    this._whistleCooldownUntil = now + 2600;

    const lhZ = this.landmarks.lighthouseGroup.position.z;
    const stZ = this.landmarks.stationGroup.position.z;
    const nearLighthouse = Math.abs(lhZ) < 185.0;
    const nearStation = Math.abs(stZ) < 85.0;

    if (!this.isMuted && this.hud.isOverlayRemoved()) {
      this.audioEngine.initAndStart()
        .then(() => this.audioEngine.playTrainWhistle({ nearLighthouse, nearStation }))
        .catch(() => {});
    }

    if (nearStation) {
      this.landmarks.triggerStationAck(this.clock.getElapsedTime());
      this._toastText = '海上小站暖灯与风铃回应了汽笛';
      this._toastUntil = now + 3400;
    } else if (nearLighthouse) {
      this._toastText = '远方灯塔雾号在海面回应了汽笛';
      this._toastUntil = now + 3400;
    }
  }

  setTimePreset(val) {
    this.timeOfDay = val;
    this.syncTimeOfDayLighting(this.clock.getElapsedTime());
    this.updateEnvironmentReflection();
    this.syncHUD();
  }

  cycleSpeed(step = 1) {
    const prevTarget = this.targetSpeed;
    this.speedIndex = (this.speedIndex + step + CONFIG.speeds.length) % CONFIG.speeds.length;
    this.targetSpeed = CONFIG.speeds[this.speedIndex].mps;
    if (prevTarget === 0 && this.targetSpeed > 0) {
      if (this._dockedAtStation) this.audioEngine.playStationDepartureBell();
      this.audioEngine.playDepartureRoll();
    }
    this.syncHUD();
  }

  toggleQuality() {
    this.qualityIndex = (this.qualityIndex + 1) % CONFIG.qualityPresets.length;
    this.quality = CONFIG.qualityPresets[this.qualityIndex];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.dprCap));
    this.skyMat.uniforms.uCloudSteps.value = this.quality.cloudSteps;
    const pr = this.renderer.getPixelRatio();
    this.carriage.dustMat.uniforms.uPixelRatio.value = pr;
    this.carriage.sprayMat.uniforms.uPixelRatio.value = pr;
    this.carriage.teaSteamMat.uniforms.uPixelRatio.value = pr;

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
    this.syncHUD();
  }

  toggleAudio() {
    this.isMuted = this.audioEngine.toggleMute();
    if (!this.isMuted && this.hud.isOverlayRemoved()) {
      this.audioEngine.initAndStart().catch((err) => console.warn('Audio toggle skipped:', err));
    }
    this.syncHUD();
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
    su.uCloudCoverage.value = THREE.MathUtils.lerp(0.46, 0.76, this._rainLerp);

    this.sunLight.position.copy(this._waterLightDir).multiplyScalar(18);
    this.sunLight.color.copy(this._activeKeyColor);
    this.sunLight.intensity = THREE.MathUtils.lerp(3.5, 0.95, tod);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.68, 0.34, nightMask);
    const lampScale = THREE.MathUtils.lerp(1.0, 0.16, this._cabinDimLerp);
    const lampBoost = THREE.MathUtils.lerp(1.6, 4.2, tod) * lampScale;
    for (const l of this.lampLights) l.intensity = lampBoost;

    const wu = this.waterMat.uniforms;
    wu.uTime.value = elapsed;
    wu.uNightMask.value = nightMask;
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

  bindUIAndSystemEvents() {
    this.hud.bindActions({
      onEnter: async () => {
        this.fpsController.startJourney();
        this.fpsController.requestLock();
        try {
          await this.audioEngine.initAndStart();
        } catch (err) {
          console.warn('Audio initialization skipped:', err);
        }
      },
      onTimePreset: (val) => this.setTimePreset(val),
      onToggleGaze: () => this.fpsController.toggleWindowGaze(),
      onToggleSit: () => this.fpsController.toggleSit(),
      onCycleSpeed: (step) => this.cycleSpeed(step),
      onToggleWeather: () => this.toggleWeather(),
      onToggleFlow: () => {
        this.autoTimeFlow = !this.autoTimeFlow;
        this.syncHUD();
      },
      onToggleLamp: () => this.toggleCabinDim(),
      onWhistle: () => this.triggerWhistle(),
      onTogglePiano: () => this.togglePiano(),
      onExportPostcard: () => this.requestPostcardCapture(),
      onToggleAudio: () => this.toggleAudio(),
      onToggleQuality: () => this.toggleQuality(),
      onTogglePhoto: () => {
        this.hud.togglePhotoMode();
        this.syncHUD();
      },
      onToggleTelemetry: () => {
        this.hud.toggleTelemetry();
        this.syncHUD();
      },
    });
    this.syncHUD();

    const sig = { signal: this._abort.signal };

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
        this.hud.resetFrameTimer();
        if (!this._rafId && !this._disposed) this._rafId = requestAnimationFrame(this.animate);
      }
    }, sig);

    document.addEventListener('pointerlockchange', () => {
      this._lockHintUntil = document.pointerLockElement === this.renderer.domElement
        ? performance.now() + 3400
        : 0;
    }, sig);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.hud.setHealth('CONTEXT LOST', false);
    }, sig);
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.hud.setHealth('OK', true);
      this.updateEnvironmentReflection();
      this.renderer.shadowMap.needsUpdate = true;
    }, sig);
    this.renderer.domElement.addEventListener('pointermove', (e) => {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this._hoverNdc.set(
        ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1,
        -((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1
      );
      this._hasHover = true;
    }, { passive: true, signal: this._abort.signal });
    this.renderer.domElement.addEventListener('pointerleave', () => {
      this._hasHover = false;
    }, sig);
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      this._downX = e.clientX;
      this._downY = e.clientY;
    }, sig);
    this.renderer.domElement.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - this._downX, e.clientY - this._downY) < 6) {
        this.handleCanvasInteract(e.clientX, e.clientY);
      }
    }, sig);
    window.addEventListener('resize', () => this.handleResize(), sig);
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
    this.hud.setPlanarRefLabel(this.planarRefLabel);
    this.carriage.dustMat.uniforms.uPixelRatio.value = pr;
    this.carriage.sprayMat.uniforms.uPixelRatio.value = pr;
    this.carriage.teaSteamMat.uniforms.uPixelRatio.value = pr;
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
    if (this._isPageHidden || this._disposed) {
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

    const prevSpeed = this.currentSpeed;
    this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, this.targetSpeed, 1.0 - Math.exp(-dt * 1.8));
    if (Math.abs(this.currentSpeed - this.targetSpeed) < 0.02) this.currentSpeed = this.targetSpeed;
    const rawAccel = dt > 1e-4 ? THREE.MathUtils.clamp((this.currentSpeed - prevSpeed) / (dt * 12.0), -1.0, 1.0) : 0.0;
    this._longitudinalAccel = THREE.MathUtils.lerp(this._longitudinalAccel, rawAccel, 1.0 - Math.exp(-dt * 7.0));
    const speedNorm = THREE.MathUtils.clamp(this.currentSpeed / CONFIG.speeds[0].mps, 0, 1);
    this.distance += this.currentSpeed * dt;

    this.waterMat.uniforms.uDistance.value = this.distance;
    this.waterMat.uniforms.uSpeedNorm.value = speedNorm;
    this.trackMat.uniforms.uDistance.value = this.distance;

    this._cabinDimLerp = THREE.MathUtils.lerp(this._cabinDimLerp, this.cabinDim ? 1.0 : 0.0, 1.0 - Math.exp(-dt * 4.5));
    this._rainLerp = THREE.MathUtils.lerp(this._rainLerp, this.isRaining ? 1.0 : 0.0, 1.0 - Math.exp(-dt * 1.6));
    const lighting = this.syncTimeOfDayLighting(elapsed);

    // Check station docking state & trigger pneumatic brake hiss when coming to a full stop
    const stSpan = CONFIG.landmarks.stationSpan;
    const nextStationZ = ((this.distance + 440.0) % stSpan) + CONFIG.landmarks.stationMinZ;
    const nearStation = Math.abs(nextStationZ) < 26.0;
    const isStopped = this.targetSpeed === 0 && this.currentSpeed < 0.35;
    const atStation = nearStation && isStopped;
    if (this._wasMoving && isStopped) {
      this.audioEngine.playBrakeRelease(nearStation);
      this._wasMoving = false;
    } else if (this.currentSpeed > 0.8) {
      this._wasMoving = true;
    }
    this._dockedAtStation = atStation;

    // Update landmarks so ocean waterline foam, seagulls, sunset pole shadows & spatial audio share exact current-frame positions
    this.landmarks.update(elapsed, this.distance, this.timeOfDay, lighting.activeKeyColor, this._horizonCol, atStation);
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
    this._landmarkAudioPos.atStation = atStation;
    this._landmarkAudioPos.timeOfDay = this.timeOfDay;

    // Sweep warm lighthouse searchlight across the cabin interior when its beam aligns with the train
    const sweep = this.landmarks.lighthouseSweepIntensity;
    this.lighthouseSweepLight.intensity = sweep * THREE.MathUtils.lerp(5.2, 7.6, this._cabinDimLerp);
    if (sweep > 0.005) {
      this.lighthouseSweepLight.position.z = THREE.MathUtils.clamp(lhPos.z * 0.12, -5.2, 5.2);
    }

    const prev = this.fpsController._state;
    const railClackImpulse = this.audioEngine.update(
      this.camera, elapsed, dt, this.currentSpeed, speedNorm, prev.windowProximity, prev.deckFactor, this._landmarkAudioPos, this._rainLerp
    );
    const state = this.fpsController.update(elapsed, dt, railClackImpulse, speedNorm, this._longitudinalAccel);

    this.carriage.update(
      elapsed, dt, this.distance, speedNorm, lighting.activeKeyColor, lighting.elev,
      railClackImpulse, this.timeOfDay, this.fpsController.reducedMotion, this._cabinDimLerp,
      this._horizonCol, lighting.nightMask, this._longitudinalAccel, this._rainLerp
    );
    this.pipeline.setFocusByGaze(state.isWindowGaze, state.pitch, this.camera.position.y);
    this.skyMesh.position.copy(this.camera.position);

    const nowPerf = performance.now();
    const isLocked = document.pointerLockElement === this.renderer.domElement;
    const inIntro = this.hud.isOverlayActive() || this.fpsController.isIntroTransitioning();
    const menuClosed = !inIntro && !this.hud.isMenuOpen() && !this.hud.photoMode;

    // Live zero-allocation gaze/hover check on carriage interactive props
    let aimedPropId = null;
    if (menuClosed && !state.isOnDeck) {
      if (isLocked) {
        this._pointerNdc.set(0, 0);
        aimedPropId = this.pickInteractiveProp(this._pointerNdc);
      } else if (this._hasHover && !this.fpsController.isDragging) {
        aimedPropId = this.pickInteractiveProp(this._hoverNdc);
      }
    }
    const nextCursor = (!isLocked && aimedPropId) ? 'pointer' : '';
    if (nextCursor !== this._lastHoverCursor) {
      this._lastHoverCursor = nextCursor;
      this.renderer.domElement.style.cursor = nextCursor;
    }

    const reticleLabel = isLocked && aimedPropId ? this._propPrompts[aimedPropId] : '';
    this.hud.updateReticle(menuClosed && isLocked, reticleLabel);

    // Separate movie-style narrative subtitle from clean contextual key prompt
    const subtitleText = (this._toastUntil > nowPerf && this._toastText) ? this._toastText : '';

    let promptText = '';
    if (!subtitleText && !inIntro && !this.hud.isMenuOpen()) {
      if (!isLocked && aimedPropId) {
        promptText = this._propPrompts[aimedPropId];
      } else if (state.isWindowGaze) {
        promptText = state.isOnDeck
          ? '[E] 离开护栏'
          : '[E] 返回走廊';
      } else if (state.isSitting) {
        promptText = '[C] 或 [WASD] 起身';
      } else if (atStation) {
        promptText = '已停靠海上小站 · [Q/R] 启程';
      } else if (state.isOnDeck && state.windowProximity > 0.45) {
        promptText = '[E] 倚靠观景护栏';
      } else if (!state.isOnDeck && state.windowProximity > 0.42) {
        promptText = '[E] 倚窗看海 · [C] 落座';
      } else if (nearStation && this.targetSpeed > 0) {
        promptText = '前方海上小站 · [Q/R] 减速停靠';
      } else if (this._lockHintUntil > nowPerf) {
        promptText = '[Tab] 打开旅程菜单 · [ESC] 释放视角';
      }
    }

    const phaseIndex = this.timeOfDay < 0.35 ? 0 : this.timeOfDay < 0.72 ? 1 : 2;
    const phaseLabel = phaseIndex === 0 ? '粉金日落' : phaseIndex === 1 ? '紫罗兰暮光' : '月光星海';
    const zoneLabel = atStation ? '海上小站停靠' : (state.isOnDeck ? '车尾露天观景台' : (state.isSitting ? '丝绒座椅' : '复古主厢'));
    const speedKmh = Math.round(this.currentSpeed * 3.6);
    const weatherLabel = this.isRaining ? '海雨' : '晴朗';
    const statusText = `${phaseLabel} · ${weatherLabel} · ${speedKmh} km/h · ${zoneLabel}`;
    this.hud.updateFrameUI(subtitleText, promptText, statusText);
    if (phaseIndex !== this.lastPhaseIndex) {
      this.lastPhaseIndex = phaseIndex;
      this.syncHUD();
    }

    if (this._envUpdateStep >= 0 && this._envUpdateStep < 6) {
      this.stepEnvironmentCubemapFace(this._envUpdateStep);
      this._envUpdateStep++;
    } else if (this._envUpdateStep === 6) {
      this.commitEnvironmentPMREM();
    } else if (this.autoTimeFlow && Math.abs(this.timeOfDay - this.lastEnvTimeOfDay) >= CONFIG.rendering.envUpdateThreshold) {
      this.updateEnvironmentReflection(true);
    }

    // Always refresh camera forward vector before pass culling checks
    this.camera.getWorldDirection(this._camForward);
    // Vertical FOV is 44 deg (half-FOV 22 deg = 0.384 rad); above 0.42 rad pitch the ocean plane sits completely below the frustum
    const oceanInView = state.pitch <= 0.42;

    if (oceanInView) {
      // Pass 1：水面平面反射（跳过天空，仅渲染地标与前节车厢/大灯）
      this.renderPlanarReflection();

      // Pass 2：低分辨率海底折射（仅海底与铁轨）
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
    }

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

    if (this._capturePostcardPending) {
      this._capturePostcardPending = false;
      this.exportFilmPostcard(phaseLabel, zoneLabel);
    }

    this.hud.recordFrameSample(performance.now(), this.renderer.info.render, speedKmh, zoneLabel);
  };

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    this._abort.abort();
    this.hud.dispose();
    this.fpsController.dispose();
    this.audioEngine.dispose();
    this.pipeline.dispose();
    this.carriage.dispose();
    this.landmarks.dispose();
    disposeObject3D(this.scene);
    disposeObject3D(this.skyScene);
    this.planarRefRT.dispose();
    this.refractionRT.depthTexture?.dispose();
    this.refractionRT.dispose();
    this.envCubeRT.dispose();
    if (this.currentPmremRT) this.currentPmremRT.dispose();
    this.pmrem.dispose();
    if (this.sunLight.shadow.map) this.sunLight.shadow.map.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
