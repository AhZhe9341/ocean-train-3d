import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { LIGHTHOUSE_BEAM_FRAG, GULL_VERT, GULL_FRAG, METEOR_VERT, METEOR_FRAG } from '../shaders/carriage.js';
import {
  pushGeo,
  pushBox,
  pushCyl,
  createMergedMesh,
  createCraggyRockGeo,
  createBoatHullGeo,
  createClockDialTexture,
  createStationSignTexture,
  disposeObject3D,
} from './materials.js';

export class SeaLandmarks {
  constructor() {
    this.group = new THREE.Group();

    const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#2b2019', roughness: 0.90, metalness: 0.05 });
    const weatheredWoodMat = new THREE.MeshStandardMaterial({ color: '#453328', roughness: 0.88, metalness: 0.04 });
    const cableMat = new THREE.MeshBasicMaterial({ color: '#1a1a22' });
    const porcelainMat = new THREE.MeshStandardMaterial({ color: '#e6e4dc', roughness: 0.25, metalness: 0.1 });
    const whiteTowerMat = new THREE.MeshStandardMaterial({ color: '#d8d2c6', roughness: 0.74, metalness: 0.05 });
    const redStripeMat = new THREE.MeshStandardMaterial({ color: '#8f2920', roughness: 0.72, metalness: 0.05 });
    const rockMat = new THREE.MeshStandardMaterial({ color: '#24292e', roughness: 0.94, metalness: 0.04 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.55, metalness: 0.65 });
    const warmGlowMat = new THREE.MeshStandardMaterial({
      color: '#fff3d4',
      emissive: new THREE.Color('#ffba66'),
      emissiveIntensity: 2.6,
      roughness: 0.2,
    });
    this.stationGlowMat = warmGlowMat.clone();
    const greenSigMat = new THREE.MeshStandardMaterial({
      color: '#a8ffcf',
      emissive: new THREE.Color('#34d399'),
      emissiveIntensity: 2.4,
      roughness: 0.2,
    });
    const redSigMat = new THREE.MeshStandardMaterial({
      color: '#ffb4a8',
      emissive: new THREE.Color('#f87171'),
      emissiveIntensity: 2.4,
      roughness: 0.2,
    });

    // 1. Utility Pole Corridor with Double Crossarms, Porcelain Insulators, Signal Lamps & Catenary Sagging Cables
    this.poleCorridor = new THREE.Group();
    this.poleShadowMeshes = [];
    this._poleShadowEnabled = false;
    this.lighthouseSweepIntensity = 0.0;
    this._stationAckStart = -10.0;
    const pWood = [], pPorcelain = [], pCable = [], pGreen = [], pRed = [], pIron = [];
    const sp = CONFIG.landmarks.poleSpacing;

    for (const sideX of [CONFIG.landmarks.rightPoleX, CONFIG.landmarks.leftPoleX]) {
      const isRight = sideX > 0;
      const sigBucket = isRight ? pGreen : pRed;
      for (let z = CONFIG.landmarks.poleMinZ; z <= CONFIG.landmarks.poleMaxZ; z += sp) {
        // Concrete/dark base & tapered timber mast extending below water
        pushCyl(pIron, 0.24, 0.30, 1.4, 8, sideX, 0.3, z);
        pushCyl(pWood, 0.10, 0.16, 7.6, 8, sideX, 3.6, z);
        // Double crossarms & diagonal braces
        pushBox(pWood, 1.85, 0.12, 0.12, sideX, 6.75, z);
        pushBox(pWood, 1.35, 0.10, 0.10, sideX, 6.05, z);
        pushBox(pIron, 0.04, 0.72, 0.04, sideX - 0.36, 6.45, z, 0, 0,  0.58);
        pushBox(pIron, 0.04, 0.72, 0.04, sideX + 0.36, 6.45, z, 0, 0, -0.58);
        // White porcelain insulators
        for (const ox of [-0.76, -0.34, 0.34, 0.76]) {
          pushCyl(pPorcelain, 0.055, 0.065, 0.14, 6, sideX + ox, 6.88, z);
        }
        // Railway signal housing + glowing signal lens
        const sigX = sideX + (isRight ? -0.32 : 0.32);
        pushBox(pIron, 0.24, 0.56, 0.18, sigX, 4.95, z);
        pushGeo(sigBucket, new THREE.SphereGeometry(0.085, 8, 6), sigX, 5.04, z + 0.09);
        pushGeo(sigBucket, new THREE.SphereGeometry(0.085, 8, 6), sigX, 5.04, z - 0.09);

        // Catenary sagging overhead cables connecting pole z -> pole z + sp
        if (z < CONFIG.landmarks.poleMaxZ) {
          for (const wireX of [-0.76, 0.76]) {
            const segs = 6;
            for (let s = 0; s < segs; s++) {
              const t0 = s / segs;
              const t1 = (s + 1) / segs;
              const z0 = z + t0 * sp;
              const z1 = z + t1 * sp;
              const y0 = 6.90 - Math.sin(t0 * Math.PI) * 1.45;
              const y1 = 6.90 - Math.sin(t1 * Math.PI) * 1.45;
              const dz = z1 - z0;
              const dy = y1 - y0;
              const len = Math.hypot(dz, dy);
              const pitch = Math.atan2(dy, dz);
              pushBox(pCable, 0.022, 0.022, len, sideX + wireX, (y0 + y1) * 0.5, (z0 + z1) * 0.5, -pitch, 0, 0);
            }
          }
        }
      }
    }
    for (const [b, m, canCastShadow] of [
      [pWood, darkWoodMat, true],
      [pPorcelain, porcelainMat, false],
      [pCable, cableMat, false],
      [pGreen, greenSigMat, false],
      [pRed, redSigMat, false],
      [pIron, ironMat, true],
    ]) {
      const mesh = createMergedMesh(b, m);
      if (mesh) {
        this.poleCorridor.add(mesh);
        if (canCastShadow) this.poleShadowMeshes.push(mesh);
      }
    }
    this.group.add(this.poleCorridor);

    // 2. Striped Coastal Lighthouse on Stepped Rocky Reef + Rotating Soft Volumetric Beam
    this.lighthouseGroup = new THREE.Group();
    this.lighthouseGroup.position.set(74.0, 0.0, -140.0);
    const lhRock = [], lhWhite = [], lhRed = [], lhIron = [], lhGlow = [];

    // Organic craggy basalt sea reef & breakwater boulders (matches ocean.js waterline foam footprint)
    pushGeo(lhRock, createCraggyRockGeo(9.4, 13.8, 3.0, 14, 4, 1.3), 0, 0.35, 0);
    pushGeo(lhRock, createCraggyRockGeo(5.8, 8.8, 2.4, 12, 3, 2.7), -1.0, 1.75, 0.5);
    pushGeo(lhRock, createCraggyRockGeo(3.2, 5.1, 2.0, 10, 3, 4.1), 5.6, 0.35, -2.8);
    pushGeo(lhRock, createCraggyRockGeo(2.8, 4.5, 1.8, 10, 3, 5.5), -6.2, 0.30, 2.4);
    pushGeo(lhRock, createCraggyRockGeo(2.2, 3.6, 1.5, 9, 2, 6.9), 3.4, 0.25, 4.8);
    pushGeo(lhRock, createCraggyRockGeo(1.9, 3.2, 1.4, 9, 2, 8.2), -4.2, 0.20, -4.6);

    // Stone masonry plinth & red-and-white striped tapered maritime tower
    pushCyl(lhRock,  3.45, 3.85, 1.6, 16, 0, 2.3, 0);
    pushCyl(lhWhite, 2.68, 3.32, 4.8, 18, 0, 5.0, 0);
    pushCyl(lhRed,   2.26, 2.68, 4.5, 18, 0, 9.65, 0);
    pushCyl(lhWhite, 1.92, 2.26, 4.5, 18, 0, 14.15, 0);
    pushCyl(lhRed,   1.66, 1.92, 3.8, 18, 0, 18.3, 0);
    // Recessed tower porthole windows climbing the stone shaft (facing train -X & front +Z)
    for (const [wy, wr, wang] of [[6.8, 2.98, Math.PI], [11.6, 2.46, Math.PI * 0.72], [16.2, 2.08, Math.PI * 1.18]]) {
      const wx = Math.cos(wang) * wr;
      const wz = Math.sin(wang) * wr;
      pushBox(lhIron, 0.42, 0.68, 0.42, wx, wy, wz, 0, -wang, 0);
      pushBox(lhGlow, 0.48, 0.50, 0.26, wx, wy, wz, 0, -wang, 0);
    }

    // Keeper's cottage beside tower with real pitched gable roof, stone chimney & mullioned glowing windows
    pushBox(lhWhite, 4.8, 2.8, 3.5, -4.5, 3.5, 1.2);
    pushBox(lhRed,   3.0, 0.22, 4.0, -5.65, 5.38, 1.2, 0, 0,  0.48);
    pushBox(lhRed,   3.0, 0.22, 4.0, -3.35, 5.38, 1.2, 0, 0, -0.48);
    pushBox(lhRed,   0.26, 0.24, 4.06, -4.5, 6.02, 1.2);
    // Cottage gable triangle fill & stone chimney
    pushBox(lhWhite, 3.2, 0.68, 3.44, -4.5, 5.12, 1.2);
    pushBox(lhWhite, 1.6, 0.52, 3.44, -4.5, 5.56, 1.2);
    pushBox(lhRock,  0.64, 1.75, 0.64, -5.6, 5.85, 0.25);
    pushBox(lhRed,   0.76, 0.14, 0.76, -5.6, 6.74, 0.25);
    // Framed & mullioned warm cottage windows (front +Z, back -Z, and sea-facing -X)
    for (const wz of [2.98, -0.58]) {
      pushBox(lhIron, 1.12, 1.12, 0.14, -4.5, 3.65, wz);
      pushBox(lhGlow, 0.94, 0.94, 0.18, -4.5, 3.65, wz);
      pushBox(lhIron, 0.08, 0.96, 0.22, -4.5, 3.65, wz);
      pushBox(lhIron, 0.96, 0.08, 0.22, -4.5, 3.65, wz);
    }
    pushBox(lhIron, 0.14, 1.12, 1.12, -6.92, 3.65, 1.2);
    pushBox(lhGlow, 0.18, 0.94, 0.94, -6.92, 3.65, 1.2);
    pushBox(lhIron, 0.22, 0.96, 0.08, -6.92, 3.65, 1.2);
    pushBox(lhIron, 0.22, 0.08, 0.96, -6.92, 3.65, 1.2);

    // Corbelled cast-iron gallery deck, double-rail balustrade & caged Fresnel lantern room
    pushCyl(lhIron, 2.62, 2.24, 0.44, 18, 0, 20.38, 0);
    pushCyl(lhIron, 2.58, 2.58, 0.08, 18, 0, 21.42, 0);
    pushCyl(lhIron, 2.58, 2.58, 0.06, 18, 0, 20.96, 0);
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      pushCyl(lhIron, 0.048, 0.048, 1.02, 6, Math.cos(ang) * 2.50, 20.92, Math.sin(ang) * 2.50);
      // Decorative corbel bracket beneath gallery overhang
      pushBox(lhIron, 0.12, 0.72, 0.56, Math.cos(ang) * 2.02, 19.92, Math.sin(ang) * 2.02, 0, -ang + Math.PI * 0.5, 0);
    }
    // Lantern room iron base wall, glowing Fresnel core & vertical glazing cage bars
    pushCyl(lhIron, 1.48, 1.52, 0.65, 16, 0, 20.92, 0);
    pushCyl(lhGlow, 1.24, 1.24, 1.92, 16, 0, 21.92, 0);
    pushCyl(lhIron, 1.48, 1.48, 0.14, 16, 0, 22.88, 0);
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      pushCyl(lhIron, 0.042, 0.042, 1.96, 6, Math.cos(ang) * 1.42, 21.92, Math.sin(ang) * 1.42);
    }
    // Curved cupola dome (LatheGeometry), brass vent sphere & lightning finial
    const cupolaPts = [
      new THREE.Vector2(1.74, 0.00),
      new THREE.Vector2(1.62, 0.34),
      new THREE.Vector2(1.30, 0.82),
      new THREE.Vector2(0.84, 1.26),
      new THREE.Vector2(0.36, 1.58),
      new THREE.Vector2(0.14, 1.72),
      new THREE.Vector2(0.01, 1.78),
    ];
    pushGeo(lhRed, new THREE.LatheGeometry(cupolaPts, 16), 0, 22.90, 0);
    pushGeo(lhIron, new THREE.SphereGeometry(0.24, 10, 8), 0, 24.78, 0);
    pushCyl(lhIron, 0.035, 0.08, 1.45, 6, 0, 25.55, 0);

    for (const [b, m] of [
      [lhRock, rockMat],
      [lhWhite, whiteTowerMat],
      [lhRed, redStripeMat],
      [lhIron, ironMat],
      [lhGlow, warmGlowMat],
    ]) {
      const mesh = createMergedMesh(b, m);
      if (mesh) this.lighthouseGroup.add(mesh);
    }

    // Rotating Soft Volumetric Fresnel Light Beams (RGB additive, preserve RT alpha for planar reflection Over)
    this.lhBeamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      side: THREE.FrontSide,
      uniforms: {
        uBeamColor: { value: new THREE.Color('#ffe4ad') },
        uIntensity: { value: 0.56 },
      },
      vertexShader: `
        varying vec2 vUv; varying vec3 vNormal; varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: LIGHTHOUSE_BEAM_FRAG,
    });

    this.lighthouseBeacon = new THREE.Group();
    this.lighthouseBeacon.position.set(0, 21.92, 0);
    for (const dirSign of [1, -1]) {
      // radiusBottom=0.52 (uv.y=0 emerging cleanly from Fresnel lens) -> radiusTop=5.6 (uv.y=1 flaring softly outward)
      const beamGeo = new THREE.CylinderGeometry(5.6, 0.52, 76.0, 28, 1, true);
      beamGeo.translate(0, 38.0 + 0.85, 0);
      beamGeo.rotateZ(dirSign * Math.PI * 0.5);
      const beamMesh = new THREE.Mesh(beamGeo, this.lhBeamMat);
      this.lighthouseBeacon.add(beamMesh);
    }
    this.lighthouseGroup.add(this.lighthouseBeacon);
    this.group.add(this.lighthouseGroup);

    // 3. Detailed Floating Wooden Sea Station (on Left Side beside the utility pole corridor)
    this.stationGroup = new THREE.Group();
    this.stationGroup.position.set(CONFIG.landmarks.stationX, 0.0, -240.0);
    const stWood = [], stDark = [], stIron = [], stGlow = [], stSign = [];

    // 3a. Substructure: 4x4 pilings capped cleanly below deck (top y=1.24 < deck 1.61) + girders & cross-bracing
    const pileXs = [-3.4, -1.133, 1.133, 3.4];
    const pileZs = [-6.0, -2.0, 2.0, 6.0];
    for (const px of pileXs) {
      pushBox(stDark, 0.22, 0.20, 13.8, px, 1.22, 0);
      for (const pz of pileZs) {
        pushCyl(stDark, 0.16, 0.21, 3.84, 8, px, -0.68, pz);
        pushCyl(stIron, 0.185, 0.185, 0.09, 8, px, 0.96, pz);
      }
    }
    for (const pz of pileZs) {
      pushBox(stDark, 7.4, 0.20, 0.22, 0, 1.22, pz);
    }
    // Diagonal sway braces between outer pilings above waterline
    for (const bz of [-4.0, 0.0, 4.0]) {
      pushBox(stDark, 0.09, 0.09, 4.15,  3.4, 0.62, bz,  0.26, 0, 0);
      pushBox(stDark, 0.09, 0.09, 4.15, -3.4, 0.62, bz, -0.26, 0, 0);
    }

    // 3b. Platform plank deck (top y = 1.61m), front edge curb & cast-iron mooring bollards
    pushBox(stDark, 7.76, 0.14, 14.16, 0, 1.38, 0);
    pushBox(stWood, 7.60, 0.16, 14.00, 0, 1.53, 0);
    pushBox(stWood, 0.16, 0.06, 10.10, 3.70, 1.64, -1.95);
    pushBox(stWood, 0.16, 0.06,  1.70, 3.70, 1.64,  6.15);
    for (const bz of [-6.35, 6.35]) {
      pushCyl(stIron, 0.11, 0.13, 0.30, 8, 3.46, 1.76, bz);
      pushCyl(stIron, 0.15, 0.15, 0.06, 8, 3.46, 1.92, bz);
    }

    // 3c. Water-entry timber staircase (centered at z = 4.2, width 2.2m along Z, supported by angled stringers)
    for (const sz of [3.16, 5.24]) {
      pushBox(stDark, 3.06, 0.16, 0.12, 4.88, 0.535, sz, 0, 0, -0.6435);
      pushCyl(stDark, 0.11, 0.14, 2.50, 8, 5.62, -1.18, sz);
      pushBox(stDark, 0.09, 0.94, 0.09, 3.72, 2.08, sz);
      pushBox(stDark, 0.09, 1.16, 0.09, 5.58, 0.56, sz);
      pushBox(stWood, 2.38, 0.07, 0.08, 4.65, 1.84, sz, 0, 0, -0.6435);
    }
    for (let k = 0; k < 6; k++) {
      pushBox(stWood, 0.44, 0.09, 2.20, 3.98 + k * 0.40, 1.33 - k * 0.30, 4.20);
    }

    // 3d. Three-bay waiting pavilion (x in [-2.40, +1.60], z in [-4.20, +4.20], unobstructed center bay)
    const postZs = [-4.2, -1.4, 1.4, 4.2];
    // Back wall: dark lower wainscot + lighter weathered wood upper boarding + center ticket window opening
    pushBox(stDark, 0.18, 0.86, 8.44, -2.40, 2.04, 0);
    pushBox(stWood, 0.22, 0.07, 8.50, -2.39, 2.50, 0);
    pushBox(stWood, 0.16, 2.06, 3.38, -2.40, 3.55, -2.51);
    pushBox(stWood, 0.16, 2.06, 3.38, -2.40, 3.55,  2.51);
    pushBox(stWood, 0.16, 1.02, 1.68, -2.40, 4.07,  0.00);

    // Framed & mullioned warm glowing ticket office window + wooden counter shelf in center bay (z = 0)
    pushBox(stDark, 0.36, 0.08, 1.88, -2.26, 2.51, 0.0);
    pushBox(stDark, 0.22, 0.08, 1.82, -2.36, 3.58, 0.0);
    pushBox(stDark, 0.22, 1.04, 0.09, -2.36, 3.04, -0.84);
    pushBox(stDark, 0.22, 1.04, 0.09, -2.36, 3.04,  0.84);
    pushBox(stGlow, 0.12, 0.98, 1.60, -2.38, 3.04, 0.0);
    pushBox(stDark, 0.16, 0.98, 0.045, -2.35, 3.04, -0.28);
    pushBox(stDark, 0.16, 0.98, 0.045, -2.35, 3.04,  0.28);
    pushBox(stDark, 0.16, 0.045, 1.60, -2.35, 3.16,  0.0);

    // Side half-walls + vertical slatted wind screens at z = ±4.20
    for (const sideZ of [-4.20, 4.20]) {
      pushBox(stDark, 2.60, 0.86, 0.16, -1.10, 2.04, sideZ);
      pushBox(stWood, 2.66, 0.07, 0.20, -1.10, 2.50, sideZ);
      for (let sx = -2.05; sx <= -0.15; sx += 0.38) {
        pushBox(stWood, 0.07, 2.00, 0.09, sx, 3.53, sideZ);
      }
    }

    // Structural posts, base plinths, knee braces, tie-beams & king-post roof trusses
    for (const pz of postZs) {
      pushBox(stDark, 0.20, 3.00, 0.20, -2.40, 3.11, pz);
      pushBox(stDark, 0.26, 0.22, 0.26,  1.60, 1.72, pz);
      pushBox(stWood, 0.18, 2.92, 0.18,  1.60, 3.08, pz);
      if (pz > -4.0) pushBox(stDark, 0.10, 0.10, 0.62, 1.60, 4.28, pz - 0.22,  0.7854, 0, 0);
      if (pz <  4.0) pushBox(stDark, 0.10, 0.10, 0.62, 1.60, 4.28, pz + 0.22, -0.7854, 0, 0);
      pushBox(stDark, 4.24, 0.18, 0.18, -0.40, 4.60, pz);
      pushBox(stDark, 0.15, 0.92, 0.15, -0.40, 5.10, pz);
    }
    // Longitudinal front & rear eaves header beams (y = 4.60, clear opening 2.89m)
    pushBox(stDark, 0.20, 0.20, 9.40,  1.60, 4.60, 0);
    pushBox(stDark, 0.20, 0.20, 9.40, -2.40, 4.60, 0);

    // Gable end vertical timber louvers filling the roof triangles at z = ±4.20
    for (const gz of [-4.20, 4.20]) {
      for (const gx of [-1.45, -0.92, 0.12, 0.65]) {
        const gyTop = 5.48 - Math.abs(gx + 0.40) * 0.376;
        const gh = Math.max(0.16, gyTop - 4.68);
        pushBox(stWood, 0.14, gh, 0.08, gx, 4.68 + gh * 0.5, gz);
      }
    }

    // Symmetric overhanging pitched gable roof (ridge centered at x = -0.40, y = 5.56) + exposed rafters
    pushBox(stDark, 2.92, 0.14, 9.80, -1.766, 5.046, 0, 0, 0,  0.36);
    pushBox(stDark, 2.92, 0.14, 9.80,  0.966, 5.046, 0, 0, 0, -0.36);
    pushBox(stWood, 0.22, 0.20, 9.96, -0.40,  5.60,  0);
    pushBox(stWood, 0.08, 0.12, 9.82,  2.33,  4.53,  0);
    pushBox(stWood, 0.08, 0.12, 9.82, -3.13,  4.53,  0);
    for (let rz = -4.5; rz <= 4.5; rz += 1.5) {
      pushBox(stWood, 2.88, 0.08, 0.08,  0.95, 4.97, rz, 0, 0, -0.36);
      pushBox(stWood, 2.88, 0.08, 0.08, -1.75, 4.97, rz, 0, 0,  0.36);
    }

    // 3e. Two grounded wooden waiting benches with solid legs in left & right bays
    for (const bz of [-2.80, 2.80]) {
      pushBox(stWood, 0.54, 0.08, 2.16, -1.94, 2.04, bz);
      pushBox(stDark, 0.08, 0.42, 2.16, -2.20, 2.32, bz, 0, 0, 0.08);
      for (const lOff of [-0.88, 0.0, 0.88]) {
        pushBox(stDark, 0.46, 0.40, 0.09, -1.96, 1.81, bz + lOff);
      }
    }

    // 3f. Vertical round railway clock suspended cleanly under center front eaves beam with backlit Canvas dial
    pushBox(stIron, 0.08, 0.16, 0.10, 1.66, 4.46, 0.0);
    pushCyl(stIron, 0.31, 0.31, 0.13, 18, 1.66, 4.12, 0.0, 0, 0, Math.PI / 2);
    const stClockTex = createClockDialTexture(true);
    this.stationClockDialMat = new THREE.MeshStandardMaterial({
      map: stClockTex,
      emissive: new THREE.Color('#ffda9e'),
      emissiveMap: stClockTex,
      emissiveIntensity: 0.95,
      roughness: 0.35,
    });
    const stClockDial = new THREE.Mesh(new THREE.CircleGeometry(0.252, 28), this.stationClockDialMat);
    stClockDial.position.set(1.732, 4.12, 0.0);
    stClockDial.rotation.y = Math.PI / 2;
    this.stationGroup.add(stClockDial);
    // Center pin & live real-time clock hands on +X dial face (cleanly layered proud of dial)
    pushCyl(stIron, 0.028, 0.028, 0.036, 8, 1.750, 4.12, 0.0, 0, 0, Math.PI / 2);
    const stMinGeo = new THREE.BoxGeometry(0.014, 0.195, 0.022);
    stMinGeo.translate(0, 0.086, 0);
    this.stationMinuteHand = new THREE.Mesh(stMinGeo, ironMat);
    this.stationMinuteHand.position.set(1.755, 4.12, 0.0);
    const stHrGeo = new THREE.BoxGeometry(0.014, 0.140, 0.026);
    stHrGeo.translate(0, 0.060, 0);
    this.stationHourHand = new THREE.Mesh(stHrGeo, ironMat);
    this.stationHourHand.position.set(1.745, 4.12, 0.0);
    this.stationGroup.add(this.stationHourHand, this.stationMinuteHand);
    this._lastStationClockSec = -1;

    // Warm shaded lanterns in left & right front bays + interior center bay
    for (const [lx, ly, lz] of [
      [ 1.56, 4.16, -2.80],
      [ 1.56, 4.16,  2.80],
      [-0.40, 4.16,  0.00],
    ]) {
      pushCyl(stIron, 0.025, 0.025, 0.36, 6, lx, ly + 0.24, lz);
      pushGeo(stIron, new THREE.ConeGeometry(0.19, 0.11, 10), lx, ly + 0.09, lz);
      pushGeo(stGlow, new THREE.SphereGeometry(0.135, 10, 8), lx, ly - 0.03, lz);
    }

    // 3g. Two-post framed vintage railway signboard with printed enamel plate ("海上小站"), rain-hood & lamp
    for (const sz of [-6.32, -4.78]) {
      pushBox(stDark, 0.12, 2.08, 0.12, 2.20, 2.65, sz);
      pushBox(stDark, 0.18, 0.16, 0.18, 2.20, 1.69, sz);
    }
    pushBox(stDark, 0.10, 0.80, 1.72, 2.20, 3.22, -5.55);
    pushBox(stWood, 0.28, 0.07, 1.88, 2.20, 3.65, -5.55);
    pushBox(stSign, 0.112, 0.64, 1.44, 2.20, 3.22, -5.55);
    const signTex = createStationSignTexture();
    const signFaceMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: new THREE.Color('#ffdcb0'),
      emissiveMap: signTex,
      emissiveIntensity: 0.28,
      roughness: 0.62,
      metalness: 0.04,
    });
    this.stationSignFaceMat = signFaceMat;
    const signFace = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.62), signFaceMat);
    signFace.position.set(2.260, 3.22, -5.55);
    signFace.rotation.y = Math.PI / 2;
    this.stationGroup.add(signFace);
    pushBox(stIron, 0.24, 0.035, 0.035, 2.30, 3.71, -5.55);
    pushGeo(stGlow, new THREE.SphereGeometry(0.065, 8, 6), 2.40, 3.67, -5.55);

    // 3h. Three-sided two-rail wooden safety railings (rear + both platform ends)
    pushBox(stWood, 0.10, 0.08, 13.80, -3.66, 2.54, 0);
    pushBox(stWood, 0.07, 0.06, 13.76, -3.66, 2.08, 0);
    for (let z = -6.86; z <= 6.87; z += 1.715) {
      pushBox(stDark, 0.09, 0.96, 0.09, -3.66, 2.09, z);
    }
    for (const endZ of [-6.86, 6.86]) {
      pushBox(stWood, 7.20, 0.08, 0.10, -0.10, 2.54, endZ);
      pushBox(stWood, 7.16, 0.06, 0.07, -0.10, 2.08, endZ);
      for (const rx of [-1.85, 0.0, 1.85, 3.50]) {
        pushBox(stDark, 0.09, 0.96, 0.09, rx, 2.09, endZ);
      }
    }

    for (const [b, m] of [
      [stWood, weatheredWoodMat],
      [stDark, darkWoodMat],
      [stIron, ironMat],
      [stGlow, this.stationGlowMat],
      [stSign, whiteTowerMat],
    ]) {
      const mesh = createMergedMesh(b, m);
      if (mesh) this.stationGroup.add(mesh);
    }
    this.group.add(this.stationGroup);

    // 4. Distant Circling Seagull Silhouettes (8 gulls in 1 InstancedMesh = 1 Draw Call, hidden at night)
    this._gullDummy = new THREE.Object3D();
    this._gullSpecs = [
      // 5 gulls circling smoothly around the coastal lighthouse reef
      { anchor: 'lighthouse', radiusX: 18.0, radiusZ: 22.0, baseY: 22.5, bobAmp: 1.6, speed: 0.28, phase: 0.2, scale: 1.05 },
      { anchor: 'lighthouse', radiusX: 25.0, radiusZ: 19.0, baseY: 26.0, bobAmp: 1.8, speed: 0.23, phase: 1.7, scale: 0.95 },
      { anchor: 'lighthouse', radiusX: 15.0, radiusZ: 26.0, baseY: 19.0, bobAmp: 1.3, speed: 0.31, phase: 3.1, scale: 0.90 },
      { anchor: 'lighthouse', radiusX: 29.0, radiusZ: 24.0, baseY: 29.5, bobAmp: 2.1, speed: 0.20, phase: 4.5, scale: 1.12 },
      { anchor: 'lighthouse', radiusX: 21.0, radiusZ: 16.0, baseY: 16.5, bobAmp: 1.1, speed: 0.34, phase: 5.4, scale: 0.86 },
      // 3 mid-sea gulls gliding gently off the right panoramic horizon
      { anchor: 'horizon', cx: 34.0, cz: -14.0, radiusX: 11.0, radiusZ: 24.0, baseY: 11.2, bobAmp: 1.4, speed: 0.22, phase: 0.9, scale: 0.92 },
      { anchor: 'horizon', cx: 44.0, cz: -28.0, radiusX: 14.0, radiusZ: 28.0, baseY: 14.5, bobAmp: 1.6, speed: 0.19, phase: 2.8, scale: 1.00 },
      { anchor: 'horizon', cx: 28.0, cz:  10.0, radiusX:  9.5, radiusZ: 19.0, baseY:  8.8, bobAmp: 1.1, speed: 0.26, phase: 4.9, scale: 0.84 },
    ];
    this.buildSeagulls();

    // 5. Asynchronous Bobbing Maritime Navigation Buoy (right sea, 520m cycle)
    this.buoyGroup = new THREE.Group();
    this.buoyGroup.position.set(CONFIG.landmarks.buoyX, 0.0, -180.0);
    const bRed = [], bIron = [];
    pushCyl(bRed, 1.05, 0.82, 0.72, 12, 0, 0.14, 0);
    pushCyl(bRed, 0.65, 1.02, 0.42, 12, 0, 0.68, 0);
    for (let a = 0; a < 4; a++) {
      const ang = (a / 4) * Math.PI * 2 + Math.PI * 0.25;
      pushCyl(bIron, 0.032, 0.042, 2.25, 6, Math.cos(ang) * 0.38, 1.85, Math.sin(ang) * 0.38, -Math.sin(ang) * 0.16, 0, Math.cos(ang) * 0.16);
    }
    pushCyl(bIron, 0.34, 0.34, 0.08, 10, 0, 2.86, 0);
    pushCyl(bIron, 0.24, 0.24, 0.12, 10, 0, 3.04, 0);
    for (const [b, m] of [[bRed, redStripeMat], [bIron, ironMat]]) {
      const mesh = createMergedMesh(b, m);
      if (mesh) this.buoyGroup.add(mesh);
    }
    this.buoyBeaconMat = new THREE.MeshStandardMaterial({
      color: '#a8ffcf',
      emissive: new THREE.Color('#34d399'),
      emissiveIntensity: 3.2,
      roughness: 0.2,
    });
    const buoyLantern = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), this.buoyBeaconMat);
    buoyLantern.position.set(0, 3.22, 0);
    this.buoyGroup.add(buoyLantern);
    this.group.add(this.buoyGroup);

    // 6. Asynchronous Distant Coastal Fishing Boat Silhouette (curved hull, slanted wheelhouse & rigging)
    this.boatGroup = new THREE.Group();
    this.boatGroup.position.set(CONFIG.landmarks.boatX, 0.0, -340.0);
    const btHull = [], btCab = [], btGlow = [];
    // Sculpted curved-bow wooden hull + raised bulwark rail & bow bollard
    pushGeo(btHull, createBoatHullGeo(8.8, 2.7, 1.18), 0, 0.0, 0);
    pushBox(btCab,  2.15, 0.14, 4.6, 0, 0.68, 0.6);
    pushCyl(btHull, 0.09, 0.10, 0.42, 8, 0, 1.15, -4.1);
    // Wheelhouse cabin with slanted nautical windshield, roof visor & exhaust stack
    pushBox(btCab,  1.68, 1.42, 2.10, 0, 1.40, 0.65);
    pushBox(btCab,  1.64, 1.28, 0.52, 0, 1.34, -0.52, 0.22, 0, 0);
    pushBox(btHull, 1.94, 0.14, 2.75, 0, 2.16, 0.48);
    pushCyl(btHull, 0.08, 0.09, 1.15, 8, 0.52, 2.68, 1.32);
    // Framed glowing cabin windows (side + windshield) & stern work deck rail
    pushBox(btGlow, 1.74, 0.46, 0.92, 0, 1.62, 0.35);
    pushBox(btHull, 1.78, 0.48, 0.06, 0, 1.62, 0.35);
    pushBox(btGlow, 1.24, 0.44, 0.18, 0, 1.62, -0.68, 0.22, 0, 0);
    // Wooden mast, cross-spreader, derrick boom, rigging stays & glowing masthead + fishing lamps
    pushCyl(btHull, 0.055, 0.095, 4.9, 8, 0, 3.20, -1.45);
    pushBox(btHull, 1.55, 0.06, 0.06, 0, 4.62, -1.45);
    pushCyl(btHull, 0.04, 0.055, 3.3, 6, 0, 3.72, 0.05, 1.28, 0, 0);
    pushBox(btHull, 0.024, 5.05, 0.024, 0, 3.30, -2.775, 0.5523, 0, 0);
    pushGeo(btGlow, new THREE.SphereGeometry(0.14, 8, 6), 0, 5.68, -1.45);
    pushCyl(btHull, 0.015, 0.015, 0.22, 6, 0, 4.08, 1.56);
    pushGeo(btGlow, new THREE.SphereGeometry(0.11, 8, 6), 0, 3.94, 1.56);
    for (const [b, m] of [[btHull, darkWoodMat], [btCab, weatheredWoodMat], [btGlow, warmGlowMat]]) {
      const mesh = createMergedMesh(b, m);
      if (mesh) this.boatGroup.add(mesh);
    }
    this.group.add(this.boatGroup);

    // 7. Occasional Night Sky Shooting Star Streak (0 Draw Calls 93% of the time, 1 tiny quad during 0.92s streak)
    this.meteorMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress: { value: 0.0 },
        uNightMask: { value: 0.0 },
      },
      vertexShader: METEOR_VERT,
      fragmentShader: METEOR_FRAG,
    });
    this.meteorMesh = new THREE.Mesh(new THREE.PlaneGeometry(34.0, 1.05), this.meteorMat);
    this.meteorMesh.visible = false;
    this.meteorMesh.frustumCulled = false;
    this._meteorStart = new THREE.Vector3();
    this._meteorDir = new THREE.Vector3();
    this._meteorFwd = new THREE.Vector3();
    this._meteorRight = new THREE.Vector3();
    this._meteorUp = new THREE.Vector3();
    this._meteorMat4 = new THREE.Matrix4();
    this._lastMeteorSlot = -1;
    this.group.add(this.meteorMesh);

    this.syncStationClockToRealTime();
  }

  syncStationClockToRealTime() {
    const now = new Date();
    const sec = now.getSeconds();
    if (sec === this._lastStationClockSec) return;
    this._lastStationClockSec = sec;
    const mins = now.getMinutes() + sec / 60.0;
    const hrs = (now.getHours() % 12) + mins / 60.0;
    // Station clock faces +X (viewer looks toward -X -> 3 o'clock is -Z -> clockwise around +X is negative)
    this.stationMinuteHand.rotation.x = -(mins / 60.0) * Math.PI * 2.0;
    this.stationHourHand.rotation.x = -(hrs / 12.0) * Math.PI * 2.0;
  }

  buildSeagulls() {
    // Graceful 10-triangle swept gull silhouette (local +Z = forward, ±X = wingspan)
    const verts = new Float32Array([
      // Slender body diamond (2 triangles)
      0.00, 0.02,  0.34,  -0.06, 0.00,  0.04,   0.06, 0.00,  0.04,
      0.00, 0.01, -0.32,   0.06, 0.00,  0.04,  -0.06, 0.00,  0.04,
      // Right inner wing (2 triangles)
      0.05, 0.01,  0.10,   0.38, 0.04,  0.06,   0.05, 0.00, -0.10,
      0.38, 0.04,  0.06,   0.38, 0.02, -0.07,   0.05, 0.00, -0.10,
      // Right outer wing tapering back (2 triangles)
      0.38, 0.04,  0.06,   0.80, 0.00, -0.14,   0.38, 0.02, -0.07,
      0.80, 0.00, -0.14,   0.74, 0.00, -0.20,   0.38, 0.02, -0.07,
      // Left inner wing (2 triangles)
     -0.05, 0.01,  0.10,  -0.05, 0.00, -0.10,  -0.38, 0.04,  0.06,
     -0.38, 0.04,  0.06,  -0.05, 0.00, -0.10,  -0.38, 0.02, -0.07,
      // Left outer wing tapering back (2 triangles)
     -0.38, 0.04,  0.06,  -0.38, 0.02, -0.07,  -0.80, 0.00, -0.14,
     -0.80, 0.00, -0.14,  -0.38, 0.02, -0.07,  -0.74, 0.00, -0.20,
    ]);
    const gullGeo = new THREE.BufferGeometry();
    gullGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));

    const count = this._gullSpecs.length;
    const phases = new Float32Array(count);
    const flapSpeeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      phases[i] = this._gullSpecs[i].phase * 1.3;
      flapSpeeds[i] = 4.6 + (i % 3) * 0.55;
    }
    gullGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    gullGeo.setAttribute('aFlapSpeed', new THREE.InstancedBufferAttribute(flapSpeeds, 1));

    this.gullMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSunColor: { value: new THREE.Color('#ffaa66') },
        uSkyHorizonColor: { value: new THREE.Color('#e88a68') },
        uOpacity: { value: 0.92 },
      },
      vertexShader: GULL_VERT,
      fragmentShader: GULL_FRAG,
    });

    this.gullsMesh = new THREE.InstancedMesh(gullGeo, this.gullMat, count);
    this.gullsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.gullsMesh.frustumCulled = false;
    this.group.add(this.gullsMesh);
  }

  triggerStationAck(elapsed) {
    this._stationAckStart = elapsed;
  }

  setPoleShadowEnabled(enabled) {
    if (this._poleShadowEnabled === enabled) return;
    this._poleShadowEnabled = enabled;
    for (const mesh of this.poleShadowMeshes) {
      mesh.castShadow = enabled;
    }
  }

  update(elapsed, distance, timeOfDay, sunColor = null, horizonColor = null, atStation = false) {
    // Seamless modular scroll along +Z matching uDistance
    this.poleCorridor.position.z = distance % CONFIG.landmarks.poleSpacing;

    const lhSpan = CONFIG.landmarks.lighthouseSpan;
    const lhZ = ((distance + 210.0) % lhSpan) + CONFIG.landmarks.lighthouseMinZ;
    this.lighthouseGroup.position.z = lhZ;
    const beaconAngle = elapsed * 0.52;
    this.lighthouseBeacon.rotation.y = beaconAngle;
    const beamNightVis = THREE.MathUtils.smoothstep(timeOfDay, 0.20, 0.85);
    this.lhBeamMat.uniforms.uIntensity.value = THREE.MathUtils.lerp(0.16, 0.62, beamNightVis);

    // Exact geometric alignment between dual rotating lighthouse beams and the train carriage at (0, 0)
    const lhX = this.lighthouseGroup.position.x;
    const lhDist = Math.hypot(lhX, lhZ);
    const distAtten = 1.0 - THREE.MathUtils.smoothstep(lhDist, 74.0, 175.0);
    if (distAtten > 0.005) {
      const bx = Math.cos(beaconAngle);
      const bz = -Math.sin(beaconAngle);
      const align = Math.abs((bx * (-lhX) + bz * (-lhZ)) / Math.max(lhDist, 1.0));
      const beamLobe = Math.pow(Math.max(align, 0.0), 16.0);
      this.lighthouseSweepIntensity = beamLobe * distAtten * THREE.MathUtils.lerp(0.28, 1.0, beamNightVis);
    } else {
      this.lighthouseSweepIntensity = 0.0;
    }

    const stSpan = CONFIG.landmarks.stationSpan;
    this.stationGroup.position.z = ((distance + 440.0) % stSpan) + CONFIG.landmarks.stationMinZ;
    this.syncStationClockToRealTime();

    // Bobbing maritime navigation buoy (520m cycle, blinking emerald beacon)
    const buoySpan = CONFIG.landmarks.buoySpan;
    this.buoyGroup.position.z = ((distance + 95.0) % buoySpan) + CONFIG.landmarks.buoyMinZ;
    this.buoyGroup.position.y = Math.sin(elapsed * 1.45 + 0.7) * 0.14;
    this.buoyGroup.rotation.z = Math.sin(elapsed * 1.15) * 0.13;
    this.buoyGroup.rotation.x = Math.cos(elapsed * 0.92) * 0.09;
    const flashCycle = (elapsed * 0.34) % 1.0;
    const beaconFlash = flashCycle < 0.16 ? Math.sin((flashCycle / 0.16) * Math.PI) : 0.0;
    this.buoyBeaconMat.emissiveIntensity = THREE.MathUtils.lerp(0.35, 4.6, beaconFlash) * THREE.MathUtils.lerp(0.45, 1.0, beamNightVis);

    // Distant coastal fishing boat silhouette (930m cycle + gentle slow drift & wave roll)
    const boatSpan = CONFIG.landmarks.boatSpan;
    this.boatGroup.position.z = ((distance * 0.88 + 610.0) % boatSpan) + CONFIG.landmarks.boatMinZ;
    this.boatGroup.position.y = Math.sin(elapsed * 0.85 + 2.1) * 0.18;
    this.boatGroup.rotation.z = Math.sin(elapsed * 0.72 + 1.1) * 0.055;
    this.boatGroup.rotation.x = Math.cos(elapsed * 0.62) * 0.032;

    // Occasional night shooting star (every 13.5s, visible for 0.92s when nightVis > 0.12)
    const nightVis = THREE.MathUtils.smoothstep(timeOfDay, 0.56, 0.88);
    const meteorPeriod = 13.5;
    const meteorDur = 0.92;
    const meteorSlot = Math.floor(elapsed / meteorPeriod);
    const meteorAge = elapsed - meteorSlot * meteorPeriod;
    const meteorActive = nightVis > 0.12 && meteorAge < meteorDur;
    this.meteorMesh.visible = meteorActive;
    if (meteorActive) {
      if (meteorSlot !== this._lastMeteorSlot) {
        this._lastMeteorSlot = meteorSlot;
        const h1 = Math.abs(Math.sin(meteorSlot * 12.9898) * 43758.5453) % 1.0;
        const h2 = Math.abs(Math.sin(meteorSlot * 78.233 + 1.7) * 24634.6345) % 1.0;
        const h3 = Math.abs(Math.sin(meteorSlot * 37.719 + 4.3) * 19283.1234) % 1.0;
        // Favor panoramic right & rear-right night sky hemisphere so passengers catch it naturally
        const azim = THREE.MathUtils.lerp(-0.95, 1.35, h1);
        const elev = THREE.MathUtils.lerp(0.24, 0.56, h2);
        const rad = 410.0;
        this._meteorStart.set(
          Math.cos(elev) * Math.cos(azim) * rad,
          Math.sin(elev) * rad,
          Math.cos(elev) * Math.sin(azim) * rad
        );
        const dirSign = h3 > 0.5 ? 1.0 : -1.0;
        this._meteorDir.set(
          -Math.sin(azim) * dirSign * 0.78,
          -0.46 - 0.22 * h3,
          Math.cos(azim) * dirSign * 0.78
        ).normalize();
      }
      const prog = meteorAge / meteorDur;
      this.meteorMesh.position.copy(this._meteorStart).addScaledVector(this._meteorDir, prog * 115.0);
      // Exact right-handed billboard basis: local +X leads along flight direction, +Z faces carriage
      this._meteorFwd.set(0, 2.0, 0).sub(this.meteorMesh.position).normalize();
      this._meteorRight.copy(this._meteorDir).addScaledVector(this._meteorFwd, -this._meteorDir.dot(this._meteorFwd)).normalize();
      this._meteorUp.crossVectors(this._meteorFwd, this._meteorRight).normalize();
      this._meteorMat4.makeBasis(this._meteorRight, this._meteorUp, this._meteorFwd);
      this.meteorMesh.quaternion.setFromRotationMatrix(this._meteorMat4);
      this.meteorMat.uniforms.uProgress.value = prog;
      this.meteorMat.uniforms.uNightMask.value = nightVis;
    }

    // Floating sea station eaves lanterns glow warmer on docking and answer train whistles with a gentle double-pulse
    const baseEmissive = THREE.MathUtils.lerp(2.1, 3.0, THREE.MathUtils.smoothstep(timeOfDay, 0.20, 0.80));
    const dockBoost = atStation ? (0.75 + 0.28 * Math.sin(elapsed * 2.2)) : 0.0;
    const ackAge = elapsed - this._stationAckStart;
    const ackPulse = (ackAge >= 0 && ackAge < 2.4)
      ? Math.pow(Math.sin((ackAge / 2.4) * Math.PI * 2.0), 2.0) * 1.85 * (1.0 - ackAge / 2.4)
      : 0.0;
    this.stationGlowMat.emissiveIntensity = baseEmissive + dockBoost + ackPulse;
    this.stationClockDialMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 1.25, beamNightVis) + dockBoost * 0.25;
    this.stationSignFaceMat.emissiveIntensity = THREE.MathUtils.lerp(0.10, 0.42, beamNightVis);

    // Distant seagulls soar during sunset & twilight and roost out of sight in deep night
    const gullVis = 1.0 - THREE.MathUtils.smoothstep(timeOfDay, 0.52, 0.72);
    this.gullsMesh.visible = gullVis > 0.02;
    if (this.gullsMesh.visible) {
      this.gullMat.uniforms.uTime.value = elapsed;
      this.gullMat.uniforms.uOpacity.value = gullVis * 0.92;
      if (sunColor) this.gullMat.uniforms.uSunColor.value.copy(sunColor);
      if (horizonColor) this.gullMat.uniforms.uSkyHorizonColor.value.copy(horizonColor);

      const lhX = this.lighthouseGroup.position.x;
      const lhZ = this.lighthouseGroup.position.z;
      const dummy = this._gullDummy;

      for (let i = 0; i < this._gullSpecs.length; i++) {
        const g = this._gullSpecs[i];
        const ang = elapsed * g.speed + g.phase;
        const cx = g.anchor === 'lighthouse' ? lhX : g.cx;
        const cz = g.anchor === 'lighthouse' ? lhZ : g.cz;

        const x = cx + Math.cos(ang) * g.radiusX;
        const z = cz + Math.sin(ang) * g.radiusZ;
        const y = g.baseY + Math.sin(ang * 2.0 + g.phase) * g.bobAmp;

        // Tangent velocity for heading yaw + gentle inward banking roll
        const vx = -Math.sin(ang) * g.radiusX;
        const vz =  Math.cos(ang) * g.radiusZ;
        const yaw = Math.atan2(vx, vz);

        dummy.position.set(x, y, z);
        dummy.rotation.set(0, yaw, 0.22);
        dummy.scale.setScalar(g.scale);
        dummy.updateMatrix();
        this.gullsMesh.setMatrixAt(i, dummy.matrix);
      }
      this.gullsMesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    disposeObject3D(this.group);
  }
}
