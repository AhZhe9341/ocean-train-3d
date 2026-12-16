import * as THREE from 'three';
import {
  WINDOW_GLASS_FRAG,
  GOD_RAYS_FRAG,
  LIGHTHOUSE_BEAM_FRAG,
  DUST_VERT,
  DUST_FRAG,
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
    this._godRayZ = [-4.8, -2.4, 0.0, 2.4, 4.8];
    this._lastGodRayAngle = -1;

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
    const linenCurtainMat = new THREE.MeshStandardMaterial({
      color: '#8f3a2e',
      roughness: 0.86,
      metalness: 0.0,
    });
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

    pushBox(bCeiling, 2.90, 0.14, 14.0, 0, 3.08, 0);
    for (let z = -6.0; z <= 6.0; z += 2.4) {
      pushBox(bMahog, 2.78, 0.09, 0.16, 0, 2.98, z);
    }

    // 2. Symmetric Left (-X) & Right (+X) Panoramic Windows, Rounded Velvet Seats, Luggage Racks & Curtains
    for (const side of [1, -1]) {
      pushBox(bLongMahog, 0.14, 0.94, 14.0, side * 1.36, 1.06, 0);
      pushBox(bLongMahog, 0.16, 0.26, 14.0, side * 1.36, 2.94, 0);
      pushBox(bLongMahog, 0.24, 0.055, 13.8, side * 1.30, 1.54, 0);

      for (let z = -6.0; z <= 6.0; z += 2.4) {
        pushBox(bMahog, 0.18, 1.52, 0.22, side * 1.36, 2.26, z);
        // Draped linen curtains framing each pillar
        pushCyl(bCurtain, 0.048, 0.072, 1.36, 8, side * 1.24, 2.24, z + 0.17);
        pushCyl(bCurtain, 0.048, 0.072, 1.36, 8, side * 1.24, 2.24, z - 0.17);
        // Brass wall sconce fixture on each pillar
        pushCyl(bBrass, 0.022, 0.022, 0.14, 8, side * 1.24, 2.15, z);
        pushGeo(bLamp, new THREE.SphereGeometry(0.042, 10, 8), side * 1.24, 2.26, z);
      }

      // Brass window latches & overhead luggage rack bars
      for (let z = -4.8; z <= 4.8; z += 2.4) {
        pushBox(bBrass, 0.03, 0.045, 0.09, side * 1.24, 1.58, z);
        pushBox(bBrass, 0.34, 0.018, 0.028, side * 1.12, 2.70, z - 0.95);
        pushBox(bBrass, 0.34, 0.018, 0.028, side * 1.12, 2.70, z + 0.95);
      }
      pushCyl(bBrass, 0.014, 0.014, 13.2, 10, side * 0.96, 2.70, 0, Math.PI / 2, 0, 0);
      pushCyl(bBrass, 0.010, 0.010, 13.2, 8, side * 1.12, 2.70, 0, Math.PI / 2, 0, 0);

      // Rounded Emerald Velvet Bench Seats with Mahogany Armrests
      for (let z = -4.8; z <= 4.8; z += 2.4) {
        pushBox(bDarkMahog, 0.58, 0.36, 1.92, side * 0.98, 0.80, z);
        pushGeo(bVelvet, createRoundedCushionGeo(0.60, 0.14, 1.88, 0.055), side * 0.95, 1.04, z);
        pushGeo(bVelvet, createRoundedCushionGeo(0.14, 0.54, 1.88, 0.055), side * 1.21, 1.34, z, 0, 0, -side * 0.1);
        // End armrests
        pushBox(bMahog, 0.56, 0.24, 0.055, side * 0.98, 1.14, z - 0.98);
        pushBox(bMahog, 0.56, 0.24, 0.055, side * 0.98, 1.14, z + 0.98);
      }

      // Overhead Brass Handrail & Swinging Leather Straps (instanced below: 36 -> 2 draw calls)
      pushCyl(bBrass, 0.018, 0.018, 12.4, 12, side * 0.62, 2.74, 0, Math.PI / 2, 0, 0);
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

    // 3. Front Bulkhead (z = -6.95): Clear Mullioned Glass Door looking straight into Front Coupled Carriage
    pushBox(bDarkMahog, 0.92, 2.46, 0.16, -0.99, 1.85, -6.95);
    pushBox(bDarkMahog, 0.92, 2.46, 0.16,  0.99, 1.85, -6.95);
    pushBox(bDarkMahog, 1.06, 0.42, 0.16,  0.00, 2.87, -6.95);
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

    // 4. Rear Bulkhead (z = +6.95): True Open "ㄇ" Archway + Permanently Slid-Open Glass Door (NO black blocking wall!)
    pushBox(bDarkMahog, 0.91, 2.46, 0.16, -0.995, 1.85, 6.95);
    pushBox(bDarkMahog, 0.91, 2.46, 0.16,  0.995, 1.85, 6.95);
    pushBox(bDarkMahog, 1.08, 0.36, 0.16,  0.00,  2.90, 6.95);
    // Molded mahogany doorway jambs & lintel trim
    pushBox(bMahog, 0.07, 2.12, 0.20, -0.54, 1.68, 6.95);
    pushBox(bMahog, 0.07, 2.12, 0.20,  0.54, 1.68, 6.95);
    pushBox(bMahog, 1.16, 0.07, 0.20,  0.00, 2.72, 6.95);
    // Brushed brass floor threshold sill plate & upper sliding door rail
    pushBox(bBrass, 1.06, 0.024, 0.22, 0.00, 0.632, 6.95);
    pushBox(bIron,  2.10, 0.045, 0.05, -0.45, 2.77, 6.83);

    // Permanently Slid-Open Mahogany-Framed Glass Door parked cleanly to the left (x = -0.96, clear of doorway)
    pushBox(bMahog, 0.92, 0.84, 0.055, -0.96, 1.05, 6.83);
    pushBox(bMahog, 0.08, 2.06, 0.06,  -1.38, 1.66, 6.83);
    pushBox(bMahog, 0.08, 2.06, 0.06,  -0.54, 1.66, 6.83);
    pushBox(bMahog, 0.92, 0.08, 0.06,  -0.96, 2.66, 6.83);
    pushBox(bMahog, 0.035, 1.15, 0.04, -0.96, 2.05, 6.83);
    pushBox(bMahog, 0.78, 0.035, 0.04, -0.96, 2.22, 6.83);
    pushBox(bBrass, 0.032, 0.24, 0.10, -0.54, 1.52, 6.83);

    const rearSlidingDoorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 1.14), doorGlassMat);
    rearSlidingDoorGlass.position.set(-0.96, 2.05, 6.83);
    this.mainCarGroup.add(rearSlidingDoorGlass);

    // Warm interior spill light illuminating the wooden balcony threshold
    this.doorwaySpill = new THREE.PointLight('#ffaa58', 1.35, 4.8, 1.8);
    this.doorwaySpill.position.set(0, 2.48, 7.22);
    this.mainCarGroup.add(this.doorwaySpill);

    // 5. Walkable Rear Open-Air Observation Deck (z ∈ [7.0, 10.6])
    pushBox(bDarkMahog, 2.72, 0.14, 3.65, 0, 0.55, 8.80);
    pushBox(bIron,      2.76, 0.12, 3.70, 0, 0.44, 8.80);
    // Partial canopy roof overhang over front portion of balcony
    pushBox(bDarkMahog, 2.86, 0.12, 1.35, 0, 3.06, 7.65);
    pushCyl(bIron, 0.036, 0.036, 2.44, 10, -1.26, 1.82, 8.22);
    pushCyl(bIron, 0.036, 0.036, 2.44, 10,  1.26, 1.82, 8.22);

    // Wrap-around mahogany & wrought iron observation railing (y = 1.58m top handrail)
    pushBox(bMahog, 0.09, 0.06, 3.58, -1.28, 1.58, 8.80);
    pushBox(bMahog, 0.09, 0.06, 3.58,  1.28, 1.58, 8.80);
    pushBox(bMahog, 2.66, 0.06, 0.09,  0.00, 1.58, 10.54);
    pushBox(bIron,  0.04, 0.04, 3.54, -1.28, 0.78, 8.80);
    pushBox(bIron,  0.04, 0.04, 3.54,  1.28, 0.78, 8.80);
    pushBox(bIron,  2.60, 0.04, 0.04,  0.00, 0.78, 10.54);

    for (let z = 7.2; z <= 10.54; z += 0.42) {
      pushCyl(bIron, 0.015, 0.015, 0.94, 8, -1.28, 1.09, z);
      pushCyl(bIron, 0.015, 0.015, 0.94, 8,  1.28, 1.09, z);
    }
    for (let x = -1.04; x <= 1.05; x += 0.345) {
      pushCyl(bIron, 0.015, 0.015, 0.94, 8, x, 1.09, 10.54);
    }
    // Corner brass finials & warm red rear marker lanterns
    for (const sx of [-1, 1]) {
      pushBox(bBrass, 0.08, 0.08, 0.08, sx * 1.28, 1.64, 10.54);
      pushCyl(bIron, 0.09, 0.09, 0.24, 12, sx * 1.22, 1.72, 10.54);
      pushGeo(bTailLamp, new THREE.SphereGeometry(0.062, 10, 8), sx * 1.22, 1.72, 10.62);
    }

    // 6. Vintage Tulip Ceiling Pendant Lamps in Main Carriage
    for (const z of [-2.8, 2.8]) {
      pushCyl(bBrass, 0.016, 0.016, 0.22, 10, 0, 2.92, z);
      pushGeo(bBrass, new THREE.ConeGeometry(0.16, 0.10, 16, 1, true), 0, 2.81, z);
      pushGeo(bLamp, new THREE.SphereGeometry(0.064, 12, 10), 0, 2.75, z);
    }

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

    // Front Passenger Carriage (z ∈ [-21.8, -7.8], center z = -14.8) — REAL Open Panoramic Windows & Full Interior
    const fcZ = -14.8;
    pushBox(fDarkMahog, 2.85, 0.14, 14.0, 0, 0.55, fcZ);
    pushBox(fCeiling,   2.90, 0.14, 14.0, 0, 3.08, fcZ);
    pushBox(fIron,      2.76, 0.14, 14.0, 0, 0.42, fcZ);

    for (let z = fcZ - 6.0; z <= fcZ + 6.0; z += 2.4) {
      pushBox(fMahog, 2.78, 0.09, 0.16, 0, 2.98, z);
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
      for (let z = fcZ - 4.8; z <= fcZ + 4.8; z += 1.6) {
        pushBox(fDarkMahog, 0.024, 0.28, 0.01, side * 0.62, 2.60, z);
        pushGeo(fBrass, new THREE.TorusGeometry(0.062, 0.010, 6, 12), side * 0.62, 2.40, z);
      }
    }

    // Open Rear Archway of Front Carriage (z = -7.85) so main car looks straight down the corridor
    pushBox(fDarkMahog, 0.92, 2.46, 0.16, -0.99, 1.85, -7.85);
    pushBox(fDarkMahog, 0.92, 2.46, 0.16,  0.99, 1.85, -7.85);
    pushBox(fDarkMahog, 1.06, 0.42, 0.16,  0.00, 2.87, -7.85);
    // Front Cab Partition of Front Carriage (z = -21.75) with warm cab door window
    pushBox(fDarkMahog, 0.92, 2.46, 0.16, -0.99, 1.85, -21.75);
    pushBox(fDarkMahog, 0.92, 2.46, 0.16,  0.99, 1.85, -21.75);
    pushBox(fDarkMahog, 1.06, 0.42, 0.16,  0.00, 2.87, -21.75);
    pushBox(fMahog,     0.98, 0.85, 0.12,  0.00, 1.05, -21.75);

    // Warm glowing ceiling pendant globes in front carriage
    for (let z = fcZ - 4.2; z <= fcZ + 4.2; z += 4.2) {
      pushCyl(fBrass, 0.016, 0.016, 0.22, 8, 0, 2.92, z);
      pushGeo(fBrass, new THREE.ConeGeometry(0.16, 0.10, 12, 1, true), 0, 2.81, z);
      pushGeo(fLamp, new THREE.SphereGeometry(0.072, 10, 8), 0, 2.74, z);
    }

    // Streamlined Vintage Locomotive Nose (z ∈ [-29.2, -21.9])
    pushBox(fDarkMahog, 2.84, 2.38, 4.6, 0, 1.76, -24.2);
    pushBox(fIron,      2.92, 0.22, 6.8, 0, 0.56, -25.4);
    pushCyl(fDarkMahog, 1.05, 1.42, 2.8, 12, 0, 1.48, -27.8, Math.PI / 2, 0, 0);
    pushCyl(fBrass,     1.44, 1.44, 0.08, 16, 0, 1.48, -26.5, Math.PI / 2, 0, 0);
    // Twin warm locomotive headlamps
    for (const sx of [-0.68, 0.68]) {
      pushCyl(fBrass, 0.16, 0.18, 0.24, 12, sx, 1.42, -29.1, Math.PI / 2, 0, 0);
      pushGeo(fLamp, new THREE.SphereGeometry(0.13, 10, 8), sx, 1.42, -29.22);
    }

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

    for (const sx of [-0.68, 0.68]) {
      // radiusBottom=0.14 (uv.y=0 at headlamp) -> radiusTop=2.2 (uv.y=1 forward at -Z)
      const coneGeo = new THREE.CylinderGeometry(2.2, 0.14, 24.0, 20, 1, true);
      coneGeo.translate(0, 12.0, 0);
      coneGeo.rotateX(-Math.PI / 2);
      const cone = new THREE.Mesh(coneGeo, this.headlightBeamMat);
      cone.position.set(sx, 1.42, -29.25);
      this.frontCarGroup.add(cone);
    }

    // Subtle interior glow light in front carriage
    this.frontCarGlow = new THREE.PointLight('#ffaa58', 2.0, 14.0, 1.6);
    this.frontCarGlow.position.set(0, 2.55, fcZ);
    this.frontCarGroup.add(this.frontCarGlow);
  }

  update(elapsed, dt, distance, speedNorm, sunColor, sunElevation, railClackImpulse, timeOfDay, reducedMotion, cabinDim = 0.0) {
    this.windowGlassMat.uniforms.uTime.value = elapsed;
    this.windowGlassMat.uniforms.uDistance.value = distance;
    this.windowGlassMat.uniforms.uSpeedNorm.value = speedNorm;
    this.windowGlassMat.uniforms.uSunColor.value.copy(sunColor);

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

    // Spring-damped leather strap physics scaled by train speed
    const swayForce = (Math.sin(elapsed * 1.35) * 0.85 * speedNorm + railClackImpulse * 2.1) * (reducedMotion ? 0.15 : 1.0);
    const k = 16.0;
    const damping = 2.8;

    for (let i = 0; i < this.straps.length; i++) {
      const s = this.straps[i];
      const accZ = -k * s.angleZ - damping * s.velZ + swayForce * Math.cos(s.phase * 0.35);
      s.velZ += accZ * dt;
      s.angleZ += s.velZ * dt;

      const accX = -k * s.angleX - damping * s.velX + railClackImpulse * 1.35 * Math.sin(s.phase);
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
