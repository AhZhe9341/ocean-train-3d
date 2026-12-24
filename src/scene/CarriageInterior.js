import * as THREE from 'three';
import {
  WINDOW_GLASS_FRAG,
  GOD_RAYS_FRAG,
  LIGHTHOUSE_BEAM_FRAG,
  DUST_VERT,
  DUST_FRAG,
  SPRAY_VERT,
  SPRAY_FRAG,
  RAIN_VERT,
  RAIN_FRAG,
  TEA_STEAM_VERT,
  TEA_STEAM_FRAG,
} from '../shaders/carriage.js';
import {
  pushGeo,
  pushBox,
  pushCyl,
  createMergedMesh,
  cloneTextureRepeat,
  createMahoganyPBR,
  createFloorWithContactAO,
  createEmeraldVelvetPBR,
  createRoundedCushionGeo,
  createArchedVaultGeo,
  createArchLunetteGeo,
  createLinenCurtainPBR,
  createSweptCurtainGeo,
  createArmrestGeo,
  createClockDialTexture,
  disposeObject3D,
} from './materials.js';

export class CarriageInterior {
  constructor() {
    this.group = new THREE.Group();
    this.mainCarGroup = new THREE.Group();
    this.frontCarGroup = new THREE.Group();
    this.group.add(this.mainCarGroup);
    this.glassScene = new THREE.Scene(); // Dedicated refractive glass + interior god-rays overlay
    this.straps = [];
    this._strapDummy = new THREE.Object3D();
    this._pendants = [
      { z: -2.8, angleZ: 0, velZ: 0, angleX: 0, velX: 0, phase: 0.4 },
      { z:  2.8, angleZ: 0, velZ: 0, angleX: 0, velX: 0, phase: 1.9 },
    ];
    this._godRayZ = [-4.8, -2.4, 0.0, 2.4, 4.8];
    this._lastGodRayAngle = -1;
    this._lastClockSec = -1;
    this._teaRippleImpulse = 0.0;
    this._teaSteamBoost = 0.0;

    // Lightweight world-space interaction boxes (0 draw calls, exact ray-box testing on click)
    this.interactiveBoxes = [
      { id: 'tea',  box: new THREE.Box3(new THREE.Vector3(0.96, 1.22, 1.19),  new THREE.Vector3(1.16, 1.38, 1.38)) },
      { id: 'book', box: new THREE.Box3(new THREE.Vector3(0.83, 1.21, 1.01),  new THREE.Vector3(1.14, 1.34, 1.24)) },
      { id: 'door', box: new THREE.Box3(new THREE.Vector3(0.28, 1.32, -7.06), new THREE.Vector3(0.58, 1.78, -6.76)) },
    ];

    const mahogany = createMahoganyPBR();
    const longMahogany = mahogany.clone();
    longMahogany.map = cloneTextureRepeat(mahogany.map, 12, 1.5);
    longMahogany.roughnessMap = cloneTextureRepeat(mahogany.roughnessMap, 12, 1.5);
    longMahogany.bumpMap = cloneTextureRepeat(mahogany.bumpMap, 12, 1.5);

    const darkMahogany = mahogany.clone();
    darkMahogany.color = new THREE.Color('#6b4d3e');

    const floorMat = createFloorWithContactAO();
    const velvet = createEmeraldVelvetPBR();
    const agedBrass = new THREE.MeshStandardMaterial({
      color: '#c29c52',
      metalness: 0.88,
      roughness: 0.28,
    });
    const darkIron = new THREE.MeshStandardMaterial({
      color: '#1b1d22',
      metalness: 0.72,
      roughness: 0.45,
    });
    const rubberMat = new THREE.MeshStandardMaterial({
      color: '#17161a',
      roughness: 0.92,
      metalness: 0.05,
    });
    const creamCeiling = new THREE.MeshStandardMaterial({
      color: '#d8cbb8',
      roughness: 0.78,
      metalness: 0.02,
    });
    this.curtainUniforms = {
      uTime: { value: 0 },
      uBreeze: { value: 0.45 },
    };
    const linenCurtainMat = createLinenCurtainPBR();
    linenCurtainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.curtainUniforms.uTime;
      shader.uniforms.uBreeze = this.curtainUniforms.uBreeze;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uBreeze;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float cDrop = clamp((2.83 - transformed.y) / 1.22, 0.0, 1.0);
          float cTiePin = 1.0 - 0.84 * exp(-pow(max(abs(cDrop - 0.64) / 0.13, 1e-4), 2.0));
          float cEdgeFree = smoothstep(0.05, 0.95, uv.x);
          float cDraft = 0.55 + 0.90 * smoothstep(-3.0, 6.2, transformed.z);
          float cSide = transformed.x >= 0.0 ? 1.0 : -1.0;
          float cWave1 = sin(uTime * 2.15 + transformed.z * 0.90 - cDrop * 3.8);
          float cWave2 = cos(uTime * 3.40 + transformed.z * 1.85 - cDrop * 5.6) * 0.45;
          float cAmp = smoothstep(0.0, 0.18, cDrop) * cTiePin * (0.35 + 0.65 * cEdgeFree) * cDraft * uBreeze;
          transformed.x -= cSide * (0.014 + 0.024 * cWave1 + 0.011 * cWave2) * cAmp;
          transformed.z += (0.014 * cWave1 + 0.008 * cWave2) * cAmp;`
        );
    };
    const lampBulbMat = new THREE.MeshStandardMaterial({
      color: '#fff4da',
      emissive: new THREE.Color('#ffb866'),
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    this.lampBulbMat = lampBulbMat;
    this._baseLampColor = new THREE.Color('#ffb86c');
    const tailLampMat = new THREE.MeshStandardMaterial({
      color: '#ff6e48',
      emissive: new THREE.Color('#ff3e1c'),
      emissiveIntensity: 2.4,
      roughness: 0.25,
    });
    const doorGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#d8e4ec',
      transparent: true,
      opacity: 0.20,
      roughness: 0.14,
      metalness: 0.06,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Static merge buckets for main carriage + walkable rear balcony
    const bMahog = [];
    const bLongMahog = [];
    const bDarkMahog = [];
    const bVelvet = [];
    const bBrass = [];
    const bIron = [];
    const bCeiling = [];
    const bCurtain = [];
    const bLamp = [];
    const bTailLamp = [];
    const bRubber = [];

    // 1. Main Carriage Floor (with Baked Contact AO) & Paneled Ceiling
    const mainFloor = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.14, 14.0), floorMat);
    mainFloor.position.set(0, 0.55, 0);
    mainFloor.receiveShadow = true;
    this.mainCarGroup.add(mainFloor);

    // Gracefully arched barrel-vault ceiling (springs from y=2.95 at side walls to y=3.22 apex)
    pushGeo(bCeiling, createArchedVaultGeo(1.44, 0.27, 0.12, 14.0, 14), 0, 2.95, 0);
    // Longitudinal wooden ceiling spine strip & decorative arched cross-ribs
    pushBox(bMahog, 0.16, 0.045, 13.9, 0, 3.205, 0);
    for (let z = -6.0; z <= 6.0; z += 2.4) {
      pushGeo(bMahog, createArchedVaultGeo(1.36, 0.26, 0.075, 0.15, 12), 0, 2.915, z);
    }

    // 2. Symmetric Left (-X) & Right (+X) Panoramic Windows, Rounded Velvet Seats, Luggage Racks & Curtains
    for (const side of [1, -1]) {
      pushBox(bLongMahog, 0.14, 0.94, 14.0, side * 1.36, 1.06, 0);
      pushBox(bLongMahog, 0.16, 0.26, 14.0, side * 1.36, 2.94, 0);
      pushBox(bLongMahog, 0.24, 0.055, 13.8, side * 1.30, 1.54, 0);

      // Decorative cove crown molding cornice & lower baseboard trim along both walls
      pushBox(bMahog, 0.08, 0.07, 13.8, side * 1.26, 2.86, 0);
      pushBox(bDarkMahog, 0.05, 0.10, 13.8, side * 1.28, 0.67, 0);
      // Continuous brass curtain rod spanning all panoramic windows beneath the upper cornice
      pushCyl(bBrass, 0.010, 0.010, 12.6, 10, side * 1.245, 2.845, 0, Math.PI / 2, 0, 0);

      for (let z = -6.0; z <= 6.0; z += 2.4) {
        // Molded window pillar with decorative capital, plinth blocks & brass curtain rod bracket
        pushBox(bMahog, 0.18, 1.52, 0.22, side * 1.36, 2.26, z);
        pushBox(bDarkMahog, 0.20, 0.07, 0.26, side * 1.34, 2.80, z);
        pushBox(bDarkMahog, 0.20, 0.07, 0.26, side * 1.34, 1.59, z);
        pushBox(bBrass, 0.055, 0.024, 0.026, side * 1.265, 2.845, z);

        // Swept-back pleated linen curtains framing each panoramic window + 5 brass rings + tieback loop & tassel
        for (const zDir of [-1, 1]) {
          const anchorZ = z + zDir * 0.11;
          if (anchorZ + zDir * 0.46 < -6.15 || anchorZ + zDir * 0.46 > 6.15) continue;
          pushGeo(bCurtain, createSweptCurtainGeo(side, zDir, 0.46, 0.13, 0.22, 1.22, 22, 14), side * 1.245, 2.220, anchorZ);

          // 5 visible brass curtain rings threaded around the curtain rod along the top header
          for (let r = 0; r < 5; r++) {
            const ringZ = anchorZ + zDir * (0.035 + r * 0.102);
            pushGeo(bBrass, new THREE.TorusGeometry(0.018, 0.0042, 6, 12), side * 1.245, 2.845, ringZ);
          }

          // Golden brass tieback strap cinching the curtain waist (y = 2.05m) back to pillar hook + hanging tassel
          const tieZ = anchorZ + zDir * 0.068;
          pushBox(bBrass, 0.068, 0.028, 0.145, side * 1.225, 2.05, tieZ);
          pushCyl(bBrass, 0.012, 0.012, 0.035, 8, side * 1.255, 2.05, anchorZ - zDir * 0.01, 0, 0, Math.PI / 2);
          pushGeo(bBrass, new THREE.SphereGeometry(0.014, 8, 6), side * 1.195, 2.02, anchorZ + zDir * 0.132);
          pushGeo(bBrass, new THREE.ConeGeometry(0.016, 0.055, 8), side * 1.195, 1.975, anchorZ + zDir * 0.132);
        }

        // Luggage rack brass bracket bolted directly into each structural window pillar (zero curtain collision!)
        pushBox(bBrass, 0.36, 0.018, 0.028, side * 1.11, 2.70, z);
        pushBox(bBrass, 0.024, 0.18, 0.034, side * 1.275, 2.62, z);
        pushBox(bBrass, 0.30, 0.014, 0.018, side * 1.14, 2.62, z, 0, 0, -side * 0.56);

        // Ornate brass wall sconce: rosette backplate, curved neck, tulip socket cup & frosted globe
        pushCyl(bBrass, 0.044, 0.044, 0.018, 12, side * 1.275, 2.13, z, 0, 0, Math.PI / 2);
        pushBox(bBrass, 0.068, 0.018, 0.018, side * 1.24, 2.13, z);
        pushCyl(bBrass, 0.012, 0.016, 0.095, 8, side * 1.21, 2.17, z);
        pushCyl(bBrass, 0.032, 0.016, 0.035, 10, side * 1.21, 2.225, z);
        pushGeo(bLamp, new THREE.SphereGeometry(0.046, 12, 10), side * 1.21, 2.275, z);
      }

      // Brass window latches & triple overhead luggage rack bars
      for (let z = -4.8; z <= 4.8; z += 2.4) {
        pushBox(bBrass, 0.032, 0.045, 0.09, side * 1.24, 1.58, z);
        pushCyl(bBrass, 0.012, 0.012, 0.06, 8, side * 1.22, 1.58, z, Math.PI / 2, 0, 0);
      }
      pushCyl(bBrass, 0.015, 0.015, 13.2, 10, side * 0.95, 2.70, 0, Math.PI / 2, 0, 0);
      pushCyl(bBrass, 0.010, 0.010, 13.2, 8, side * 1.06, 2.70, 0, Math.PI / 2, 0, 0);
      pushCyl(bBrass, 0.010, 0.010, 13.2, 8, side * 1.17, 2.70, 0, Math.PI / 2, 0, 0);

      // Rounded Emerald Velvet Bench Seats with Sculpted Scrolled Mahogany Armrests & Plinth Trim
      for (let z = -4.8; z <= 4.8; z += 2.4) {
        pushBox(bDarkMahog, 0.58, 0.36, 1.92, side * 0.98, 0.80, z);
        pushBox(bMahog,     0.60, 0.05, 1.94, side * 0.97, 0.96, z);
        pushBox(bBrass,     0.016, 0.035, 1.88, side * 0.68, 0.65, z);
        pushGeo(bVelvet, createRoundedCushionGeo(0.60, 0.14, 1.88, 0.055), side * 0.95, 1.04, z);
        pushGeo(bVelvet, createRoundedCushionGeo(0.14, 0.54, 1.88, 0.055), side * 1.21, 1.34, z, 0, 0, -side * 0.1);
        // Sculpted curved-scroll armrests + brass armrest nose caps
        for (const aOff of [-0.98, 0.98]) {
          pushGeo(bMahog, createArmrestGeo(0.56, 0.24, 0.048, side), side * 0.98, 1.14, z + aOff);
          pushCyl(bBrass, 0.018, 0.018, 0.068, 8, side * 0.72, 1.23, z + aOff, Math.PI / 2, 0, 0);
        }
      }

      // Overhead Brass Handrail anchored to arched ceiling ribs by vertical brass stanchion hangers
      pushCyl(bBrass, 0.018, 0.018, 12.4, 12, side * 0.62, 2.74, 0, Math.PI / 2, 0, 0);
      for (let z = -6.0; z <= 6.0; z += 2.4) {
        pushCyl(bBrass, 0.012, 0.012, 0.42, 8, side * 0.62, 2.95, z);
        pushCyl(bBrass, 0.034, 0.028, 0.028, 10, side * 0.62, 3.14, z);
        pushCyl(bBrass, 0.025, 0.025, 0.036, 10, side * 0.62, 2.74, z, Math.PI / 2, 0, 0);
      }
      for (let z = -4.8; z <= 4.8; z += 1.2) {
        this.straps.push({
          pos: new THREE.Vector3(side * 0.62, 2.74, z),
          angleZ: 0,
          velZ: 0,
          angleX: 0,
          velX: 0,
          phase: z * 0.7 + side,
        });
      }
    }

    const leatherMat = new THREE.MeshStandardMaterial({ color: '#4a2515', roughness: 0.72 });
    const ringMat = new THREE.MeshStandardMaterial({ color: '#dcd0ba', roughness: 0.42 });
    const strapGeo = new THREE.BoxGeometry(0.024, 0.28, 0.008);
    strapGeo.translate(0, -0.14, 0);
    const ringGeo = new THREE.TorusGeometry(0.068, 0.011, 10, 20);
    ringGeo.translate(0, -0.34, 0);

    this.strapInstanced = new THREE.InstancedMesh(strapGeo, leatherMat, this.straps.length);
    this.ringInstanced = new THREE.InstancedMesh(ringGeo, ringMat, this.straps.length);
    this.strapInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.strapInstanced.frustumCulled = false;
    this.ringInstanced.frustumCulled = false;
    for (let i = 0; i < this.straps.length; i++) {
      this._strapDummy.position.copy(this.straps[i].pos);
      this._strapDummy.rotation.set(0, 0, 0);
      this._strapDummy.updateMatrix();
      this.strapInstanced.setMatrixAt(i, this._strapDummy.matrix);
      this.ringInstanced.setMatrixAt(i, this._strapDummy.matrix);
    }
    this.strapInstanced.instanceMatrix.needsUpdate = true;
    this.ringInstanced.instanceMatrix.needsUpdate = true;
    this.mainCarGroup.add(this.strapInstanced, this.ringInstanced);

    // 3. Front Bulkhead (z = -6.95): Clear Mullioned Glass Door + Arched Vault Lunette Transom
    pushBox(bDarkMahog, 0.92, 2.46, 0.16, -0.99, 1.85, -6.95);
    pushBox(bDarkMahog, 0.92, 2.46, 0.16,  0.99, 1.85, -6.95);
    pushBox(bDarkMahog, 1.06, 0.42, 0.16,  0.00, 2.87, -6.95);
    pushGeo(bDarkMahog, createArchLunetteGeo(1.42, 0.28, 0.16, 12), 0.00, 2.95, -6.95);
    pushBox(bMahog, 0.07, 2.08, 0.20, -0.52, 1.66, -6.95);
    pushBox(bMahog, 0.07, 2.08, 0.20,  0.52, 1.66, -6.95);
    pushBox(bMahog, 1.12, 0.07, 0.20,  0.00, 2.68, -6.95);
    // Brushed brass floor threshold sill plate at front doorway
    pushBox(bBrass, 0.98, 0.024, 0.22, 0.00, 0.632, -6.95);

    // Closed vintage mahogany sliding door leaf recessed cleanly inside the jambs (z = -6.96)
    // Left & right full-height vertical stiles
    pushBox(bMahog, 0.095, 2.025, 0.065, -0.4375, 1.6325, -6.96);
    pushBox(bMahog, 0.095, 2.025, 0.065,  0.4375, 1.6325, -6.96);
    // Top rail, molded mid waist rail & bottom kick rail
    pushBox(bMahog, 0.78,  0.11,  0.065,  0.00,   2.590,  -6.96);
    pushBox(bMahog, 0.78,  0.11,  0.072,  0.00,   1.445,  -6.96);
    pushBox(bMahog, 0.78,  0.14,  0.065,  0.00,   0.690,  -6.96);
    // Recessed darker mahogany lower wainscot panel
    pushBox(bDarkMahog, 0.78, 0.63, 0.036, 0.00,  1.075,  -6.96);
    // Window mullions anchored squarely into stiles, waist rail & top rail (zero floating gaps)
    pushBox(bMahog, 0.032, 1.045, 0.044,  0.00,   2.0175, -6.96);
    pushBox(bMahog, 0.79,  0.032, 0.044,  0.00,   2.180,  -6.96);
    // 3D brass D-shaped pull handle mounted squarely on the right vertical door stile
    pushBox(bBrass, 0.042, 0.30,  0.012,  0.4375, 1.54,   -6.922);
    pushBox(bBrass, 0.020, 0.22,  0.022,  0.4375, 1.54,   -6.882);
    pushBox(bBrass, 0.020, 0.022, 0.042,  0.4375, 1.64,   -6.902);
    pushBox(bBrass, 0.020, 0.022, 0.042,  0.4375, 1.44,   -6.902);

    const frontDoorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.79, 1.045), doorGlassMat);
    frontDoorGlass.position.set(0, 2.0175, -6.96);
    this.mainCarGroup.add(frontDoorGlass);

    // Front Rubber Accordion Gangway Archway (open center so you see into front carriage!)
    pushBox(bRubber, 0.16, 2.18, 0.82, -0.58, 1.72, -7.42);
    pushBox(bRubber, 0.16, 2.18, 0.82,  0.58, 1.72, -7.42);
    pushBox(bRubber, 1.32, 0.18, 0.82,  0.00, 2.78, -7.42);
    pushBox(bIron,   1.16, 0.08, 0.84,  0.00, 0.60, -7.42);

    // 4. Rear Bulkhead (z = +6.95): True Open "ㄇ" Archway + Arched Vault Lunette + Permanently Slid-Open Glass Door
    pushBox(bDarkMahog, 0.91, 2.46, 0.16, -0.995, 1.85, 6.95);
    pushBox(bDarkMahog, 0.91, 2.46, 0.16,  0.995, 1.85, 6.95);
    pushBox(bDarkMahog, 1.08, 0.36, 0.16,  0.00,  2.90, 6.95);
    pushGeo(bDarkMahog, createArchLunetteGeo(1.42, 0.28, 0.16, 12), 0.00, 2.95, 6.95);
    // Molded mahogany doorway jambs & lintel trim
    pushBox(bMahog, 0.07, 2.12, 0.20, -0.54, 1.68, 6.95);
    pushBox(bMahog, 0.07, 2.12, 0.20,  0.54, 1.68, 6.95);
    pushBox(bMahog, 1.16, 0.07, 0.20,  0.00, 2.72, 6.95);
    // Brushed brass floor threshold sill plate & upper sliding door rail (cleanly inside exterior wall x >= -1.28)
    pushBox(bBrass, 1.06, 0.024, 0.22, 0.00, 0.632, 6.95);
    pushBox(bIron,  1.88, 0.045, 0.05, -0.34, 2.76, 6.83);

    // Permanently Slid-Open Mahogany-Framed Glass Door (matching front door recessed wainscot, rollers & D-handle)
    pushBox(bMahog, 0.09,  2.04, 0.06,  -1.315, 1.66, 6.83);
    pushBox(bMahog, 0.09,  2.04, 0.06,  -0.565, 1.66, 6.83);
    pushBox(bMahog, 0.66,  0.10, 0.06,  -0.94,  2.63, 6.83);
    pushBox(bMahog, 0.66,  0.10, 0.068, -0.94,  1.45, 6.83);
    pushBox(bMahog, 0.66,  0.14, 0.06,  -0.94,  0.71, 6.83);
    pushBox(bDarkMahog, 0.66, 0.64, 0.036, -0.94, 1.09, 6.83);
    pushBox(bMahog, 0.032, 1.08, 0.042, -0.94,  2.04, 6.83);
    pushBox(bMahog, 0.68,  0.032, 0.042, -0.94, 2.20, 6.83);
    // Iron overhead roller hangers connecting door top rail to sliding track
    for (const rx of [-1.20, -0.68]) {
      pushBox(bIron, 0.042, 0.11, 0.068, rx, 2.715, 6.83);
    }
    // 3D brass D-shaped pull handle on the right stile facing cabin (-Z)
    pushBox(bBrass, 0.040, 0.28,  0.012, -0.565, 1.54, 6.794);
    pushBox(bBrass, 0.018, 0.20,  0.020, -0.565, 1.54, 6.758);
    pushBox(bBrass, 0.018, 0.020, 0.038, -0.565, 1.63, 6.776);
    pushBox(bBrass, 0.018, 0.020, 0.038, -0.565, 1.45, 6.776);

    const rearSlidingDoorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 1.08), doorGlassMat);
    rearSlidingDoorGlass.position.set(-0.94, 2.04, 6.83);
    this.mainCarGroup.add(rearSlidingDoorGlass);

    // Warm interior spill light illuminating the wooden balcony threshold
    this.doorwaySpill = new THREE.PointLight('#ffaa58', 1.35, 4.8, 1.8);
    this.doorwaySpill.position.set(0, 2.48, 7.22);
    this.mainCarGroup.add(this.doorwaySpill);

    // 5. Walkable Rear Open-Air Observation Deck (z ∈ [7.0, 10.6])
    pushBox(bDarkMahog, 2.72, 0.14, 3.65, 0, 0.55, 8.80);
    pushBox(bIron,      2.76, 0.12, 3.70, 0, 0.44, 8.80);
    // Arched canopy roof overhang matching cabin barrel vault + decorative wrought-iron support posts & corner braces
    pushGeo(bDarkMahog, createArchedVaultGeo(1.44, 0.27, 0.11, 1.42, 14), 0, 2.95, 7.68);
    pushGeo(bMahog, createArchedVaultGeo(1.44, 0.27, 0.055, 0.10, 14), 0, 2.92, 8.36);
    for (const sx of [-1, 1]) {
      pushCyl(bIron, 0.036, 0.042, 2.38, 10, sx * 1.26, 1.80, 8.22);
      pushCyl(bBrass, 0.056, 0.056, 0.06, 10, sx * 1.26, 2.92, 8.22);
      pushBox(bIron, 0.03, 0.03, 0.42, sx * 1.26, 2.82, 8.05, 0.72, 0, 0);
    }

    // Wrap-around mahogany & wrought-iron observation railing with decorative upper frieze rings
    pushBox(bMahog, 0.095, 0.06, 3.60, -1.28, 1.58, 8.80);
    pushBox(bMahog, 0.095, 0.06, 3.60,  1.28, 1.58, 8.80);
    pushBox(bMahog, 2.68,  0.06, 0.095, 0.00, 1.58, 10.54);
    pushBox(bIron,  0.038, 0.032, 3.54, -1.28, 1.38, 8.80);
    pushBox(bIron,  0.038, 0.032, 3.54,  1.28, 1.38, 8.80);
    pushBox(bIron,  2.60,  0.032, 0.038, 0.00, 1.38, 10.54);
    pushBox(bIron,  0.04, 0.04, 3.54, -1.28, 0.78, 8.80);
    pushBox(bIron,  0.04, 0.04, 3.54,  1.28, 0.78, 8.80);
    pushBox(bIron,  2.60, 0.04, 0.04,  0.00, 0.78, 10.54);

    for (let z = 7.2; z <= 10.54; z += 0.42) {
      pushCyl(bIron, 0.015, 0.015, 0.94, 8, -1.28, 1.09, z);
      pushCyl(bIron, 0.015, 0.015, 0.94, 8,  1.28, 1.09, z);
      if (z + 0.21 < 10.45) {
        pushGeo(bIron, new THREE.TorusGeometry(0.062, 0.010, 6, 12), -1.28, 1.465, z + 0.21, 0, Math.PI / 2, 0);
        pushGeo(bIron, new THREE.TorusGeometry(0.062, 0.010, 6, 12),  1.28, 1.465, z + 0.21, 0, Math.PI / 2, 0);
      }
    }
    for (let x = -1.04; x <= 1.05; x += 0.345) {
      pushCyl(bIron, 0.015, 0.015, 0.94, 8, x, 1.09, 10.54);
      if (x + 0.172 < 1.08) {
        pushGeo(bIron, new THREE.TorusGeometry(0.062, 0.010, 6, 12), x + 0.172, 1.465, 10.54);
      }
    }
    // Turned brass ball finials & detailed hooded railway tail lanterns
    const finialPts = [
      new THREE.Vector2(0.001, 0.00),
      new THREE.Vector2(0.042, 0.00),
      new THREE.Vector2(0.032, 0.025),
      new THREE.Vector2(0.020, 0.042),
      new THREE.Vector2(0.040, 0.072),
      new THREE.Vector2(0.042, 0.095),
      new THREE.Vector2(0.022, 0.118),
      new THREE.Vector2(0.001, 0.128),
    ];
    for (const sx of [-1, 1]) {
      pushCyl(bIron, 0.042, 0.045, 0.98, 10, sx * 1.28, 1.08, 10.54);
      pushGeo(bBrass, new THREE.LatheGeometry(finialPts, 12), sx * 1.28, 1.605, 10.54);
      // Hooded iron tail-lamp housing with chimney cap, brass bezel ring & ruby lens
      pushBox(bIron, 0.04, 0.04, 0.12, sx * 1.16, 1.66, 10.58);
      pushBox(bIron, 0.14, 0.20, 0.14, sx * 1.16, 1.78, 10.62);
      pushCyl(bIron, 0.04, 0.085, 0.07, 10, sx * 1.16, 1.91, 10.62);
      pushCyl(bBrass, 0.072, 0.072, 0.032, 14, sx * 1.16, 1.78, 10.69, Math.PI / 2, 0, 0);
      pushGeo(bTailLamp, new THREE.SphereGeometry(0.056, 12, 10), sx * 1.16, 1.78, 10.70);
    }

    // 6. Physically Swaying Vintage Lathe-Turned Tulip Ceiling Pendant Lamps (attached to vault apex y = 3.20m)
    const pBrassBucket = [];
    const tulipShadePts = [
      new THREE.Vector2(0.022,  0.00),
      new THREE.Vector2(0.036, -0.025),
      new THREE.Vector2(0.075, -0.055),
      new THREE.Vector2(0.145, -0.095),
      new THREE.Vector2(0.175, -0.125),
      new THREE.Vector2(0.165, -0.130),
      new THREE.Vector2(0.132, -0.098),
      new THREE.Vector2(0.028, -0.030),
    ];
    pushCyl(pBrassBucket, 0.082, 0.062, 0.038, 16, 0, -0.015, 0);
    pushCyl(pBrassBucket, 0.014, 0.014, 0.34, 10, 0, -0.19, 0);
    pushGeo(pBrassBucket, new THREE.SphereGeometry(0.028, 10, 8), 0, -0.22, 0);
    pushGeo(pBrassBucket, new THREE.LatheGeometry(tulipShadePts, 18), 0, -0.34, 0);
    const pBrassMerged = createMergedMesh(pBrassBucket, agedBrass);
    const pBulbGeo = new THREE.SphereGeometry(0.066, 14, 12);
    pBulbGeo.translate(0, -0.45, 0);
    this.pendantBrassInstanced = new THREE.InstancedMesh(pBrassMerged.geometry, agedBrass, this._pendants.length);
    this.pendantBulbInstanced = new THREE.InstancedMesh(pBulbGeo, lampBulbMat, this._pendants.length);
    this.pendantBrassInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pendantBulbInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pendantBrassInstanced.frustumCulled = false;
    this.pendantBulbInstanced.frustumCulled = false;
    for (let i = 0; i < this._pendants.length; i++) {
      this._strapDummy.position.set(0, 3.20, this._pendants[i].z);
      this._strapDummy.rotation.set(0, 0, 0);
      this._strapDummy.updateMatrix();
      this.pendantBrassInstanced.setMatrixAt(i, this._strapDummy.matrix);
      this.pendantBulbInstanced.setMatrixAt(i, this._strapDummy.matrix);
    }
    this.pendantBrassInstanced.instanceMatrix.needsUpdate = true;
    this.pendantBulbInstanced.instanceMatrix.needsUpdate = true;
    this.mainCarGroup.add(this.pendantBrassInstanced, this.pendantBulbInstanced);

    // 6b. Real-Time Brass Wall Clock with crisp Canvas numeral dial above the front doorway lintel
    pushCyl(bBrass, 0.128, 0.128, 0.042, 24, 0.0, 2.862, -6.845, Math.PI / 2, 0, 0);
    const wallClockDialMat = new THREE.MeshStandardMaterial({
      map: createClockDialTexture(false),
      roughness: 0.52,
      metalness: 0.04,
    });
    const wallClockDial = new THREE.Mesh(new THREE.CircleGeometry(0.108, 28), wallClockDialMat);
    wallClockDial.position.set(0.0, 2.862, -6.821);
    this.mainCarGroup.add(wallClockDial);
    const clockHandMat = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.4, metalness: 0.6 });
    const hHandGeo = new THREE.BoxGeometry(0.011, 0.056, 0.006);
    hHandGeo.translate(0, 0.024, 0);
    this.carriageHourHand = new THREE.Mesh(hHandGeo, clockHandMat);
    this.carriageHourHand.position.set(0.0, 2.862, -6.816);
    const mHandGeo = new THREE.BoxGeometry(0.008, 0.082, 0.006);
    mHandGeo.translate(0, 0.036, 0);
    this.carriageMinuteHand = new THREE.Mesh(mHandGeo, clockHandMat);
    this.carriageMinuteHand.position.set(0.0, 2.862, -6.812);
    pushCyl(bBrass, 0.011, 0.011, 0.016, 10, 0.0, 2.862, -6.814, Math.PI / 2, 0, 0);
    this.mainCarGroup.add(this.carriageHourHand, this.carriageMinuteHand);

    // 6c. Lived-In Journey Narrative Props (merged into static buckets + 1 animated tea liquid disc)
    // (1) Vintage brass-bracketed mahogany side table on right side at z = +1.20 (clear of corridor & curtains)
    pushBox(bMahog, 0.44, 0.034, 0.34, 1.02, 1.243, 1.20);
    pushBox(bDarkMahog, 0.05, 0.61, 0.05, 0.90, 0.925, 1.20);
    pushBox(bBrass, 0.36, 0.024, 0.024, 1.06, 1.12, 1.20, 0, 0, 0.56);
    // Open cream-paged leather-bound book + small tucked train ticket on the side table (top y = 1.26)
    pushBox(bDarkMahog, 0.23, 0.012, 0.16, 1.01, 1.266, 1.12, 0, 0.18, 0);
    pushBox(bCeiling,   0.105, 0.016, 0.145, 0.955, 1.276, 1.128, 0, 0.18, -0.07);
    pushBox(bCeiling,   0.105, 0.016, 0.145, 1.060, 1.276, 1.110, 0, 0.18,  0.07);
    pushBox(bBrass,     0.048, 0.005, 0.024, 0.895, 1.264, 1.235, 0, -0.42, 0);
    // Lathe-turned porcelain saucer & footed curved teacup + gently sloshing glossy amber tea surface
    const saucerPts = [
      new THREE.Vector2(0.001, 0.000),
      new THREE.Vector2(0.036, 0.000),
      new THREE.Vector2(0.056, 0.007),
      new THREE.Vector2(0.068, 0.015),
      new THREE.Vector2(0.065, 0.017),
      new THREE.Vector2(0.035, 0.006),
      new THREE.Vector2(0.001, 0.005),
    ];
    const cupPts = [
      new THREE.Vector2(0.001, 0.000),
      new THREE.Vector2(0.024, 0.000),
      new THREE.Vector2(0.026, 0.008),
      new THREE.Vector2(0.038, 0.034),
      new THREE.Vector2(0.044, 0.066),
      new THREE.Vector2(0.040, 0.066),
      new THREE.Vector2(0.035, 0.036),
      new THREE.Vector2(0.022, 0.010),
      new THREE.Vector2(0.001, 0.008),
    ];
    pushGeo(bCeiling, new THREE.LatheGeometry(saucerPts, 16), 1.06, 1.260, 1.285);
    pushGeo(bCeiling, new THREE.LatheGeometry(cupPts, 16), 1.06, 1.268, 1.285);
    pushGeo(bCeiling, new THREE.TorusGeometry(0.017, 0.0042, 6, 12, Math.PI), 1.022, 1.304, 1.285, 0, 0, Math.PI / 2);
    const teaMat = new THREE.MeshPhysicalMaterial({
      color: '#5a2b12',
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    this.teaSurfaceMesh = new THREE.Mesh(new THREE.CircleGeometry(0.036, 14), teaMat);
    this.teaSurfaceMesh.rotation.x = -Math.PI / 2;
    this.teaSurfaceMesh.position.set(1.06, 1.326, 1.285);
    this.mainCarGroup.add(this.teaSurfaceMesh);

    // Subtle rising warm tea steam wisps above the porcelain teacup (14 tiny GPU particles)
    const steamCount = 14;
    const steamPos = new Float32Array(steamCount * 3);
    const steamSeed = new Float32Array(steamCount);
    for (let i = 0; i < steamCount; i++) {
      steamPos[i * 3 + 0] = 1.06 + (Math.random() - 0.5) * 0.024;
      steamPos[i * 3 + 1] = 1.335;
      steamPos[i * 3 + 2] = 1.285 + (Math.random() - 0.5) * 0.024;
      steamSeed[i] = i / steamCount;
    }
    const steamGeo = new THREE.BufferGeometry();
    steamGeo.setAttribute('position', new THREE.BufferAttribute(steamPos, 3));
    steamGeo.setAttribute('aSeed', new THREE.BufferAttribute(steamSeed, 1));
    this.teaSteamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 1.5) },
        uSteamBoost: { value: 0.0 },
      },
      vertexShader: TEA_STEAM_VERT,
      fragmentShader: TEA_STEAM_FRAG,
    });
    this.teaSteamPoints = new THREE.Points(steamGeo, this.teaSteamMat);
    this.teaSteamPoints.frustumCulled = false;
    this.mainCarGroup.add(this.teaSteamPoints);

    // (2) Upright vintage leather brass-clasped suitcase with rounded corners & curved handle at z = +1.20
    pushGeo(bDarkMahog, createRoundedCushionGeo(0.41, 0.35, 0.14, 0.028), -0.96, 0.80, 1.20, 0, 0.08, 0);
    pushBox(bMahog,     0.435, 0.032, 0.182, -0.96, 0.955, 1.20, 0, 0.08, 0);
    pushBox(bBrass,     0.028, 0.365, 0.188, -1.07, 0.80, 1.208, 0, 0.08, 0);
    pushBox(bBrass,     0.028, 0.365, 0.188, -0.85, 0.80, 1.192, 0, 0.08, 0);
    pushBox(bBrass,     0.042, 0.035, 0.194, -1.07, 0.955, 1.208, 0, 0.08, 0);
    pushBox(bBrass,     0.042, 0.035, 0.194, -0.85, 0.955, 1.192, 0, 0.08, 0);
    pushGeo(bBrass, new THREE.TorusGeometry(0.055, 0.011, 6, 12, Math.PI), -0.96, 0.975, 1.20, 0, 0.08, 0);
    // (3) Small vintage travel satchel resting naturally on the left bench cushion at z = -2.15
    pushBox(bDarkMahog, 0.24, 0.11, 0.32, -0.94, 1.18, -2.15, 0, -0.22, 0);
    pushBox(bBrass,     0.04, 0.03, 0.04, -0.82, 1.17, -2.12, 0, -0.22, 0);

    // Commit merged static meshes for main carriage + rear deck
    const mainParts = [
      [bMahog, mahogany, true, true],
      [bLongMahog, longMahogany, true, true],
      [bDarkMahog, darkMahogany, true, true],
      [bVelvet, velvet, true, true],
      [bBrass, agedBrass, false, false],
      [bIron, darkIron, true, true],
      [bCeiling, creamCeiling, false, false],
      [bCurtain, linenCurtainMat, false, false],
      [bLamp, lampBulbMat, false, false],
      [bTailLamp, tailLampMat, false, false],
      [bRubber, rubberMat, false, false],
    ];
    for (const [bucket, mat, castS, recvS] of mainParts) {
      const m = createMergedMesh(bucket, mat, castS, recvS);
      if (m) this.mainCarGroup.add(m);
    }

    // 7. Front Coupled Carriage (Full Interior + Real Transparent Panoramic Windows) + Streamlined Locomotive
    this.buildFrontCarriageAndLocomotive(
      mahogany, longMahogany, darkMahogany, velvet, agedBrass, darkIron, creamCeiling, lampBulbMat
    );
    this.group.add(this.frontCarGroup);

    // 8. True Metric-Aspect Refractive Window Glass Panes (rendered in glassScene after backdrop capture)
    this.windowGlassMat = new THREE.ShaderMaterial({
      transparent: false,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        uSceneTex: { value: null },
        uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        uTime: { value: 0 },
        uDistance: { value: 0 },
        uSpeedNorm: { value: 1.0 },
        uRainIntensity: { value: 0.28 },
        uSunColor: { value: new THREE.Color('#ffaa66') },
        uInteriorLampColor: { value: new THREE.Color('#ffb86c') },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec2 vWindowPos;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          vUv = uv;
          vWindowPos = vec2(uv.x * 13.8, uv.y * 1.48);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: WINDOW_GLASS_FRAG,
    });

    // Right window glass (+X): uv.x=0 at front (-Z), uv.x=1 at rear (+Z)
    const rightGlassPane = new THREE.Mesh(new THREE.PlaneGeometry(13.8, 1.48), this.windowGlassMat);
    rightGlassPane.position.set(1.33, 2.24, 0);
    rightGlassPane.rotation.y = -Math.PI / 2;
    this.glassScene.add(rightGlassPane);

    // Left window glass (-X): flip uv.x so droplets slide toward rear (+Z) symmetrically on both sides
    const leftGlassGeo = new THREE.PlaneGeometry(13.8, 1.48);
    const lUv = leftGlassGeo.attributes.uv;
    for (let i = 0; i < lUv.count; i++) lUv.setX(i, 1.0 - lUv.getX(i));
    const leftGlassPane = new THREE.Mesh(leftGlassGeo, this.windowGlassMat);
    leftGlassPane.position.set(-1.33, 2.24, 0);
    leftGlassPane.rotation.y = Math.PI / 2;
    this.glassScene.add(leftGlassPane);

    // 9. Sun-Synced Volumetric God Rays (5 shafts merged into 1 InstancedMesh = 1 Draw Call)
    this.godRayMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSunColor: { value: new THREE.Color('#ffb06e') },
        uIntensity: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv; varying vec3 vNormal; varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          mat4 instModel = modelMatrix * instanceMatrix;
          vec4 wp = instModel * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(instModel) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: GOD_RAYS_FRAG,
    });

    const shaftGeo = new THREE.CylinderGeometry(0.42, 0.92, 3.6, 14, 1, true);
    this.godRayInstanced = new THREE.InstancedMesh(shaftGeo, this.godRayMat, this._godRayZ.length);
    this.godRayInstanced.frustumCulled = false;
    this.updateGodRayTransforms(Math.PI * 0.36);
    this.glassScene.add(this.godRayInstanced);

    // 10. 800 GPU-Animated Drifting Dust Motes (in glassScene so they float inside undisturbed by rain)
    const count = 800;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3 + 0] = (Math.random() - 0.5) * 2.3;
      positions[i * 3 + 1] = 0.72 + Math.random() * 2.1;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 11.4;
      scales[i] = 0.4 + Math.random() * 1.3;
      phases[i] = Math.random() * Math.PI * 2;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    dustGeo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.dustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 1.5) },
        uSunColor: { value: new THREE.Color('#ffd3a0') },
        uSunIntensity: { value: 1.0 },
      },
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
    });
    this.glassScene.add(new THREE.Points(dustGeo, this.dustMat));

    // 11. Rear Observation Deck Sea Mist & Wake Spray (72 soft GPU particles = 1 Draw Call in main scene)
    const sprayCount = 72;
    const sprayPos = new Float32Array(sprayCount * 3);
    const spraySeed = new Float32Array(sprayCount);
    const spraySide = new Float32Array(sprayCount);
    for (let i = 0; i < sprayCount; i++) {
      sprayPos[i * 3 + 0] = 0;
      sprayPos[i * 3 + 1] = 0.5;
      sprayPos[i * 3 + 2] = 10.0;
      spraySeed[i] = i / sprayCount + Math.random() * 0.05;
      spraySide[i] = (i % 2 === 0) ? 1.0 : -1.0;
    }
    const sprayGeo = new THREE.BufferGeometry();
    sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
    sprayGeo.setAttribute('aSeed', new THREE.BufferAttribute(spraySeed, 1));
    sprayGeo.setAttribute('aSide', new THREE.BufferAttribute(spraySide, 1));
    this.sprayMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSpeedNorm: { value: 1.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 1.5) },
        uSunColor: { value: new THREE.Color('#ffaa66') },
        uSkyHorizonColor: { value: new THREE.Color('#e88a68') },
        uNightMask: { value: 0.0 },
      },
      vertexShader: SPRAY_VERT,
      fragmentShader: SPRAY_FRAG,
    });
    this.sprayPoints = new THREE.Points(sprayGeo, this.sprayMat);
    this.sprayPoints.frustumCulled = false;
    this.group.add(this.sprayPoints);

    // 12. Exterior Slanted Sea Rain Streaks (180 GPU line segments = 1 Draw Call, hidden when clear)
    const rainCount = 180;
    const rainPos = new Float32Array(rainCount * 2 * 3);
    const rainSeed = new Float32Array(rainCount * 2);
    const rainEnd = new Float32Array(rainCount * 2);
    for (let i = 0; i < rainCount; i++) {
      const side = (i % 2 === 0) ? 1.0 : -1.0;
      const rx = side * (2.3 + Math.random() * 13.5);
      const rz = (Math.random() - 0.5) * 36.0;
      const seed = Math.random();
      for (let v = 0; v < 2; v++) {
        const idx = i * 2 + v;
        rainPos[idx * 3 + 0] = rx;
        rainPos[idx * 3 + 1] = 3.0;
        rainPos[idx * 3 + 2] = rz;
        rainSeed[idx] = seed;
        rainEnd[idx] = v;
      }
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    rainGeo.setAttribute('aSeed', new THREE.BufferAttribute(rainSeed, 1));
    rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(rainEnd, 1));
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSpeedNorm: { value: 1.0 },
        uSunColor: { value: new THREE.Color('#ffaa66') },
        uSkyHorizonColor: { value: new THREE.Color('#e88a68') },
        uRainIntensity: { value: 0.0 },
      },
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.visible = false;
    this.rainLines.frustumCulled = false;
    this.mainCarGroup.add(this.rainLines);

    this.syncWallClockToRealTime();
  }

  triggerTeaRipple() {
    this._teaRippleImpulse = 1.0;
    this._teaSteamBoost = 1.0;
  }

  syncWallClockToRealTime() {
    const now = new Date();
    const sec = now.getSeconds();
    if (sec === this._lastClockSec) return;
    this._lastClockSec = sec;
    const mins = now.getMinutes() + sec / 60.0;
    const hrs = (now.getHours() % 12) + mins / 60.0;
    // Clock faces +Z (3 o'clock is +X -> clockwise rotation around +Z is negative)
    this.carriageMinuteHand.rotation.z = -(mins / 60.0) * Math.PI * 2.0;
    this.carriageHourHand.rotation.z = -(hrs / 12.0) * Math.PI * 2.0;
  }

  buildFrontCarriageAndLocomotive(mahogany, longMahogany, darkMahogany, velvet, agedBrass, darkIron, creamCeiling, lampBulbMat) {
    const fMahog = [];
    const fLongMahog = [];
    const fDarkMahog = [];
    const fVelvet = [];
    const fBrass = [];
    const fIron = [];
    const fCeiling = [];
    const fLamp = [];

    // Front Passenger Carriage (z ∈ [-21.8, -7.8], center z = -14.8) — Matching Vaulted Ceiling & Full Interior
    const fcZ = -14.8;
    pushBox(fDarkMahog, 2.85, 0.14, 14.0, 0, 0.55, fcZ);
    pushGeo(fCeiling, createArchedVaultGeo(1.44, 0.27, 0.12, 14.0, 12), 0, 2.95, fcZ);
    pushBox(fIron,      2.76, 0.14, 14.0, 0, 0.42, fcZ);

    for (let z = fcZ - 6.0; z <= fcZ + 6.0; z += 2.4) {
      pushGeo(fMahog, createArchedVaultGeo(1.36, 0.26, 0.075, 0.15, 10), 0, 2.915, z);
    }

    // Open sides with real pillars, sills, velvet benches, handrails & straps
    for (const side of [1, -1]) {
      pushBox(fLongMahog, 0.14, 0.94, 14.0, side * 1.36, 1.06, fcZ);
      pushBox(fLongMahog, 0.16, 0.26, 14.0, side * 1.36, 2.94, fcZ);
      pushBox(fLongMahog, 0.24, 0.05, 13.8, side * 1.30, 1.54, fcZ);

      for (let z = fcZ - 6.0; z <= fcZ + 6.0; z += 2.4) {
        pushBox(fMahog, 0.18, 1.52, 0.22, side * 1.36, 2.26, z);
      }

      for (let z = fcZ - 4.8; z <= fcZ + 4.8; z += 2.4) {
        pushBox(fDarkMahog, 0.56, 0.36, 1.92, side * 0.98, 0.80, z);
        pushBox(fVelvet,    0.60, 0.15, 1.92, side * 0.95, 1.04, z);
        pushBox(fVelvet,    0.15, 0.54, 1.92, side * 1.21, 1.34, z, 0, 0, -side * 0.1);
        pushBox(fMahog,     0.56, 0.24, 0.05, side * 0.98, 1.14, z - 0.97);
        pushBox(fMahog,     0.56, 0.24, 0.05, side * 0.98, 1.14, z + 0.97);
      }

      pushCyl(fBrass, 0.018, 0.018, 12.4, 8, side * 0.62, 2.74, fcZ, Math.PI / 2, 0, 0);
      for (let z = fcZ - 6.0; z <= fcZ + 6.0; z += 4.0) {
        pushCyl(fBrass, 0.012, 0.012, 0.42, 6, side * 0.62, 2.95, z);
      }
      for (let z = fcZ - 4.8; z <= fcZ + 4.8; z += 1.6) {
        pushBox(fDarkMahog, 0.024, 0.28, 0.01, side * 0.62, 2.60, z);
        pushGeo(fBrass, new THREE.TorusGeometry(0.062, 0.010, 6, 12), side * 0.62, 2.40, z);
      }
    }

    // Open Rear Archway of Front Carriage (z = -7.85) + Vault Lunette
    pushBox(fDarkMahog, 0.92, 2.46, 0.16, -0.99, 1.85, -7.85);
    pushBox(fDarkMahog, 0.92, 2.46, 0.16,  0.99, 1.85, -7.85);
    pushBox(fDarkMahog, 1.06, 0.42, 0.16,  0.00, 2.87, -7.85);
    pushGeo(fDarkMahog, createArchLunetteGeo(1.42, 0.28, 0.16, 10), 0.00, 2.95, -7.85);
    // Front Cab Partition of Front Carriage (z = -21.75) + Vault Lunette
    pushBox(fDarkMahog, 0.92, 2.46, 0.16, -0.99, 1.85, -21.75);
    pushBox(fDarkMahog, 0.92, 2.46, 0.16,  0.99, 1.85, -21.75);
    pushBox(fDarkMahog, 1.06, 0.42, 0.16,  0.00, 2.87, -21.75);
    pushGeo(fDarkMahog, createArchLunetteGeo(1.42, 0.28, 0.16, 10), 0.00, 2.95, -21.75);
    pushBox(fMahog,     0.98, 0.85, 0.12,  0.00, 1.05, -21.75);

    // Warm glowing ceiling pendant globes in front carriage (attached to vaulted apex y=3.20)
    for (let z = fcZ - 4.2; z <= fcZ + 4.2; z += 4.2) {
      pushCyl(fBrass, 0.015, 0.015, 0.34, 8, 0, 3.01, z);
      pushGeo(fBrass, new THREE.ConeGeometry(0.16, 0.10, 14, 1, true), 0, 2.81, z);
      pushGeo(fLamp, new THREE.SphereGeometry(0.072, 10, 8), 0, 2.74, z);
    }

    // Detailed Vintage Coastal Steam/Electric Locomotive (z ∈ [-29.6, -21.9], rich reflection silhouette)
    // Heavy iron chassis frame, buffer beam & side running boards
    pushBox(fIron, 2.92, 0.26, 7.6, 0, 0.56, -25.6);
    pushBox(fIron, 2.96, 0.30, 0.28, 0, 0.62, -29.35);
    // Forward-sloped cowcatcher / pilot skirt at nose (high at buffer beam, low toward front rails)
    pushBox(fIron, 2.52, 0.12, 0.85, 0, 0.34, -29.65, -0.42, 0, 0);
    for (let cx = -1.05; cx <= 1.06; cx += 0.35) {
      pushBox(fIron, 0.06, 0.48, 0.06, cx, 0.36, -29.62,  0.45, 0, 0);
    }
    // Arched-roof engineer's cab with warm side windows
    pushBox(fDarkMahog, 2.84, 2.30, 2.8, 0, 1.80, -23.3);
    pushGeo(fDarkMahog, createArchedVaultGeo(1.46, 0.29, 0.12, 3.1, 12), 0, 2.95, -23.3);
    pushBox(fLamp, 2.88, 0.68, 1.15, 0, 2.25, -23.2);
    // Cylindrical locomotive boiler wrapped in triple brass bands + rounded nose cap
    pushCyl(fIron, 1.08, 1.12, 4.4, 16, 0, 1.72, -26.85, Math.PI / 2, 0, 0);
    pushGeo(fIron, new THREE.SphereGeometry(1.08, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), 0, 1.72, -29.02, -Math.PI / 2, 0, 0);
    for (const bz of [-25.3, -26.8, -28.3]) {
      pushCyl(fBrass, 1.13, 1.13, 0.08, 18, 0, 1.72, bz, Math.PI / 2, 0, 0);
    }
    // Rounded steam dome + tall flared smokestack with brass crown ring
    pushGeo(fBrass, new THREE.SphereGeometry(0.42, 12, 10), 0, 2.74, -26.35);
    pushCyl(fIron, 0.36, 0.44, 0.46, 12, 0, 2.66, -26.35);
    pushCyl(fIron, 0.28, 0.20, 0.92, 12, 0, 3.06, -28.15);
    pushCyl(fBrass, 0.31, 0.29, 0.10, 14, 0, 3.52, -28.15);
    // Twin outboard hooded locomotive headlamps (clear of boiler dome) + upper center lamp + brass buffers
    for (const sx of [-1, 1]) {
      const hx = sx * 0.88;
      pushBox(fIron, 0.32, 0.06, 0.16, sx * 0.78, 1.02, -29.26);
      pushCyl(fIron, 0.17, 0.19, 0.32, 12, hx, 1.18, -29.26, Math.PI / 2, 0, 0);
      pushCyl(fBrass, 0.18, 0.18, 0.06, 14, hx, 1.18, -29.42, Math.PI / 2, 0, 0);
      pushGeo(fLamp, new THREE.SphereGeometry(0.135, 12, 10), hx, 1.18, -29.44);
      pushCyl(fBrass, 0.13, 0.10, 0.28, 10, sx * 0.94, 0.66, -29.52, Math.PI / 2, 0, 0);
    }
    pushCyl(fIron, 0.15, 0.17, 0.28, 12, 0, 2.74, -29.24, Math.PI / 2, 0, 0);
    pushCyl(fBrass, 0.16, 0.16, 0.05, 12, 0, 2.74, -29.38, Math.PI / 2, 0, 0);
    pushGeo(fLamp, new THREE.SphereGeometry(0.12, 10, 8), 0, 2.74, -29.40);

    const frontParts = [
      [fMahog, mahogany],
      [fLongMahog, longMahogany],
      [fDarkMahog, darkMahogany],
      [fVelvet, velvet],
      [fBrass, agedBrass],
      [fIron, darkIron],
      [fCeiling, creamCeiling],
      [fLamp, lampBulbMat],
    ];
    for (const [bucket, mat] of frontParts) {
      const m = createMergedMesh(bucket, mat, false, false);
      if (m) this.frontCarGroup.add(m);
    }

    // Soft Fresnel volumetric locomotive headlight cones (RGB additive, preserve RT alpha for planar reflection Over)
    this.headlightBeamMat = new THREE.ShaderMaterial({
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
        uBeamColor: { value: new THREE.Color('#ffdca4') },
        uIntensity: { value: 0.28 },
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

    for (const sx of [-0.88, 0.88]) {
      // radiusBottom=0.14 (uv.y=0 at headlamp) -> radiusTop=2.2 (uv.y=1 forward at -Z)
      const coneGeo = new THREE.CylinderGeometry(2.2, 0.14, 24.0, 20, 1, true);
      coneGeo.translate(0, 12.0, 0);
      coneGeo.rotateX(-Math.PI / 2);
      const cone = new THREE.Mesh(coneGeo, this.headlightBeamMat);
      cone.position.set(sx, 1.18, -29.46);
      this.frontCarGroup.add(cone);
    }

    // Subtle interior glow light in front carriage
    this.frontCarGlow = new THREE.PointLight('#ffaa58', 2.0, 14.0, 1.6);
    this.frontCarGlow.position.set(0, 2.55, fcZ);
    this.frontCarGroup.add(this.frontCarGlow);
  }

  update(
    elapsed, dt, distance, speedNorm, sunColor, sunElevation,
    railClackImpulse, timeOfDay, reducedMotion, cabinDim = 0.0,
    horizonColor = null, nightMask = 0.0, longitudinalAccel = 0.0, rainIntensity = 0.0
  ) {
    this.windowGlassMat.uniforms.uTime.value = elapsed;
    this.windowGlassMat.uniforms.uDistance.value = distance;
    this.windowGlassMat.uniforms.uSpeedNorm.value = speedNorm;
    this.windowGlassMat.uniforms.uRainIntensity.value = THREE.MathUtils.lerp(0.28, 1.0, rainIntensity);
    this.windowGlassMat.uniforms.uSunColor.value.copy(sunColor);

    // Exterior sea rain streaks (0 draw calls when clear)
    this.rainLines.visible = rainIntensity > 0.03;
    if (this.rainLines.visible) {
      this.rainMat.uniforms.uTime.value = elapsed;
      this.rainMat.uniforms.uSpeedNorm.value = speedNorm;
      this.rainMat.uniforms.uSunColor.value.copy(sunColor);
      if (horizonColor) this.rainMat.uniforms.uSkyHorizonColor.value.copy(horizonColor);
      this.rainMat.uniforms.uRainIntensity.value = rainIntensity;
    }

    // Tea steam wisps & interactive ripple decay
    this._teaRippleImpulse = Math.max(0.0, this._teaRippleImpulse - dt * 1.15);
    this._teaSteamBoost = Math.max(0.0, this._teaSteamBoost - dt * 0.22);
    this.teaSteamMat.uniforms.uTime.value = elapsed;
    this.teaSteamMat.uniforms.uSteamBoost.value = this._teaSteamBoost;

    // Sync real-time brass carriage clock & sea-breeze curtain ripple
    this.syncWallClockToRealTime();
    this.curtainUniforms.uTime.value = elapsed;
    this.curtainUniforms.uBreeze.value = reducedMotion ? 0.12 : (0.38 + 0.72 * speedNorm);

    // Rear deck sea mist & wake spray
    this.sprayPoints.visible = speedNorm > 0.04;
    if (this.sprayPoints.visible) {
      this.sprayMat.uniforms.uTime.value = elapsed;
      this.sprayMat.uniforms.uSpeedNorm.value = speedNorm;
      this.sprayMat.uniforms.uSunColor.value.copy(sunColor);
      if (horizonColor) this.sprayMat.uniforms.uSkyHorizonColor.value.copy(horizonColor);
      this.sprayMat.uniforms.uNightMask.value = nightMask;
    }

    // Smooth stargazing dimmer for interior lamps, doorway spill, front carriage glow & glass lamp reflections
    const lampScale = THREE.MathUtils.lerp(1.0, 0.18, cabinDim);
    this.lampBulbMat.emissiveIntensity = THREE.MathUtils.lerp(2.2, 0.48, cabinDim);
    this.doorwaySpill.intensity = 1.35 * lampScale;
    this.frontCarGlow.intensity = 2.0 * THREE.MathUtils.lerp(1.0, 0.24, cabinDim);
    this.windowGlassMat.uniforms.uInteriorLampColor.value.copy(this._baseLampColor).multiplyScalar(lampScale);

    // Sync god ray angle and opacity to sun elevation
    const rayStrength = THREE.MathUtils.smoothstep(sunElevation, -0.02, 0.12);
    this.godRayMat.uniforms.uTime.value = elapsed;
    this.godRayMat.uniforms.uSunColor.value.copy(sunColor);
    this.godRayMat.uniforms.uIntensity.value = rayStrength;

    const rayAngle = THREE.MathUtils.lerp(Math.PI * 0.44, Math.PI * 0.30, THREE.MathUtils.clamp((sunElevation + 0.02) / 0.18, 0, 1));
    this.godRayInstanced.visible = rayStrength > 0.01;
    if (this.godRayInstanced.visible && Math.abs(rayAngle - this._lastGodRayAngle) > 1e-4) {
      this.updateGodRayTransforms(rayAngle);
    }

    this.dustMat.uniforms.uTime.value = elapsed;
    this.dustMat.uniforms.uSunColor.value.copy(sunColor);
    this.dustMat.uniforms.uSunIntensity.value = 0.22 + 0.78 * rayStrength;

    // Headlight beams brighten smoothly as dusk transitions into night
    this.headlightBeamMat.uniforms.uIntensity.value = THREE.MathUtils.lerp(0.06, 0.36, THREE.MathUtils.smoothstep(timeOfDay, 0.28, 0.86));

    // Phase-offset roll on coupled front carriage for physical articulation feel
    const swayAmp = reducedMotion ? 0.0 : (0.25 + 0.75 * speedNorm);
    this.frontCarGroup.rotation.z = Math.sin(elapsed * 1.35 + 1.15) * 0.0075 * swayAmp;
    this.frontCarGroup.position.y = Math.sin(elapsed * 2.4 + 0.9) * 0.008 * swayAmp;

    // Spring-damped leather strap & ceiling pendant lamp physics (lateral sway + rail clack + braking/accel inertia)
    const motionMul = reducedMotion ? 0.15 : 1.0;
    const swayForce = (Math.sin(elapsed * 1.35) * 0.85 * speedNorm + railClackImpulse * 2.1) * motionMul;
    const inertiaX = -longitudinalAccel * 2.6 * motionMul;
    const k = 16.0;
    const damping = 2.8;

    for (let i = 0; i < this.straps.length; i++) {
      const s = this.straps[i];
      const accZ = -k * s.angleZ - damping * s.velZ + swayForce * Math.cos(s.phase * 0.35);
      s.velZ += accZ * dt;
      s.angleZ += s.velZ * dt;

      const accX = -k * s.angleX - damping * s.velX + railClackImpulse * 1.35 * Math.sin(s.phase) + inertiaX;
      s.velX += accX * dt;
      s.angleX += s.velX * dt;

      this._strapDummy.position.copy(s.pos);
      this._strapDummy.rotation.set(s.angleX, 0, s.angleZ);
      this._strapDummy.updateMatrix();
      this.strapInstanced.setMatrixAt(i, this._strapDummy.matrix);
      this.ringInstanced.setMatrixAt(i, this._strapDummy.matrix);
    }
    this.strapInstanced.instanceMatrix.needsUpdate = true;
    this.ringInstanced.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this._pendants.length; i++) {
      const p = this._pendants[i];
      const accZ = -12.0 * p.angleZ - 2.4 * p.velZ + swayForce * 0.52 * Math.cos(p.phase);
      p.velZ += accZ * dt;
      p.angleZ += p.velZ * dt;

      const accX = -12.0 * p.angleX - 2.4 * p.velX + railClackImpulse * 0.55 * motionMul + inertiaX * 0.65;
      p.velX += accX * dt;
      p.angleX += p.velX * dt;

      this._strapDummy.position.set(0, 3.20, p.z);
      this._strapDummy.rotation.set(p.angleX, 0, p.angleZ);
      this._strapDummy.updateMatrix();
      this.pendantBrassInstanced.setMatrixAt(i, this._strapDummy.matrix);
      this.pendantBulbInstanced.setMatrixAt(i, this._strapDummy.matrix);
    }
    this.pendantBrassInstanced.instanceMatrix.needsUpdate = true;
    this.pendantBulbInstanced.instanceMatrix.needsUpdate = true;

    // Gentle slosh shimmer on the teacup liquid surface (plus tactile ripple when clicked)
    const tapRipple = Math.sin(elapsed * 14.0) * 0.14 * this._teaRippleImpulse;
    const teaTiltZ = (Math.sin(elapsed * 2.2) * 0.045 * speedNorm + railClackImpulse * 0.08 + tapRipple) * motionMul;
    const teaTiltX = (Math.cos(elapsed * 1.9) * 0.035 * speedNorm - longitudinalAccel * 0.07 + tapRipple * 0.7) * motionMul;
    this.teaSurfaceMesh.rotation.set(-Math.PI / 2 + teaTiltX, 0, teaTiltZ);
  }

  updateGodRayTransforms(rayAngle) {
    this._lastGodRayAngle = rayAngle;
    for (let i = 0; i < this._godRayZ.length; i++) {
      this._strapDummy.position.set(0.32, 1.65, this._godRayZ[i]);
      this._strapDummy.rotation.set(0, 0, rayAngle);
      this._strapDummy.updateMatrix();
      this.godRayInstanced.setMatrixAt(i, this._strapDummy.matrix);
    }
    this.godRayInstanced.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    disposeObject3D(this.group);
    disposeObject3D(this.glassScene);
  }
}
