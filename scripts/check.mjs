import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const srcDir = path.join(root, 'src');

function walkJs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, out);
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) out.push(full);
  }
  return out;
}

const jsFiles = [...walkJs(srcDir), path.join(root, 'vite.config.js')];
const exportsMap = new Map();

// 1. V8 syntax check (--check) + export table
for (const file of jsFiles) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  const code = fs.readFileSync(file, 'utf8');
  const exps = new Set();
  for (const m of code.matchAll(/export\s+(?:const|function|class)\s+([A-Za-z0-9_]+)/g)) {
    exps.add(m[1]);
  }
  exportsMap.set(path.normalize(file), exps);
}

// 2. Relative ESM import -> export resolution
for (const file of jsFiles) {
  const code = fs.readFileSync(file, 'utf8');
  for (const m of code.matchAll(/import\s+\{([^}]+)\}\s+from\s+'(\.[^']+)'\s*;/g)) {
    const names = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    const target = path.normalize(path.resolve(path.dirname(file), m[2]));
    const targetExps = exportsMap.get(target);
    if (!targetExps) throw new Error(`Missing import target ${target} from ${file}`);
    for (const name of names) {
      if (!targetExps.has(name)) throw new Error(`Missing export "${name}" in ${target} (imported by ${file})`);
    }
  }
}

// 3. GLSL NaN-safe pow() & Three.js reserved chunk symbol collision check
const shaderDir = path.join(srcDir, 'shaders');
const reservedGlslDefs = /\bvec[34]\s+(?:RRTAndODTFit|ACESFilmicToneMapping|LinearTosRGB|sRGBToLinear)\s*\(/;
for (const name of fs.readdirSync(shaderDir)) {
  if (!name.endsWith('.js')) continue;
  const full = path.join(shaderDir, name);
  const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (/\bpow\s*\(/.test(line) && !line.includes('Math.pow') && !line.includes('pow(max(')) {
      throw new Error(`Unsafe GLSL pow() in src/shaders/${name}:${idx + 1}: ${line.trim()}`);
    }
    if (reservedGlslDefs.test(line)) {
      throw new Error(`Three.js reserved GLSL function redefinition in src/shaders/${name}:${idx + 1}: ${line.trim()}`);
    }
  });
}

// 4. Water, Sky, ToneMapFilm & Gull shader uniform parity
const appText = fs.readFileSync(path.join(srcDir, 'app', 'OceanTrainApp.js'), 'utf8');
const pipeText = fs.readFileSync(path.join(srcDir, 'render', 'CinematicPipeline.js'), 'utf8');
const landText = fs.readFileSync(path.join(srcDir, 'scene', 'SeaLandmarks.js'), 'utf8');
const carText = fs.readFileSync(path.join(srcDir, 'scene', 'CarriageInterior.js'), 'utf8');
const oceanText = fs.readFileSync(path.join(shaderDir, 'ocean.js'), 'utf8');
const skyText = fs.readFileSync(path.join(shaderDir, 'sky.js'), 'utf8');
const postText = fs.readFileSync(path.join(shaderDir, 'post.js'), 'utf8');
const carriageShText = fs.readFileSync(path.join(shaderDir, 'carriage.js'), 'utf8');

function extractUniforms(glsl) {
  return new Set([...glsl.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]));
}
function extractJsUniforms(source, matName, ctor) {
  const re = new RegExp(`this\\.${matName}\\s*=\\s*new ${ctor}\\(\\{([\\s\\S]*?)\\n\\s*\\}\\);`);
  const block = source.match(re);
  if (!block) throw new Error(`Missing ${matName} (${ctor})`);
  const uBlock = block[1].match(/uniforms:\s*\{([\s\S]*?)\n\s*\},/);
  if (!uBlock) throw new Error(`Missing uniforms block in ${matName}`);
  return new Set([...uBlock[1].matchAll(/(\w+)\s*:\s*\{/g)].map((m) => m[1]));
}
function assertSameSet(a, b, label) {
  const onlyA = [...a].filter((x) => !b.has(x));
  const onlyB = [...b].filter((x) => !a.has(x));
  if (onlyA.length || onlyB.length) {
    throw new Error(`[${label}] uniform mismatch: shader-only=${onlyA}, js-only=${onlyB}`);
  }
}

const waterGlsl =
  oceanText.match(/export const WATER_VERT = \/\* glsl \*\/ `([\s\S]*?)`;/)[1] +
  oceanText.match(/export const WATER_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(waterGlsl), extractJsUniforms(appText, 'waterMat', 'THREE\\.ShaderMaterial'), 'waterMat');

const skyGlsl = skyText.match(/export const SKY_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(skyGlsl), extractJsUniforms(appText, 'skyMat', 'THREE\\.ShaderMaterial'), 'skyMat');

const filmGlsl = postText.match(/export const TONEMAP_FILM_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(filmGlsl), extractJsUniforms(pipeText, 'filmPass', 'ShaderPass'), 'filmPass');
if (!pipeText.includes('this.filmPass.material.toneMapped = false')) {
  throw new Error('CinematicPipeline.js must set filmPass.material.toneMapped = false when rendering directly to screen');
}

const gullGlsl =
  carriageShText.match(/export const GULL_VERT = \/\* glsl \*\/ `([\s\S]*?)`;/)[1] +
  carriageShText.match(/export const GULL_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(gullGlsl), extractJsUniforms(landText, 'gullMat', 'THREE\\.ShaderMaterial'), 'gullMat');

const sprayGlsl =
  carriageShText.match(/export const SPRAY_VERT = \/\* glsl \*\/ `([\s\S]*?)`;/)[1] +
  carriageShText.match(/export const SPRAY_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(sprayGlsl), extractJsUniforms(carText, 'sprayMat', 'THREE\\.ShaderMaterial'), 'sprayMat');

const meteorGlsl =
  carriageShText.match(/export const METEOR_VERT = \/\* glsl \*\/ `([\s\S]*?)`;/)[1] +
  carriageShText.match(/export const METEOR_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(meteorGlsl), extractJsUniforms(landText, 'meteorMat', 'THREE\\.ShaderMaterial'), 'meteorMat');

const glassGlsl = carriageShText.match(/export const WINDOW_GLASS_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(glassGlsl), extractJsUniforms(carText, 'windowGlassMat', 'THREE\\.ShaderMaterial'), 'windowGlassMat');

const rainGlsl =
  carriageShText.match(/export const RAIN_VERT = \/\* glsl \*\/ `([\s\S]*?)`;/)[1] +
  carriageShText.match(/export const RAIN_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(rainGlsl), extractJsUniforms(carText, 'rainMat', 'THREE\\.ShaderMaterial'), 'rainMat');

const teaSteamGlsl =
  carriageShText.match(/export const TEA_STEAM_VERT = \/\* glsl \*\/ `([\s\S]*?)`;/)[1] +
  carriageShText.match(/export const TEA_STEAM_FRAG = \/\* glsl \*\/ `([\s\S]*?)`;/)[1];
assertSameSet(extractUniforms(teaSteamGlsl), extractJsUniforms(carText, 'teaSteamMat', 'THREE\\.ShaderMaterial'), 'teaSteamMat');

// 5. DOM ID parity & WCAG viewport zoom check against index.html
const htmlText = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (/user-scalable\s*=\s*no/i.test(htmlText)) {
  throw new Error('index.html must not set user-scalable=no (WCAG 1.4.4 pinch-zoom requirement)');
}
const htmlIds = new Set([...htmlText.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
for (const file of jsFiles) {
  const code = fs.readFileSync(file, 'utf8');
  for (const m of code.matchAll(/(?:getElementById|\$)\(\s*'([^']+)'\s*\)/g)) {
    if (!htmlIds.has(m[1])) {
      throw new Error(`DOM ID "${m[1]}" referenced in ${path.relative(root, file)} is missing in index.html`);
    }
  }
}

console.log(`check OK: ${jsFiles.length} JS modules, GLSL NaN-safety, shader uniforms, and DOM IDs verified.`);
