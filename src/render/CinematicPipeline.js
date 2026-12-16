import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { BOKEH_DOF_FRAG, TONEMAP_FILM_FRAG } from '../shaders/post.js';

export function detectSafeHDRType(renderer) {
  const gl = renderer.getContext();
  const isWebGL2 = renderer.capabilities.isWebGL2;
  if (isWebGL2 && (gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'))) {
    return { type: THREE.HalfFloatType, label: 'WebGL2 HalfFloat' };
  }
  return { type: THREE.UnsignedByteType, label: 'UnsignedByte (Fallback)' };
}

export function detectGPUName(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const raw = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '';
      return raw.replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 34) || 'WebGL2 GPU';
    }
    return (gl.getParameter(gl.RENDERER) || 'WebGL2 GPU').slice(0, 34);
  } catch {
    return 'Unknown GPU';
  }
}

export class CinematicPipeline {
  constructor(renderer, scene, glassScene, windowGlassMat, camera, qualityPreset) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.85;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.renderer = renderer;
    this.scene = scene;
    this.glassScene = glassScene;
    this.windowGlassMat = windowGlassMat;
    this.camera = camera;
    this.quality = qualityPreset;

    const size = new THREE.Vector2();
    renderer.getSize(size);
    const pixelRatio = renderer.getPixelRatio();
    const rtW = Math.max(1, Math.floor(size.x * pixelRatio * qualityPreset.scale));
    const rtH = Math.max(1, Math.floor(size.y * pixelRatio * qualityPreset.scale));

    const hdrInfo = detectSafeHDRType(renderer);
    this.hdrType = hdrInfo.type;
    this.hdrLabel = hdrInfo.label;
    this._rtW = rtW;
    this._rtH = rtH;

    // Lazily allocated only when DoF [E] is activated (saves a full-screen 64-bit HalfFloat RT + DepthTexture during normal walking/sitting)
    this.hdrRT = null;

    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(rtW, rtH, { type: this.hdrType }));
    this.composer.setPixelRatio(1);
    this.composer.setSize(rtW, rtH);

    // Backdrop copy target for true screen-space micro-droplet window glass refraction
    this.backdropRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: this.hdrType,
      samples: 0,
    });
    this.windowGlassMat.uniforms.uSceneTex.value = this.backdropRT.texture;
    this.windowGlassMat.uniforms.uResolution.value.set(rtW, rtH);

    // Fullscreen copy pass (bind composer writeBuffer texture upfront so USE_MAP compiles cleanly on frame 0)
    this.copyScene = new THREE.Scene();
    this.copyCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.copyMat = new THREE.MeshBasicMaterial({ map: this.composer.writeBuffer.texture, depthTest: false, depthWrite: false });
    this.copyGeo = new THREE.PlaneGeometry(2, 2);
    this.copyScene.add(new THREE.Mesh(this.copyGeo, this.copyMat));

    this.currentFocus = 68.0;
    this.targetFocus = 68.0;
    this.currentAperture = 0.0;
    this.targetAperture = 0.0;
    this.skipGlassPass = false;

    // Pass 1: Render main scene -> snapshot backdropRT -> overlay refractive glass + rays + dust -> Bokeh DoF
    this.bokehPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        uResolution: { value: new THREE.Vector2(rtW, rtH) },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uFocus: { value: this.currentFocus },
        uAperture: { value: this.currentAperture },
        uMaxBlur: { value: 0.0095 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: BOKEH_DOF_FRAG,
    }, 'tUnused');
    this.bokehPass.material.toneMapped = false;

    const drawBokeh = this.bokehPass.render.bind(this.bokehPass);
    this.bokehPass.render = (r, writeBuffer, readBuffer) => {
      // Bypass fullscreen Bokeh copy whenever DoF aperture is inactive (standing/walking/sitting)
      const dofActive = this.currentAperture >= 0.00001;
      if (dofActive) this.ensureHdrRT();
      const sceneTarget = dofActive ? this.hdrRT : writeBuffer;

      // 1a. Render opaque scene + water + sky + landmarks directly into active HDR target
      r.setRenderTarget(sceneTarget);
      r.clear();
      r.render(this.scene, this.camera);

      if (!this.skipGlassPass) {
        // 1b. Snapshot HDR backdrop into backdropRT (1 quad draw call, zero double-scene render!)
        this.copyMat.map = sceneTarget.texture;
        r.setRenderTarget(this.backdropRT);
        r.render(this.copyScene, this.copyCamera);

        // 1c. Render refractive micro-droplet window glass + god rays + dust motes using existing depth buffer
        r.setRenderTarget(sceneTarget);
        const prevAutoClear = r.autoClear;
        r.autoClear = false;
        r.render(this.glassScene, this.camera);
        r.autoClear = prevAutoClear;
      }

      // 1d. Run Golden-Angle Bokeh DoF only when leaning out [E]; otherwise writeBuffer is ready for bloomPass
      if (dofActive) {
        drawBokeh(r, writeBuffer, readBuffer);
      }
    };
    this.composer.addPass(this.bokehPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(rtW * qualityPreset.bloomScale)), Math.max(1, Math.floor(rtH * qualityPreset.bloomScale))),
      0.22,
      0.52,
      0.98
    );
    const origBloomSetSize = this.bloomPass.setSize.bind(this.bloomPass);
    this.bloomPass.setSize = (w, h) => {
      origBloomSetSize(
        Math.max(1, Math.floor(w * this.quality.bloomScale)),
        Math.max(1, Math.floor(h * this.quality.bloomScale))
      );
    };
    this.composer.addPass(this.bloomPass);

    // Single merged ToneMap (ACESFilmic + sRGB) + Film Grain + CA + Vignette pass (replaces OutputPass + filmPass)
    this.filmPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uExposure: { value: renderer.toneMappingExposure },
        uGrainIntensity: { value: 0.020 },
        uVignette: { value: 0.26 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: TONEMAP_FILM_FRAG,
    });
    this.filmPass.material.toneMapped = false;
    this.composer.addPass(this.filmPass);

    this.fxaaPass = new ShaderPass(FXAAShader);
    this.fxaaPass.uniforms['resolution'].value.set(1 / rtW, 1 / rtH);
    this.fxaaPass.enabled = qualityPreset.fxaa;
    this.composer.addPass(this.fxaaPass);
  }

  // Standing/walking/sitting inside carriage keeps aperture = 0 (100% razor-sharp interior!).
  // Only leaning out [E] smoothly enables gentle shallow DoF tracked to sea-plane geometry.
  setFocusByGaze(isWindowGaze, pitch, cameraY) {
    if (isWindowGaze) {
      if (pitch < -0.04) {
        const seaDist = THREE.MathUtils.clamp(cameraY / Math.max(Math.sin(-pitch), 0.04), 3.0, 72.0);
        this.targetFocus = seaDist;
        this.targetAperture = THREE.MathUtils.lerp(0.00038, 0.00022, THREE.MathUtils.smoothstep(-pitch, 0.08, 0.45));
      } else {
        this.targetFocus = 95.0;
        this.targetAperture = 0.00022;
      }
    } else {
      this.targetFocus = 12.0;
      this.targetAperture = 0.0;
    }
  }

  applyQuality(qualityPreset, width, height) {
    this.quality = qualityPreset;
    this.fxaaPass.enabled = qualityPreset.fxaa;
    this.resize(width, height);
  }

  update(elapsed, dt) {
    const lerpRate = 1.0 - Math.exp(-dt * 4.5);
    this.currentFocus = THREE.MathUtils.lerp(this.currentFocus, this.targetFocus, lerpRate);
    this.currentAperture = THREE.MathUtils.lerp(this.currentAperture, this.targetAperture, lerpRate);

    this.bokehPass.uniforms.uFocus.value = this.currentFocus;
    this.bokehPass.uniforms.uAperture.value = this.currentAperture;
    this.filmPass.uniforms.uTime.value = elapsed;
  }

  render() {
    this.composer.render();
  }

  ensureHdrRT() {
    if (this.hdrRT) return;
    this.hdrRT = new THREE.WebGLRenderTarget(this._rtW, this._rtH, {
      type: this.hdrType,
      samples: 0,
      depthTexture: new THREE.DepthTexture(this._rtW, this._rtH, THREE.UnsignedIntType),
    });
    this.hdrRT.depthTexture.format = THREE.DepthFormat;
    this.bokehPass.uniforms.tDiffuse.value = this.hdrRT.texture;
    this.bokehPass.uniforms.tDepth.value = this.hdrRT.depthTexture;
  }

  resize(width, height) {
    const pr = this.renderer.getPixelRatio();
    const rtW = Math.max(1, Math.floor(width * pr * this.quality.scale));
    const rtH = Math.max(1, Math.floor(height * pr * this.quality.scale));
    this._rtW = rtW;
    this._rtH = rtH;

    if (this.hdrRT) this.hdrRT.setSize(rtW, rtH);
    this.backdropRT.setSize(rtW, rtH);
    this.windowGlassMat.uniforms.uResolution.value.set(rtW, rtH);
    this.composer.setSize(rtW, rtH);
    this.bokehPass.uniforms.uResolution.value.set(rtW, rtH);
    this.fxaaPass.uniforms['resolution'].value.set(1 / rtW, 1 / rtH);
  }

  dispose() {
    if (this.hdrRT) {
      this.hdrRT.depthTexture?.dispose();
      this.hdrRT.dispose();
    }
    this.backdropRT.dispose();
    this.copyGeo.dispose();
    this.copyMat.dispose();
    this.bokehPass.dispose();
    this.bloomPass.dispose();
    this.filmPass.dispose();
    this.fxaaPass.dispose();
    this.composer.dispose();
  }
}
