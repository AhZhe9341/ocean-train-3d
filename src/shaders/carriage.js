// --- 1.5 Physically Realistic Micro-Droplet Window Refraction (1:1 Metric Aspect, Zero White Donuts) ---
export const WINDOW_GLASS_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uSceneTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uDistance;
  uniform float uSpeedNorm;
  uniform float uRainIntensity;
  uniform vec3 uSunColor;
  uniform vec3 uInteriorLampColor;

  varying vec2 vUv;
  varying vec2 vWindowPos; // True metric coordinates in meters (x: 0..13.8m, y: 0..1.48m)
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  // Physical spherical-cap micro-droplet layer in 1:1 metric space (3mm - 9mm radius)
  // Returns vec4(refractOffset.xy, specularHighlight, lowerMicroShadow)
  vec4 microDropLayer(vec2 posM, float cellSizeM, float density, float minR, float maxR, bool gliding) {
    vec2 uv = posM / cellSizeM;
    if (gliding) {
      // Gentle downward slide angled backward (+Z) by train airflow speed
      uv.y += uTime * mix(0.20, 0.36, uSpeedNorm);
      uv.x -= uDistance * 0.042;
    }

    vec2 cell = floor(uv);
    vec2 frac = fract(uv) - 0.5;
    float rnd = hash12(cell);
    if (rnd > density) return vec4(0.0);

    vec2 jitter = (hash22(cell + 19.3) - 0.5) * 0.56;
    if (gliding) {
      float wiggle = sin(uTime * 0.85 + rnd * 18.0) * 0.08;
      jitter.x += wiggle;
    }

    vec2 deltaM = (frac - jitter) * cellSizeM;
    float radiusM = mix(minR, maxR, hash12(cell + 43.1));

    // Slight tear-drop elongation along gravity for gliding beads
    vec2 shapeDelta = deltaM;
    if (gliding && shapeDelta.y > 0.0) shapeDelta.y *= 0.72;
    float r = length(shapeDelta);

    vec2 refractOff = vec2(0.0);
    float spec = 0.0;
    float shadow = 0.0;

    if (r < radiusM) {
      vec2 n2 = shapeDelta / max(radiusM, 1e-4);
      float nz = sqrt(max(0.0, 1.0 - dot(n2, n2)));
      vec3 dropN = normalize(vec3(n2.x, n2.y, nz));
      float edgeSoft = smoothstep(radiusM, radiusM * 0.84, r);

      refractOff = -n2 * 0.011 * edgeSoft;

      // Pinpoint directional specular highlight on upper sky-facing edge ONLY (NO 360 white ring)
      vec3 lightHalf = normalize(vec3(0.28, 0.76, 0.58));
      spec = safePow(max(dot(dropN, lightHalf), 0.0), 48.0) * 0.52 * edgeSoft;

      // Delicate internal micro-shadow along lower opposite crescent
      float lowerCrescent = smoothstep(0.15, 0.88, -n2.y) * smoothstep(0.35, 0.92, r / radiusM);
      shadow = lowerCrescent * 0.16 * edgeSoft;
    } else if (gliding) {
      // Refraction-only glossy wet trail behind gliding droplet (ZERO milky white overlay)
      vec2 trailVec = deltaM;
      float trailSlopeX = -0.35 * uSpeedNorm;
      float along = trailVec.y;
      if (along > 0.0 && along < radiusM * 5.2) {
        float perp = trailVec.x - along * trailSlopeX;
        float trailW = radiusM * mix(0.42, 0.12, along / (radiusM * 5.2));
        float tMask = smoothstep(trailW, 0.0, abs(perp)) * (1.0 - along / (radiusM * 5.2));
        refractOff = vec2(perp / max(trailW, 1e-4), 0.15) * tMask * 0.0025;
      }
    }

    return vec4(refractOff, spec, shadow);
  }

  void main() {
    vec2 screenUV = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 N = normalize(vNormal);

    // Weather-driven droplet density: sparse crisp mist in clear weather, lively rain trails in sea rain
    float rainAmt = clamp(uRainIntensity, 0.15, 1.0);
    float sillProximity = max(smoothstep(0.26, 0.0, vWindowPos.y), smoothstep(1.26, 1.48, vWindowPos.y));
    float staticDensity = mix(mix(0.04, 0.19, rainAmt), mix(0.16, 0.46, rainAmt), sillProximity);
    float glideDensity = mix(0.05, 0.34, rainAmt);

    vec4 dStatic = microDropLayer(vWindowPos, 0.052, staticDensity, 0.0026, mix(0.0052, 0.0066, rainAmt), false);
    vec4 dGlide  = microDropLayer(vWindowPos + vec2(3.7, 1.1), 0.112, glideDensity, 0.0042, mix(0.0078, 0.0096, rainAmt), true);

    vec2 refractShift = dStatic.xy + dGlide.xy;
    float pinpointSpec = dStatic.z + dGlide.z;
    float microShadow = clamp(dStatic.w + dGlide.w, 0.0, 0.22);

    // True screen-space refraction with ultra-subtle chromatic dispersion
    vec2 uvR = clamp(screenUV + refractShift * 1.07, 0.002, 0.998);
    vec2 uvG = clamp(screenUV + refractShift,        0.002, 0.998);
    vec2 uvB = clamp(screenUV + refractShift * 0.93, 0.002, 0.998);

    vec3 refractedScene = vec3(
      texture2D(uSceneTex, uvR).r,
      texture2D(uSceneTex, uvG).g,
      texture2D(uSceneTex, uvB).b
    );
    refractedScene = clamp(refractedScene, vec3(0.0), vec3(24.0));

    // Delicate lower crescent micro-shadow inside beads
    refractedScene *= (1.0 - microShadow);

    // Very light condensation only within 6cm of bottom/top mahogany window sill (softly richer in rain)
    float sillMist = max(smoothstep(0.06, 0.0, vWindowPos.y), smoothstep(1.42, 1.48, vWindowPos.y)) * mix(0.07, 0.17, rainAmt);
    vec3 mistCol = mix(uSunColor, vec3(0.75, 0.82, 0.90), 0.5) * sillMist;

    // Grazing-angle Schlick Fresnel reflection
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * safePow(1.0 - NdotV, 5.0);
    vec3 glassReflect = mix(uInteriorLampColor * 0.16, uSunColor * 0.28, 0.55) * fresnel;

    vec3 specCol = mix(uSunColor, vec3(1.0, 0.98, 0.94), 0.45) * pinpointSpec;
    vec3 finalCol = mix(refractedScene, refractedScene * 0.94 + mistCol, sillMist) + glassReflect + specCol;

    gl_FragColor = vec4(clamp(finalCol, vec3(0.0), vec3(24.0)), 1.0);
  }
`;

// --- 1.6 Volumetric God Rays, Dust Motes & Soft Fresnel Volumetric Light Beams ---
export const GOD_RAYS_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uSunColor;
  uniform float uIntensity;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPos;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float NdotV = clamp(abs(dot(normalize(vNormal), V)), 0.0, 1.0);
    float edgeFade = safePow(NdotV, 1.8);
    float lengthFade = smoothstep(0.0, 0.16, vUv.y) * safePow(1.0 - clamp(vUv.y, 0.0, 1.0), 1.85);
    float shimmer = 0.86 + 0.14 * sin(vUv.x * 18.0 + uTime * 0.6) * cos(vUv.y * 9.0 - uTime * 0.35);

    float alpha = clamp(edgeFade * lengthFade * shimmer * uIntensity * 0.14, 0.0, 0.42);
    gl_FragColor = vec4(clamp(uSunColor * 1.35, vec3(0.0), vec3(12.0)), alpha);
  }
`;

export const LIGHTHOUSE_BEAM_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uBeamColor;
  uniform float uIntensity;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPos;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float NdotV = clamp(abs(dot(normalize(vNormal), V)), 0.0, 1.0);
    float edge = smoothstep(0.08, 1.0, NdotV);
    float softEdge = safePow(edge, 2.1);
    float u = clamp(vUv.y, 0.0, 1.0);
    float tipFade = smoothstep(0.0, 0.035, u) * exp(-u * 1.65) * safePow(1.0 - u, 1.35);
    float coreBoost = 1.0 + 0.55 * safePow(NdotV, 5.0) * exp(-u * 2.4);
    float alpha = clamp(softEdge * tipFade * uIntensity, 0.0, 0.62);
    gl_FragColor = vec4(clamp(uBeamColor * coreBoost, vec3(0.0), vec3(12.0)), alpha);
  }
`;

export const DUST_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;

  attribute float aScale;
  attribute float aPhase;

  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.35 + aPhase) * 0.11;
    p.y += cos(uTime * 0.28 + aPhase * 1.3) * 0.08;
    p.z += sin(uTime * 0.22 + aPhase * 0.7) * 0.13;

    vec4 worldPos = modelMatrix * vec4(p, 1.0);
    vec4 mvPos = viewMatrix * worldPos;

    float inSunbeam = smoothstep(-0.45, 0.95, worldPos.x) * smoothstep(0.65, 1.65, worldPos.y);
    float twinkle = 0.55 + 0.45 * sin(uTime * 1.8 + aPhase * 4.0);
    vAlpha = inSunbeam * twinkle;

    gl_PointSize = clamp(aScale * uPixelRatio * (17.0 / max(-mvPos.z, 0.5)), 1.4, 10.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

export const DUST_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  varying float vAlpha;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float softDisk = safePow(1.0 - d * 2.0, 2.2);
    gl_FragColor = vec4(clamp(uSunColor * 1.8, vec3(0.0), vec3(12.0)), clamp(softDisk * vAlpha * 0.68 * uSunIntensity, 0.0, 1.0));
  }
`;

// --- 1.6b Distant Instanced Seagull Silhouettes (GPU Wing Flap + Glide Envelope + Horizon Haze) ---
export const GULL_VERT = /* glsl */ `
  uniform float uTime;

  attribute float aPhase;
  attribute float aFlapSpeed;

  varying vec3 vWorldPos;
  varying float vWingSpan;

  void main() {
    vec3 pos = position;
    float wingDist = abs(pos.x);
    vWingSpan = wingDist;

    // Alternate gently between serene soaring glides and relaxed wingbeats
    float glideEnv = 0.25 + 0.75 * smoothstep(-0.25, 0.45, sin(uTime * 0.42 + aPhase * 1.7));
    float flap = sin(uTime * aFlapSpeed + aPhase);
    float tipLag = sin(uTime * aFlapSpeed + aPhase - wingDist * 1.15);

    pos.y += (wingDist * 0.24 * flap + wingDist * wingDist * 0.26 * tipLag) * glideEnv + wingDist * 0.09;

    vec4 worldPos = modelMatrix * instanceMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

export const GULL_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSunColor;
  uniform vec3 uSkyHorizonColor;
  uniform float uOpacity;

  varying vec3 vWorldPos;
  varying float vWingSpan;

  void main() {
    float dist = length(cameraPosition - vWorldPos);
    // Warm sunlit silhouette with soft golden edge catch along wingtips
    vec3 bodyCol = mix(vec3(0.09, 0.08, 0.11), uSkyHorizonColor * 0.36, 0.45);
    vec3 rimCol = mix(bodyCol, uSunColor * 0.85, smoothstep(0.25, 0.80, vWingSpan) * 0.42);
    float haze = 1.0 - exp(-dist * 0.0055);
    vec3 finalCol = mix(rimCol, uSkyHorizonColor, clamp(haze * 0.72, 0.0, 0.82));
    gl_FragColor = vec4(clamp(finalCol, vec3(0.0), vec3(12.0)), clamp(uOpacity, 0.0, 1.0));
  }
`;

// --- 1.6c Rear Observation Deck Sea Mist & Wake Spray (GPU Soft Particles) ---
export const SPRAY_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSpeedNorm;
  uniform float uPixelRatio;

  attribute float aSeed;
  attribute float aSide;

  varying float vAlpha;

  void main() {
    // Each spray wisp recycles smoothly behind the rear wheels (+Z) scaled by train speed
    float cycleSpeed = 0.22 + 0.58 * uSpeedNorm;
    float life = fract(aSeed + uTime * cycleSpeed);

    // Originate tightly around left/right rail wheels (x ≈ ±1.05m, z ≈ 8.0m) and billow outward & upward
    float x = aSide * (0.82 + 0.45 * fract(aSeed * 17.3) + life * (1.25 + 0.65 * fract(aSeed * 31.7)));
    float z = 7.8 + life * (11.5 + 7.5 * uSpeedNorm) + fract(aSeed * 11.1) * 1.4;
    float y = 0.14 + pow(max(life, 1e-4), 0.72) * (0.95 + 0.85 * fract(aSeed * 23.9))
            + sin(uTime * 1.9 + aSeed * 19.0) * 0.10 * life;

    vec4 worldPos = modelMatrix * vec4(x, y, z, 1.0);
    vec4 mvPos = viewMatrix * worldPos;

    float env = smoothstep(0.0, 0.16, life) * (1.0 - smoothstep(0.42, 1.0, life));
    vAlpha = env * smoothstep(0.05, 0.35, uSpeedNorm);

    float sizeScale = mix(0.65, 1.85, life) * (0.8 + 0.5 * fract(aSeed * 43.1));
    gl_PointSize = clamp(sizeScale * uPixelRatio * (180.0 / max(-mvPos.z, 1.0)), 6.0, 78.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

export const SPRAY_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSunColor;
  uniform vec3 uSkyHorizonColor;
  uniform float uNightMask;

  varying float vAlpha;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float puff = safePow(1.0 - d * 2.0, 2.1);

    vec3 dayMist = mix(uSkyHorizonColor * 0.92, uSunColor * 1.15, 0.38);
    vec3 nightMist = vec3(0.20, 0.36, 0.54);
    vec3 col = mix(dayMist, nightMist, uNightMask);

    float alpha = clamp(puff * vAlpha * mix(0.24, 0.15, uNightMask), 0.0, 0.32);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(12.0)), alpha);
  }
`;

// --- 1.6d Occasional Night Sky Shooting Star Streak ---
export const METEOR_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const METEOR_FRAG = /* glsl */ `
  precision highp float;

  uniform float uProgress;
  uniform float uNightMask;

  varying vec2 vUv;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  void main() {
    // vUv.x = 0 (tail) -> 1 (bright leading head); vUv.y = 0..1 across thin streak width
    float across = abs(vUv.y - 0.5) * 2.0;
    float core = exp(-across * across * 9.5);
    float tail = safePow(clamp(vUv.x, 0.0, 1.0), 2.6) * smoothstep(1.0, 0.92, vUv.x);
    float head = exp(-safePow(1.0 - vUv.x, 2.0) * 140.0) * exp(-across * across * 4.5);

    float lifeEnv = smoothstep(0.0, 0.14, uProgress) * (1.0 - smoothstep(0.62, 1.0, uProgress));
    float intensity = (tail * core * 1.35 + head * 2.8) * lifeEnv * uNightMask;
    if (intensity < 0.004) discard;

    vec3 col = mix(vec3(0.62, 0.80, 1.0), vec3(1.0, 0.98, 0.92), clamp(vUv.x * 1.15, 0.0, 1.0));
    gl_FragColor = vec4(clamp(col * (1.8 + head * 2.5), vec3(0.0), vec3(16.0)), clamp(intensity, 0.0, 1.0));
  }
`;

// --- 1.6e Exterior Slanted Sea Rain Streaks (1 Draw Call, hidden when clear) ---
export const RAIN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSpeedNorm;

  attribute float aSeed;
  attribute float aEnd; // 0.0 = top of rain streak, 1.0 = bottom leading tip

  varying float vTip;

  void main() {
    float fallRate = 1.45 + fract(aSeed * 19.7) * 0.55;
    float cycle = fract(aSeed + uTime * fallRate);

    // Originate in a cylinder band outside the carriage windows & rear deck
    vec3 p = position;
    float yTop = mix(6.8, -0.4, cycle);
    float streakLen = 0.58 + 0.34 * fract(aSeed * 37.3);
    float windZ = (0.32 + 1.15 * uSpeedNorm) * streakLen;
    float windX = (position.x >= 0.0 ? -0.10 : 0.10) * streakLen;

    p.y = yTop - aEnd * streakLen;
    p.z = mod(p.z + uTime * (1.8 + 11.5 * uSpeedNorm) + 18.0, 36.0) - 18.0 + aEnd * windZ;
    p.x += aEnd * windX;

    vTip = aEnd;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const RAIN_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSunColor;
  uniform vec3 uSkyHorizonColor;
  uniform float uRainIntensity;

  varying float vTip;

  void main() {
    vec3 col = mix(uSkyHorizonColor * 0.95 + vec3(0.22, 0.28, 0.36), uSunColor * 1.12, 0.35);
    float alpha = mix(0.08, 0.36, vTip) * clamp(uRainIntensity, 0.0, 1.0);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(12.0)), clamp(alpha, 0.0, 0.42));
  }
`;

// --- 1.6f Subtle Rising Warm Tea Steam Wisps above Porcelain Teacup ---
export const TEA_STEAM_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;

  attribute float aSeed;

  varying float vAlpha;

  void main() {
    float life = fract(aSeed + uTime * 0.28);
    vec3 p = position;
    p.y += life * 0.24;
    p.x += sin(uTime * 1.6 + aSeed * 19.0 + life * 4.5) * 0.016 * life;
    p.z += cos(uTime * 1.4 + aSeed * 27.0 + life * 3.8) * 0.018 * life + life * 0.025;

    vec4 mvPos = viewMatrix * modelMatrix * vec4(p, 1.0);
    vAlpha = smoothstep(0.0, 0.20, life) * (1.0 - smoothstep(0.45, 1.0, life));

    float size = mix(10.0, 26.0, life);
    gl_PointSize = clamp(size * uPixelRatio * (1.4 / max(-mvPos.z, 0.35)), 4.0, 38.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

export const TEA_STEAM_FRAG = /* glsl */ `
  precision highp float;

  uniform float uSteamBoost;

  varying float vAlpha;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float wisp = safePow(1.0 - d * 2.0, 2.2);
    float alpha = clamp(wisp * vAlpha * (0.14 + 0.24 * uSteamBoost), 0.0, 0.42);
    gl_FragColor = vec4(vec3(0.96, 0.90, 0.82), alpha);
  }
`;
