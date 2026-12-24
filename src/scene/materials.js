import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function normalizeForMerge(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

export function pushGeo(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = normalizeForMerge(geo);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (x || y || z) g.translate(x, y, z);
  bucket.push(g);
  geo.dispose();
}

export function pushBox(bucket, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  pushGeo(bucket, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
}

export function pushCyl(bucket, rt, rb, h, seg, x, y, z, rx = 0, ry = 0, rz = 0) {
  pushGeo(bucket, new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, rx, ry, rz);
}

export function createMergedMesh(bucket, material, castShadow = false, receiveShadow = false) {
  if (!bucket.length) return null;
  const merged = mergeGeometries(bucket, false);
  for (const g of bucket) g.dispose();
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

export function cloneTextureRepeat(tex, rx, ry) {
  const cloned = tex.clone();
  cloned.repeat.set(rx, ry);
  cloned.needsUpdate = true;
  return cloned;
}

export function createMahoganyPBR() {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  albedoCanvas.width = roughCanvas.width = bumpCanvas.width = size;
  albedoCanvas.height = roughCanvas.height = bumpCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const grain = Math.sin((u * 26.0 + Math.sin(v * 6.283 + u * 4.0) * 0.6) * Math.PI);
      const fineFiber = Math.sin(u * 220.0 + v * 12.0) * 0.5 + 0.5;
      const wear = Math.pow(Math.max(Math.sin(v * Math.PI), 0.001), 0.35);

      const idx = (y * size + x) * 4;
      const gNorm = grain * 0.5 + 0.5;

      aImg.data[idx + 0] = Math.min(255, 72 + gNorm * 38 + (1 - wear) * 26);
      aImg.data[idx + 1] = Math.min(255, 25 + gNorm * 16 + (1 - wear) * 14);
      aImg.data[idx + 2] = Math.min(255, 14 + gNorm * 9 + (1 - wear) * 8);
      aImg.data[idx + 3] = 255;

      const rough = Math.floor((0.24 + (1 - wear) * 0.32 + (1 - fineFiber) * 0.12) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      const bump = Math.floor((gNorm * 0.55 + fineFiber * 0.45) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);

  for (const t of [map, roughnessMap, bumpMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
  }

  return new THREE.MeshPhysicalMaterial({
    map,
    roughnessMap,
    bumpMap,
    bumpScale: 0.008,
    roughness: 1.0,
    metalness: 0.04,
    clearcoat: 0.44,
    clearcoatRoughness: 0.26,
  });
}

// Baked Contact AO Mahogany Plank Floor (grounding shadow under side benches & bulkheads)
export function createFloorWithContactAO() {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const endDist = Math.min(v, 1.0 - v);
    const endAO = THREE.MathUtils.smoothstep(endDist, 0.0, 0.08);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const plank = Math.floor(u * 14.0);
      const plankEdge = Math.abs((u * 14.0 - plank) - 0.5) * 2.0;
      const seam = 1.0 - THREE.MathUtils.smoothstep(plankEdge, 0.90, 0.99) * 0.42;

      // Strong Contact AO under left/right bench bases (u < 0.30 and u > 0.70)
      const centerDist = Math.abs(u - 0.5) * 2.0;
      const benchAO = 1.0 - THREE.MathUtils.smoothstep(centerDist, 0.36, 0.74) * 0.58;
      const ao = benchAO * (0.48 + 0.52 * endAO) * seam;

      const grain = Math.sin((u * 85.0 + Math.sin(v * 24.0 + plank * 1.7) * 0.8) * Math.PI) * 0.5 + 0.5;
      const plankShade = 0.86 + ((plank * 37) % 10) * 0.025;
      const idx = (y * w + x) * 4;

      img.data[idx + 0] = Math.min(255, (64 + grain * 26) * plankShade * ao);
      img.data[idx + 1] = Math.min(255, (28 + grain * 12) * plankShade * ao);
      img.data[idx + 2] = Math.min(255, (18 + grain * 8)  * plankShade * ao);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  return new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.48,
    metalness: 0.04,
    clearcoat: 0.28,
    clearcoatRoughness: 0.36,
  });
}

export function createEmeraldVelvetPBR() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);

  for (let i = 0; i < size * size; i++) {
    const fuzz = 110 + Math.random() * 45;
    img.data[i * 4 + 0] = fuzz;
    img.data[i * 4 + 1] = fuzz;
    img.data[i * 4 + 2] = fuzz;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const weaveBump = new THREE.CanvasTexture(canvas);
  weaveBump.wrapS = weaveBump.wrapT = THREE.RepeatWrapping;
  weaveBump.repeat.set(14, 14);

  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0c2f25'),
    roughness: 0.88,
    metalness: 0.0,
    sheen: 1.0,
    sheenRoughness: 0.35,
    sheenColor: new THREE.Color('#4f987c'),
    bumpMap: weaveBump,
    bumpScale: 0.004,
  });
}

export function createRoundedCushionGeo(w, h, len, r = 0.055) {
  const shape = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: len,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.translate(0, 0, -len * 0.5);
  return geo;
}

// Smooth barrel-vaulted carriage ceiling shell or curved arch rib (extruded along Z, centered at Z=0)
export function createArchedVaultGeo(halfW, archH, thick, length, segs = 12) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = -halfW + t * halfW * 2;
    const y = Math.cos((t - 0.5) * Math.PI) * archH;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const x = -halfW + t * halfW * 2;
    const y = Math.cos((t - 0.5) * Math.PI) * archH + thick;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

// Curved transom lunette filling the gap between a flat bulkhead top and vaulted ceiling arch
export function createArchLunetteGeo(halfW, archH, depth, segs = 12) {
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.lineTo(halfW, 0);
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const x = -halfW + t * halfW * 2;
    const y = Math.cos((t - 0.5) * Math.PI) * archH;
    shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

// Procedural woven burgundy linen curtain PBR material with antique-gold embroidered edge trim
export function createLinenCurtainPBR() {
  const size = 256;
  const aCanvas = document.createElement('canvas');
  const bCanvas = document.createElement('canvas');
  aCanvas.width = bCanvas.width = size;
  aCanvas.height = bCanvas.height = size;
  const aCtx = aCanvas.getContext('2d');
  const bCtx = bCanvas.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    // Canvas y=0 is top (UV v=1), y=size-1 is bottom hem (UV v=0)
    const v = 1.0 - y / (size - 1);
    for (let x = 0; x < size; x++) {
      // u=0 is pillar-side edge, u=1 is inner window-facing edge
      const u = x / (size - 1);

      // Tactile linen warp & weft weave pattern
      const warp = Math.sin(x * 1.65) * 0.5 + 0.5;
      const weft = Math.sin(y * 1.95) * 0.5 + 0.5;
      const weave = 0.88 + 0.12 * (warp * 0.55 + weft * 0.45);
      // Soft vertical fold shading aligned with the 5 geometric pleats
      const foldAO = 0.84 + 0.16 * (0.5 + 0.5 * Math.sin(u * 5.0 * Math.PI * 2.0));

      // Warm deep crimson-terracotta vintage railway cloth
      let r = 148 * weave * foldAO;
      let g = 46 * weave * foldAO;
      let b = 38 * weave * foldAO;

      // Subtle vertical jacquard stripe
      const stripe = Math.pow(Math.max(Math.sin(u * 20.0 * Math.PI), 0.0), 6.0) * 0.08;
      r += stripe * 36;
      g += stripe * 14;
      b += stripe * 10;

      // Antique-gold woven border trim along inner swept edge (u in [0.89, 0.96]) and bottom hem (v in [0.025, 0.075])
      const innerTrim = (u > 0.895 && u < 0.955) ? 1.0 : 0.0;
      const innerPiping = (u > 0.870 && u < 0.882) ? 0.65 : 0.0;
      const hemTrim = (v > 0.028 && v < 0.068) ? 1.0 : 0.0;
      const trim = Math.max(innerTrim, Math.max(innerPiping, hemTrim));
      if (trim > 0.0) {
        const trimWeave = 0.86 + 0.14 * ((x + y) % 2);
        const tr = 204 * trimWeave * foldAO;
        const tg = 162 * trimWeave * foldAO;
        const tb = 88 * trimWeave * foldAO;
        r = r * (1.0 - trim) + tr * trim;
        g = g * (1.0 - trim) + tg * trim;
        b = b * (1.0 - trim) + tb * trim;
      }

      const idx = (y * size + x) * 4;
      aImg.data[idx + 0] = Math.min(255, Math.max(0, r));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, g));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, b));
      aImg.data[idx + 3] = 255;

      const bump = Math.floor((warp * 0.5 + weft * 0.5) * 180 + trim * 55);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = Math.min(255, bump);
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bumpMap = new THREE.CanvasTexture(bCanvas);

  return new THREE.MeshPhysicalMaterial({
    map,
    bumpMap,
    bumpScale: 0.006,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.85,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#e09878'),
    side: THREE.DoubleSide,
  });
}

// Swept-back pleated cloth curtain panel (thin wavy drapery sheet, NOT a rigid tube!)
// Origin (0,0,0) is at the pillar-side outer edge & vertical center; extends along zDir (+1 or -1) into the window.
export function createSweptCurtainGeo(sideSign, zDir, topW = 0.46, waistW = 0.13, bottomW = 0.22, height = 1.25, segsU = 22, segsV = 14) {
  const vTie = 0.36; // Waist tieback at 36% up from bottom hem (y ≈ 2.03m)
  const cols = segsU + 1;
  const rows = segsV + 1;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices = [];

  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV; // 0 = bottom hem, 1 = top brass rings
    let width;
    if (v >= vTie) {
      const s = (v - vTie) / (1.0 - vTie);
      // Graceful sweeping concave swag from wide top header down to tight tieback
      width = THREE.MathUtils.lerp(waistW, topW, Math.pow(s, 1.45));
    } else {
      const s = (vTie - v) / vTie;
      const smoothS = s * s * (3.0 - 2.0 * s);
      width = THREE.MathUtils.lerp(waistW, bottomW, smoothS * 0.85 + 0.15 * s);
    }

    const waistEnv = Math.exp(-Math.pow((v - vTie) / 0.18, 2.0));
    const pleatAmp = THREE.MathUtils.lerp(0.030, 0.024, v) * (1.0 - 0.42 * waistEnv);
    const bulgeInward = (0.022 * waistEnv + 0.012 * (1.0 - v));

    for (let iu = 0; iu <= segsU; iu++) {
      const u = iu / segsU; // 0 = outer edge at pillar, 1 = inner swept window edge
      const idx = iv * cols + iu;

      // 5 deep organic vertical drapery folds
      const fold = Math.sin(u * 5.0 * Math.PI * 2.0);
      const secondary = Math.cos(u * 2.5 * Math.PI * 2.0 + v * 2.2) * 0.18;
      // Soft inward gather arch across cloth width + folds kept safely inside window glass
      const x = -sideSign * (bulgeInward * Math.sin(u * Math.PI) + (fold + secondary) * pleatAmp);
      // Subtle downward gravity droop near bottom inner hem & top swag
      const droop = -0.022 * Math.sin(u * Math.PI) * (1.0 - v) * (1.0 - waistEnv);
      const y = (v - 0.5) * height + droop;
      const z = zDir * (u * width);

      positions[idx * 3 + 0] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2 + 0] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Sculpted curved-scroll wooden bench armrest (X = length into cabin, Y = height, Z = thickness)
export function createArmrestGeo(lengthX, heightY, thickZ, sideSign = 1) {
  const hw = lengthX * 0.5;
  const hh = heightY * 0.5;
  const shape = new THREE.Shape();
  // Wall side is at +hw * sideSign, aisle scroll side is at -hw * sideSign
  const wallX = sideSign * hw;
  const aisleX = -sideSign * hw;
  const midX = -sideSign * hw * 0.35;
  shape.moveTo(wallX, -hh);
  shape.lineTo(aisleX + sideSign * 0.06, -hh);
  shape.quadraticCurveTo(aisleX, -hh, aisleX, -hh + 0.05);
  shape.lineTo(aisleX, hh - 0.06);
  shape.quadraticCurveTo(aisleX, hh + 0.02, midX, hh);
  shape.lineTo(wallX, hh - 0.015);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickZ,
    bevelEnabled: true,
    bevelThickness: 0.010,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -thickZ * 0.5);
  return geo;
}

// Organic faceted coastal basalt reef mound with deterministic angular crag displacement
export function createCraggyRockGeo(radiusTop, radiusBottom, height, radialSegs = 12, heightSegs = 4, seed = 1.0) {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegs, heightSegs);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const hNorm = (y + height * 0.5) / height;
    const ang = Math.atan2(z, x);

    const ridge = Math.sin(ang * 3.0 + seed * 4.1) * 0.14
                + Math.cos(ang * 5.0 - seed * 2.7 + hNorm * 2.2) * 0.09
                + Math.sin(ang * 7.0 + hNorm * 4.5 + seed) * 0.05;
    const scale = 1.0 + ridge * (0.45 + 0.55 * (1.0 - hNorm * 0.4));
    const yCrag = hNorm > 0.15
      ? (Math.sin(ang * 3.0 + seed * 1.9) * 0.18 + Math.cos(ang * 5.0 - seed * 3.3) * 0.11) * height * 0.35 * (r / Math.max(radiusBottom, 0.5))
      : 0.0;
    pos.setXYZ(i, x * scale, y + yCrag, z * scale);
  }
  const faceted = geo.toNonIndexed();
  geo.dispose();
  faceted.computeVertexNormals();
  return faceted;
}

// Curved-bow wooden coastal fishing boat hull (bow along -Z, stern along +Z, keel below y=0)
export function createBoatHullGeo(length = 8.6, beam = 2.6, depth = 1.15) {
  const hb = beam * 0.5;
  const shape = new THREE.Shape();
  // Plan view in XY (mapped to XZ after rotateX(-PI/2)): y = +5.2 (bow -> -Z), y = -3.4 (stern -> +Z)
  const bow = length * 0.60;
  const stern = -length * 0.40;
  shape.moveTo(0, bow);
  shape.bezierCurveTo(hb * 0.62, bow * 0.68, hb * 1.05, bow * 0.18, hb, -length * 0.06);
  shape.quadraticCurveTo(hb * 0.96, stern * 0.72, hb * 0.74, stern);
  shape.lineTo(-hb * 0.74, stern);
  shape.quadraticCurveTo(-hb * 0.96, stern * 0.72, -hb, -length * 0.06);
  shape.bezierCurveTo(-hb * 1.05, bow * 0.18, -hb * 0.62, bow * 0.68, 0, bow);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.rotateX(-Math.PI / 2);

  // Sculpt realistic V-hull taper toward keel + gentle upward sheer curve toward bow
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i); // 0 = keel bottom, depth = top deck/gunwale
    const z = pos.getZ(i); // -bow .. +stern
    const hNorm = THREE.MathUtils.clamp(y / depth, 0, 1);
    const keelTaper = THREE.MathUtils.lerp(0.64, 1.06, hNorm);
    const bowFactor = THREE.MathUtils.smoothstep(-z, -length * 0.15, bow);
    const sheerLift = bowFactor * bowFactor * 0.46 * hNorm + (1.0 - bowFactor) * 0.06 * hNorm;
    pos.setXYZ(i, x * keelTaper, y - depth * 0.42 + sheerLift, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Crisp 256px vintage railway clock dial texture (Arabic numerals, 60-min track & brass inner ring)
export function createClockDialTexture(isWarmGlow = false) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.47;

  // Warm parchment / softly backlit ivory dial face
  const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
  if (isWarmGlow) {
    grad.addColorStop(0.0, '#fffaf0');
    grad.addColorStop(0.80, '#f8e6c4');
    grad.addColorStop(1.0, '#d6b685');
  } else {
    grad.addColorStop(0.0, '#f5ecd9');
    grad.addColorStop(0.82, '#e4d4b5');
    grad.addColorStop(1.0, '#bda57e');
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Concentric railway minute rings
  ctx.strokeStyle = '#3a2b20';
  ctx.lineWidth = 3.0;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(58, 43, 32, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
  ctx.stroke();

  // 60 minute ticks + bold 12 hour markers
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI * 0.5;
    const isHour = i % 5 === 0;
    const isQuarter = i % 15 === 0;
    const r0 = r * (isQuarter ? 0.80 : isHour ? 0.82 : 0.86);
    const r1 = r * 0.92;
    ctx.strokeStyle = isHour ? '#211812' : 'rgba(42, 30, 22, 0.65)';
    ctx.lineWidth = isQuarter ? 4.2 : isHour ? 3.0 : 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Crisp vintage serif numerals 1..12
  ctx.fillStyle = '#1f1610';
  ctx.font = 'bold 26px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let h = 1; h <= 12; h++) {
    const a = (h / 12) * Math.PI * 2 - Math.PI * 0.5;
    const nr = r * 0.67;
    ctx.fillText(String(h), cx + Math.cos(a) * nr, cy + Math.sin(a) * nr + 1);
  }

  // Subtle heritage railway dial lettering
  ctx.fillStyle = 'rgba(46, 33, 24, 0.72)';
  ctx.font = '600 10px Georgia, serif';
  ctx.fillText('OCEAN LINE', cx, cy - r * 0.30);
  ctx.font = '600 9px Georgia, serif';
  ctx.fillText('NO. 6', cx, cy + r * 0.36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 512x256 weathered enamel railway station signboard texture ("海上小站 / SEA STATION")
export function createStationSignTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Weathered warm ivory enamel plate
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#f2ead9');
  bg.addColorStop(0.55, '#e8ddc6');
  bg.addColorStop(1.0, '#d5c6a8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Outer maritime indigo border frame
  ctx.strokeStyle = '#24344d';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.strokeStyle = 'rgba(36, 52, 77, 0.38)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Classic Japanese/coastal railway horizontal divider stripe
  ctx.fillStyle = '#26425c';
  ctx.fillRect(36, 152, w - 72, 14);
  ctx.fillStyle = '#b45638';
  ctx.fillRect(36, 166, w - 72, 4);

  // Main station title (serif)
  ctx.fillStyle = '#1b2432';
  ctx.font = '600 62px "Songti SC", "Noto Serif SC", "STSong", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('海 上 小 站', w * 0.5, 90);

  // English & line subtitle
  ctx.fillStyle = '#33465c';
  ctx.font = '600 18px Georgia, serif';
  ctx.fillText('SEA STATION · NO. 6', w * 0.5, 134);

  // Previous / Next station arrows below the divider bar
  ctx.fillStyle = '#253549';
  ctx.font = '500 22px "Songti SC", "PingFang SC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('◀ 潮汐湾', 48, 206);
  ctx.textAlign = 'right';
  ctx.fillText('星海灯塔 ▶', w - 48, 206);

  // Subtle corner brass rivets
  ctx.fillStyle = '#7c6240';
  for (const [rx, ry] of [[34, 34], [w - 34, 34], [34, h - 34], [w - 34, h - 34]]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const MATERIAL_TEX_KEYS = ['map', 'roughnessMap', 'bumpMap', 'normalMap', 'emissiveMap', 'aoMap', 'alphaMap'];

export function disposeObject3D(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of list) {
        if (!mat) continue;
        materials.add(mat);
        for (const key of MATERIAL_TEX_KEYS) {
          if (mat[key]) textures.add(mat[key]);
        }
      }
    }
  });

  for (const geo of geometries) geo.dispose();
  for (const tex of textures) tex.dispose();
  for (const mat of materials) mat.dispose();
}
