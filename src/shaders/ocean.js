// --- 1.1 Water Vertex Shader: 4-Layer Gerstner Waves + Planar Reflection Projection ---
export const WATER_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uDistance;
  uniform mat4 uRefMatrix;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec4 vClipPos;
  varying vec4 vRefUv;

  vec3 gerstnerWave(vec4 wave, vec3 p, inout vec3 tangent, inout vec3 binormal) {
    float steepness = wave.z;
    float wavelength = wave.w;
    float k = 6.28318530718 / wavelength;
    float c = sqrt(9.8 / k);
    vec2 d = normalize(wave.xy);
    float f = k * (dot(d, p.xz) - c * uTime);
    float a = steepness / k;

    tangent += vec3(
      -d.x * d.x * (steepness * sin(f)),
      d.x * (steepness * cos(f)),
      -d.x * d.y * (steepness * sin(f))
    );
    binormal += vec3(
      -d.x * d.y * (steepness * sin(f)),
      d.y * (steepness * cos(f)),
      -d.y * d.y * (steepness * sin(f))
    );

    return vec3(
      d.x * (a * cos(f)),
      a * sin(f),
      d.y * (a * cos(f))
    );
  }

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vec3 waveCoord = worldPosition.xyz + vec3(0.0, 0.0, -uDistance);

    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);
    vec3 disp = vec3(0.0);

    disp += gerstnerWave(vec4( 0.85,  0.52, 0.036, 7.8), waveCoord, tangent, binormal);
    disp += gerstnerWave(vec4(-0.42,  0.90, 0.028, 4.3), waveCoord, tangent, binormal);
    disp += gerstnerWave(vec4( 0.95, -0.30, 0.018, 2.4), waveCoord, tangent, binormal);
    disp += gerstnerWave(vec4(-0.70, -0.71, 0.014, 1.45), waveCoord, tangent, binormal);

    float waveFade = 1.0 - smoothstep(38.0, 155.0, length(worldPosition.xz - cameraPosition.xz));
    worldPosition.xyz += disp * waveFade;
    vWorldPos = worldPosition.xyz;
    vNormal = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(cross(binormal, tangent)), waveFade));

    vRefUv = uRefMatrix * worldPosition;
    vClipPos = projectionMatrix * viewMatrix * worldPosition;
    gl_Position = vClipPos;
  }
`;

// --- 1.2 Water Fragment Shader: 8-Octave Analytical Wavelets + Real-Time Planar Reflection + Two-Layer Physical Wake ---
export const WATER_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uDistance;
  uniform float uSpeedNorm;
  uniform float uNightMask;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform vec3 uWaterLightDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyHorizonColor;
  uniform vec3 uSkyZenithColor;
  uniform sampler2D uPlanarRefMap;
  uniform sampler2D uRefractionMap;
  uniform sampler2D uSceneDepthMap;
  uniform samplerCube uEnvMap;
  uniform vec2 uLighthousePos;
  uniform vec2 uStationPos;
  uniform float uPoleOffsetZ;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec4 vClipPos;
  varying vec4 vRefUv;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  // Organic circular bioluminescent plankton pinpoint layer (strictly bounded inside cell, zero square tiles)
  float bioSparkleLayer(vec2 p, float t) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float rnd = hash21(cell + vec2(13.7, 29.1));
    if (rnd < 0.72) return 0.0;

    vec2 jitter = vec2(
      hash21(cell + vec2(41.3, 17.9)),
      hash21(cell + vec2(73.1, 53.7))
    ) * 0.56 + 0.22;
    float d = length(f - jitter);
    float radius = mix(0.055, 0.115, hash21(cell + vec2(91.7, 7.3)));
    float dotGlow = exp(-d * d / max(radius * radius, 1e-4)) * smoothstep(0.21, 0.05, d);
    float twinkle = 0.35 + 0.65 * (0.5 + 0.5 * sin(t * (2.6 + rnd * 3.4) + rnd * 47.0));
    return dotGlow * twinkle;
  }

  // High-frequency organic cellular foam webbing (clear dark water shows through lace holes)
  float cellularLace(vec2 p) {
    vec2 warp = vec2(
      valueNoise(p * 0.45 + vec2(1.7, 9.2)),
      valueNoise(p * 0.45 + vec2(8.3, 2.8))
    );
    vec2 q = p + (warp - 0.5) * 1.45;
    vec2 i = floor(q);
    vec2 f = fract(q);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 o = vec2(hash21(i + g), hash21(i + g + vec2(37.2, 17.9)));
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    float edge = sqrt(d2) - sqrt(d1);
    float web = 1.0 - smoothstep(0.03, 0.24, edge);
    float breakup = valueNoise(q * 2.1 + vec2(4.2, -3.1));
    return web * smoothstep(0.28, 0.78, breakup);
  }

  // 6-octave analytical directional wavelets with smooth exp(sin-1) crests & Nyquist distance filtering
  vec2 computeOceanSlope(vec2 pos, float dist) {
    vec2 slope = vec2(0.0);
    vec2 p = pos;
    float freq = 0.22;
    float amp = 0.076;
    float speed = 0.92;
    float angle = 0.34;

    for (int i = 0; i < 6; i++) {
      float nyquist = 1.0 - smoothstep(16.0 / max(freq, 0.05), 54.0 / max(freq, 0.05), dist);
      if (nyquist < 0.01) break;

      vec2 dir = vec2(cos(angle), sin(angle));
      float phase = dot(dir, p) * freq + uTime * speed;
      float w = exp(sin(phase) - 1.0);
      float dW = w * cos(phase) * freq * amp * nyquist;

      slope += dir * dW;
      p -= dir * dW * 0.42;

      freq *= 1.46;
      amp *= 0.74;
      speed *= 1.12;
      angle += 1.08;
    }
    return slope;
  }

  float linearizeDepth(float z) {
    float zNdc = clamp(z, 0.0, 1.0) * 2.0 - 1.0;
    float denom = max(uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear), 1e-4);
    return (2.0 * uCameraNear * uCameraFar) / denom;
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec2 scrollXZ = vWorldPos.xz + vec2(0.0, -uDistance);
    float dist = length(cameraPosition - vWorldPos);
    vec2 slope = computeOceanSlope(scrollXZ, dist);

    // Two-layer physically grounded rear ocean wake (zero blurry milky-white stripes)
    float wakeFactor = smoothstep(0.02, 0.35, uSpeedNorm);
    float wakeFoam = 0.0;
    float bioGlow = 0.0;
    if (wakeFactor > 0.001 && abs(vWorldPos.x) < 16.0 && vWorldPos.z > -32.0 && vWorldPos.z < 64.0) {
      float absX = abs(vWorldPos.x);
      float signX = vWorldPos.x >= 0.0 ? 1.0 : -1.0;
      float behindZ = max(vWorldPos.z - 7.2, 0.0);

      // Layer A: Outer Kelvin V-Wake & Transverse Stern Waves (Normal Perturbation ONLY, ZERO white paint)
      float vArmX = 1.40 + behindZ * 0.30;
      float vDist = absX - vArmX;
      float vEnv = smoothstep(0.0, 2.2, behindZ) * exp(-behindZ * 0.036) * exp(-vDist * vDist * 0.62);
      float sternEnv = smoothstep(0.0, 1.4, behindZ) * exp(-behindZ * 0.065) * (1.0 - smoothstep(0.0, vArmX + 0.8, absX));
      float sideHull = smoothstep(1.15, 1.50, absX) * (1.0 - smoothstep(1.90, 3.60, absX))
                     * smoothstep(-30.0, -22.0, vWorldPos.z) * (1.0 - smoothstep(8.5, 11.5, vWorldPos.z));

      // Multi-phase dispersive ripples (3 frequencies & phase velocities so it never scrolls like a conveyor belt)
      float p1 = vDist * 3.8 - uTime * 4.6 - uDistance * 0.28;
      float p2 = vDist * 7.2 - uTime * 6.9 - uDistance * 0.46;
      float p3 = behindZ * 2.6 - uTime * 3.8 - uDistance * 0.32;

      float dKelvin = cos(p1) * 0.17 + cos(p2) * 0.095;
      float dStern  = cos(p3) * 0.13 + cos(p3 * 1.85 + absX * 1.4) * 0.06;

      vec2 wakeSlope = vec2(0.0);
      wakeSlope.x += signX * dKelvin * vEnv * 1.35 + signX * cos(absX * 6.2 - uTime * 5.2) * sideHull * 0.14;
      wakeSlope.y += (-dKelvin * 0.30 * vEnv + dStern * sternEnv) * 1.15;
      slope += wakeSlope * wakeFactor;

      // Layer B: Inner Rail-Wheel Turbulent Foam (Crisp High-Frequency Cellular Foam Lace)
      float railD = (absX - 0.92) / 0.34;
      float railBand = exp(-railD * railD);
      float sternVortex = smoothstep(0.0, 0.9, behindZ) * exp(-max(0.0, vWorldPos.z - 8.5) * 0.13);
      float innerMask = (railBand * 0.95 + (1.0 - smoothstep(0.0, 1.45, absX)) * 0.38) * sternVortex;
      innerMask += sideHull * 0.28;

      if (innerMask > 0.02) {
        vec2 foamUvA = vec2(vWorldPos.x * 2.8, (vWorldPos.z - uDistance * 0.82) * 1.9 + uTime * 0.45);
        vec2 foamUvB = vec2(vWorldPos.x * 5.4, (vWorldPos.z - uDistance * 0.55) * 3.6 - uTime * 0.35);
        float lace = cellularLace(foamUvA) * 0.68 + cellularLace(foamUvB) * 0.52;
        float crispLace = smoothstep(0.56, 0.84, lace * (0.65 + 0.55 * innerMask));
        wakeFoam = crispLace * clamp(innerMask * 1.15, 0.0, 0.76) * wakeFactor;

        // Subtle night bioluminescent "Blue Tears" phytoplankton stirred by rail wheels
        if (uNightMask > 0.05) {
          vec2 bioBase = vec2(vWorldPos.x, vWorldPos.z - uDistance * 0.76);
          vec2 flowWarp = vec2(
            valueNoise(bioBase * 1.35 + vec2(1.7, uTime * 0.42)),
            valueNoise(bioBase * 1.35 + vec2(6.3, -uTime * 0.36))
          ) - 0.5;
          vec2 warped = bioBase + flowWarp * 0.42;

          // Smooth silk-like bioluminescent filaments hugging turbulent foam lace
          float eddy = valueNoise(warped * 2.4 + vec2(0.0, uTime * 0.55));
          float fineMist = valueNoise(warped * 5.2 - vec2(uTime * 0.25, uTime * 0.40));
          float softRibbon = smoothstep(0.32, 0.84, eddy * 0.65 + fineMist * 0.35) * (0.28 + 0.72 * crispLace);

          // Fine circular pinpoint plankton motes (2 rotated isotropic scales, Nyquist-faded with distance)
          float moteFade = 1.0 - smoothstep(10.0, 34.0, dist);
          float sparkle = 0.0;
          if (moteFade > 0.01) {
            mat2 rotBio = mat2(0.80, 0.60, -0.60, 0.80);
            vec2 p1 = warped * 7.5 + vec2(0.0, uTime * 0.28);
            vec2 p2 = rotBio * (warped * 11.5) + vec2(3.1, -uTime * 0.22);
            sparkle = (bioSparkleLayer(p1, uTime) * 0.85 + bioSparkleLayer(p2, uTime * 1.15) * 0.65) * moteFade;
          }

          bioGlow = (softRibbon * 0.52 + sparkle * 0.95) * clamp(innerMask * 1.15, 0.0, 1.0) * wakeFactor * uNightMask;
        }
      }
    }

    // Waterline contact foam & gentle surge ripples around lighthouse reef, station pilings & utility poles
    float contactFoam = 0.0;

    // (a) Lighthouse rocky reef + side breakwater boulders
    vec2 dLh = vWorldPos.xz - uLighthousePos;
    if (abs(dLh.x) < 22.0 && abs(dLh.y) < 22.0) {
      float rMain = length(dLh) - 13.0;
      float rB1 = length(dLh - vec2(5.6, -2.8)) - 4.9;
      float rB2 = length(dLh - vec2(-6.2, 2.4)) - 4.3;
      float dReef = min(rMain, min(rB1, rB2));
      if (dReef < 5.2) {
        float rockNoise = valueNoise(dLh * 0.34 + vec2(2.3, -1.7));
        float dMod = dReef + (rockNoise - 0.5) * 1.15;
        float surgePhase = uTime * 1.15 - dMod * 1.15 + rockNoise * 2.8;
        float surge = 0.5 + 0.5 * sin(surgePhase);
        float hug = exp(-max(dMod, 0.0) * 1.05);
        float ringD = (dMod - (1.25 + surge * 0.95)) / 0.85;
        float ring = exp(-ringD * ringD) * 0.52;
        float reefMask = clamp((hug * 0.92 + ring) * smoothstep(-1.4, -0.1, dMod), 0.0, 1.0);
        if (reefMask > 0.02) {
          float lace = cellularLace(dLh * 0.62 + vec2(uTime * 0.14, -uTime * 0.10));
          float spray = smoothstep(0.26, 0.78, lace * 0.82 + reefMask * 0.55);
          contactFoam = max(contactFoam, spray * reefMask * 0.78);
        }
        vec2 outDir = dLh / max(length(dLh), 0.1);
        slope += outDir * cos(dMod * 2.4 - uTime * 2.1) * exp(-max(dMod, 0.0) * 0.38) * 0.075;
      }
    }

    // (b) Floating wooden sea station pilings (4x4 grid) & water-entry timber steps
    vec2 dSt = vWorldPos.xz - uStationPos;
    if (abs(dSt.x) < 9.0 && abs(dSt.y) < 9.0) {
      float gx = clamp(floor((dSt.x + 3.4) / 2.2667 + 0.5), 0.0, 3.0) * 2.2667 - 3.4;
      float gz = clamp(floor((dSt.y + 6.0) / 4.0 + 0.5), 0.0, 3.0) * 4.0 - 6.0;
      float dPiling = length(dSt - vec2(gx, gz)) - 0.22;
      vec2 qStep = abs(dSt - vec2(5.68, 4.2)) - vec2(0.42, 1.12);
      float dStep = length(max(qStep, vec2(0.0)));
      float dStSurf = min(dPiling, dStep);
      if (dStSurf < 1.6) {
        float lap = 0.68 + 0.32 * sin(uTime * 1.9 - dStSurf * 3.6 + dSt.y * 0.7);
        float stMask = exp(-max(dStSurf, 0.0) * 2.2) * lap;
        if (stMask > 0.02) {
          float lace = cellularLace(dSt * 2.3 + vec2(0.0, uTime * 0.28));
          contactFoam = max(contactFoam, smoothstep(0.24, 0.78, lace * 0.75 + stMask * 0.58) * stMask * 0.62);
        }
        slope += vec2(cos(dStSurf * 5.0 - uTime * 2.6), sin(dStSurf * 5.0 - uTime * 2.6)) * exp(-max(dStSurf, 0.0) * 1.6) * 0.04;
      }
    }

    // (c) Submerged utility pole concrete bases (x = +6.6 and x = -5.4, repeating every 64m)
    float nearRightPole = abs(vWorldPos.x - 6.6);
    float nearLeftPole = abs(vWorldPos.x + 5.4);
    if (min(nearRightPole, nearLeftPole) < 1.9 && abs(vWorldPos.z) < 95.0) {
      float poleX = nearRightPole < nearLeftPole ? 6.6 : -5.4;
      float dzPole = mod(vWorldPos.z - uPoleOffsetZ + 32.0, 64.0) - 32.0;
      vec2 dPoleVec = vec2(vWorldPos.x - poleX, dzPole);
      float dPole = length(dPoleVec) - 0.28;
      if (dPole < 1.45) {
        float lap = 0.65 + 0.35 * sin(uTime * 2.1 - dPole * 4.2);
        float pMask = exp(-max(dPole, 0.0) * 2.4) * lap;
        if (pMask > 0.02) {
          float lace = cellularLace(dPoleVec * 2.8 + vec2(uTime * 0.2, -uTime * 0.25));
          contactFoam = max(contactFoam, smoothstep(0.28, 0.80, lace * 0.72 + pMask * 0.55) * pMask * 0.58);
        }
        vec2 pDir = dPoleVec / max(length(dPoleVec), 0.05);
        slope += pDir * cos(dPole * 5.2 - uTime * 2.8) * exp(-max(dPole, 0.0) * 1.5) * 0.045;
      }
    }

    // Calm mirror-like water when train stops (uSpeedNorm == 0)
    float calmFactor = mix(0.52, 1.0, uSpeedNorm);
    vec3 N = normalize(vec3(
      vNormal.x - slope.x * 1.32 * calmFactor,
      1.0,
      vNormal.z - slope.y * 1.32 * calmFactor
    ));

    // Screen-space seabed refraction & Beer-Lambert absorption
    vec2 screenUV = (vClipPos.xy / max(vClipPos.w, 1e-4)) * 0.5 + 0.5;
    float rawBedDepth = texture2D(uSceneDepthMap, clamp(screenUV, 0.002, 0.998)).r;
    float bedLinear = linearizeDepth(rawBedDepth);
    float surfLinear = linearizeDepth(gl_FragCoord.z);
    float opticalDepth = clamp(bedLinear - surfLinear, 0.08, 28.0);

    vec2 refractOffset = N.xz * clamp(opticalDepth * 0.028, 0.002, 0.024);
    vec2 refractUV = clamp(screenUV + refractOffset, 0.002, 0.998);
    vec3 underwaterColor = clamp(texture2D(uRefractionMap, refractUV).rgb, vec3(0.0), vec3(24.0));

    vec3 extinction = vec3(0.46, 0.14, 0.062);
    vec3 transmittance = exp(-extinction * opticalDepth * 1.38);
    vec3 deepScatterColor = mix(uSkyZenithColor * 0.22, vec3(0.012, 0.062, 0.095), 0.70);
    vec3 refracted = mix(deepScatterColor, underwaterColor, transmittance);

    // Schlick Fresnel
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float F0 = 0.024;
    float fresnel = F0 + (1.0 - F0) * safePow(1.0 - NdotV, 5.0);
    fresnel = clamp(fresnel * 1.06, 0.024, 0.985);

    // Real-Time Planar Mirror Reflection (objects-only alpha-cleared RT composited over cubemap sky)
    vec2 refBase = vRefUv.xy / max(vRefUv.w, 1e-4);
    float distortScale = mix(0.048, 0.018, smoothstep(8.0, 120.0, dist));
    vec2 refSampleUV = refBase + N.xz * distortScale;
    float inBounds = smoothstep(0.0, 0.05, refSampleUV.x) * smoothstep(1.0, 0.95, refSampleUV.x)
                   * smoothstep(0.0, 0.05, refSampleUV.y) * smoothstep(1.0, 0.95, refSampleUV.y);
    vec4 planarSample = texture2D(uPlanarRefMap, clamp(refSampleUV, 0.002, 0.998));
    vec3 planarRgb = clamp(planarSample.rgb, vec3(0.0), vec3(24.0));
    float planarAlpha = clamp(planarSample.a, 0.0, 1.0);

    vec3 R = reflect(-V, N);
    R.y = max(R.y, 0.004);
    vec3 cubeReflect = clamp(textureCube(uEnvMap, R).rgb, vec3(0.0), vec3(24.0));
    // Premultiplied Over preserves opaque edges without dark fringing AND keeps additive beams glowing over sky
    vec3 planarComp = planarRgb + cubeReflect * (1.0 - planarAlpha);
    vec3 reflectionCol = mix(cubeReflect, planarComp, inBounds * step(0.01, vRefUv.w));

    // Dual-lobe GGX specular glitter (crisp solar/lunar sparkle + broad twilight sheen)
    vec3 L = normalize(uWaterLightDir);
    vec3 H = normalize(L + V);
    float NdotH = clamp(dot(N, H), 0.0, 1.0);
    float NdotL = clamp(dot(N, L), 0.0, 1.0);
    float lightVis = smoothstep(-0.02, 0.08, L.y);

    float r1 = mix(0.028, 0.095, smoothstep(10.0, 130.0, dist));
    float a1 = r1 * r1 * r1 * r1;
    float d1 = (NdotH * NdotH * (a1 - 1.0) + 1.0);
    float D1 = a1 / (3.14159265 * d1 * d1 + 1e-4);

    float r2 = 0.20;
    float a2 = r2 * r2 * r2 * r2;
    float d2 = (NdotH * NdotH * (a2 - 1.0) + 1.0);
    float D2 = a2 / (3.14159265 * d2 * d2 + 1e-4);

    vec3 sunGlint = uSunColor * (min(D1, 32.0) * 0.26 + min(D2, 8.0) * 0.16) * NdotL * lightVis;

    vec3 color = mix(refracted, reflectionCol, fresnel) + sunGlint;

    // Ambient sky/sunset-tinted cellular foam lace (never chalky white, preserves reflections)
    vec3 foamCol = mix(uSkyHorizonColor * 0.88 + uSunColor * 0.18, vec3(0.86, 0.88, 0.92), 0.32);
    float totalFoam = max(wakeFoam, contactFoam);
    color = mix(color, foamCol, clamp(totalFoam, 0.0, 0.72));
    if (bioGlow > 0.001) {
      vec3 bioCol = mix(vec3(0.04, 0.42, 0.96), vec3(0.22, 0.86, 1.35), clamp(bioGlow * 0.85, 0.0, 1.0));
      color += bioCol * bioGlow;
    }

    float horizonFog = 1.0 - exp(-safePow(dist * 0.0020, 1.55));
    color = mix(color, uSkyHorizonColor, clamp(horizonFog, 0.0, 1.0));

    gl_FragColor = vec4(clamp(color, vec3(0.0), vec3(24.0)), 1.0);
  }
`;

// --- 1.3 Seabed & Submerged Dual-Track Shader (Organic Wave-Interference Caustics + Bathymetry) ---
export const TRACK_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uDistance;
  uniform float uTimeOfDay;
  uniform vec3 uWaterLightDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientColor;

  varying vec3 vWorldPos;
  varying vec3 vNormal;

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  float gravelNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
    float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // Organic domain-warped wave interference caustic (zero hard polygon Voronoi edges)
  float organicCausticLayer(vec2 uv, float t) {
    vec2 p = uv;
    float w1 = sin(p.x * 2.1 + t * 1.15 + sin(p.y * 1.8 - t * 0.85));
    float w2 = sin(p.y * 2.4 - t * 1.05 + cos(p.x * 1.9 + t * 0.72));
    float w3 = sin((p.x + p.y) * 1.7 + t * 0.92 + sin((p.x - p.y) * 1.5 - t * 0.65));
    float ridge = 1.0 - abs(w1 + w2 * 0.85 + w3 * 0.65) * 0.42;
    return safePow(clamp(ridge, 0.0, 1.0), 4.2);
  }

  void main() {
    vec2 p = vec2(vWorldPos.x, vWorldPos.z - uDistance);
    float absX = abs(p.x);

    float g1 = gravelNoise(p * 16.0);
    float g2 = gravelNoise(p * 38.0);
    float pebbles = g1 * 0.6 + g2 * 0.4;

    vec3 seaSand = mix(vec3(0.42, 0.41, 0.36), vec3(0.24, 0.28, 0.29), pebbles);
    vec3 ballast = mix(vec3(0.17, 0.18, 0.20), vec3(0.32, 0.31, 0.29), pebbles);
    float ballastMask = 1.0 - smoothstep(1.35, 2.55, absX);
    vec3 albedo = mix(seaSand, ballast, ballastMask);

    // Main Track Sleepers & Rails (x = 0)
    float sleeperCycle = fract(p.y / 0.65);
    float sleeperMask = step(0.18, sleeperCycle) * step(sleeperCycle, 0.44) * step(absX, 1.2);
    float woodGrain = gravelNoise(vec2(p.x * 24.0, p.y * 5.0));
    vec3 sleeperColor = mix(vec3(0.12, 0.085, 0.065), vec3(0.21, 0.14, 0.10), woodGrain);
    albedo = mix(albedo, sleeperColor, sleeperMask);

    float railDist = abs(absX - 0.7175);
    float railMask = 1.0 - smoothstep(0.032, 0.050, railDist);
    vec3 railColor = mix(vec3(0.26, 0.20, 0.16), vec3(0.56, 0.58, 0.61), smoothstep(0.025, 0.0, railDist));
    albedo = mix(albedo, railColor, railMask);

    // Parallel Passing Track at x = +3.6m
    float sideX = abs(p.x - 3.6);
    float sideBallast = 1.0 - smoothstep(1.25, 2.25, sideX);
    albedo = mix(albedo, ballast, sideBallast * 0.85);
    float sideSleeper = step(0.18, sleeperCycle) * step(sleeperCycle, 0.44) * step(sideX, 1.1);
    albedo = mix(albedo, sleeperColor, sideSleeper * 0.9);
    float sideRailDist = abs(sideX - 0.7175);
    float sideRailMask = 1.0 - smoothstep(0.032, 0.048, sideRailDist);
    albedo = mix(albedo, railColor, sideRailMask);

    // Left-side weathered submerged wooden pilings & stone bases at x = -3.4m
    float postCycle = fract(p.y / 7.5) * 7.5 - 3.75;
    vec2 postVec = vec2(p.x + 3.4, postCycle);
    float postDist = length(postVec);
    float stoneRing = 1.0 - smoothstep(0.32, 0.62, postDist);
    float woodPost = 1.0 - smoothstep(0.14, 0.21, postDist);
    albedo = mix(albedo, vec3(0.20, 0.21, 0.22), stoneRing * 0.75);
    albedo = mix(albedo, vec3(0.13, 0.09, 0.07), woodPost);

    // Soft organic caustics scaled smoothly by water depth & time of day
    float waterDepth = max(-vWorldPos.y, 0.08);
    vec3 L = normalize(uWaterLightDir);
    vec2 sunProj = p + (L.xz / max(L.y, 0.28)) * waterDepth;

    float cA = organicCausticLayer(sunProj * 1.15, uTime * 0.95);
    float cB = organicCausticLayer(sunProj * 1.72 + vec2(3.1, -2.4), uTime * 1.25);
    float causticPattern = cA * 0.62 + cB * 0.38;

    float todCaustic = mix(0.85, 0.16, smoothstep(0.28, 0.88, uTimeOfDay));
    float depthFade = exp(-waterDepth * 0.78) * smoothstep(-0.02, 0.14, L.y);
    vec3 caustics = uSunColor * causticPattern * todCaustic * depthFade;

    float NdotL = clamp(dot(normalize(vNormal), L), 0.18, 1.0);
    vec3 finalColor = albedo * (uAmbientColor + uSunColor * NdotL * 0.78) + caustics * (0.40 + 0.60 * albedo);

    gl_FragColor = vec4(clamp(finalColor, vec3(0.0), vec3(24.0)), 1.0);
  }
`;
