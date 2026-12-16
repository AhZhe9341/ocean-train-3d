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
