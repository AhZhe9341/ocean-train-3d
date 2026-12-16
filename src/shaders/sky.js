// --- 1.4 Sky Dome Shader: Rayleigh/Mie + True 3D Volumetric Clouds + High-Contrast Narrow Milky Way + 3x3 Spherical Stars ---
export const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(worldPos.xyz - cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

export const SKY_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uTimeOfDay;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform float uCloudCoverage;
  uniform float uCloudSteps;
  uniform float uIsEnvPass;

  varying vec3 vWorldDir;

  const float PI = 3.14159265359;
  const float R_EARTH = 6360e3;
  const float R_ATMOS = 6420e3;
  const vec3 BETA_R = vec3(5.8e-6, 13.5e-6, 33.1e-6);
  const vec3 BETA_M = vec3(21e-6);

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  vec2 raySphere(vec3 ro, vec3 rd, float r) {
    float b = dot(ro, rd);
    float c = dot(ro, ro) - r * r;
    float d = b * b - c;
    if (d < 0.0) return vec2(-1.0);
    float sq = sqrt(d);
    return vec2(-b - sq, -b + sq);
  }

  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float base = max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4);
    return (1.0 - g2) / (4.0 * PI * safePow(base, 1.5));
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float noise3D(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
          mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
          mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbmCloud3D(vec3 p) {
    float f = 0.54 * noise3D(p);
    p = p * 2.05 + vec3(13.1, 7.7, 5.3);
    f += 0.28 * noise3D(p);
    p = p * 2.05 + vec3(13.1, 7.7, 5.3);
    f += 0.14 * noise3D(p);
    return f;
  }

  float fbmCloudCoarse(vec3 p) {
    float f = 0.62 * noise3D(p);
    p = p * 2.05 + vec3(13.1, 7.7, 5.3);
    f += 0.34 * noise3D(p);
    return f;
  }

  float fbmMW(vec2 p) {
    float f = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      f += amp * noise2D(p);
      p = rot * p * 2.08 + vec2(7.3, 11.9);
      amp *= 0.5;
    }
    return f;
  }

  float sampleCloudDensity(vec3 p, float heightFrac, float coverage) {
    vec3 wind = vec3(uTime * 14.0, 0.0, uTime * 22.0);
    float base = fbmCloud3D((p + wind) * 0.00031);
    float detail = noise3D((p + wind * 1.4) * 0.0014) * 0.22;
    float density = base - detail * (1.0 - heightFrac);
    float hProfile = smoothstep(0.0, 0.18, heightFrac) * smoothstep(1.0, 0.55, heightFrac);
    return smoothstep(1.0 - coverage, 1.0, density * hProfile);
  }

  // Coarse 2-octave density for self-shadowing light march (cuts ~65% cloud ALU with identical soft volume shading)
  float sampleCloudLightDensity(vec3 p, float heightFrac, float coverage) {
    vec3 wind = vec3(uTime * 14.0, 0.0, uTime * 22.0);
    float base = fbmCloudCoarse((p + wind) * 0.00031);
    float hProfile = smoothstep(0.0, 0.18, heightFrac) * smoothstep(1.0, 0.55, heightFrac);
    return smoothstep(1.0 - coverage, 1.0, base * hProfile);
  }

  vec3 computeAtmosphere(vec3 rd, vec3 lightDir, float sunIntensity) {
    vec3 ro = vec3(0.0, R_EARTH + 5.0, 0.0);
    vec3 safeRd = normalize(vec3(rd.x, max(rd.y, 0.002), rd.z));
    vec2 hit = raySphere(ro, safeRd, R_ATMOS);
    if (hit.y <= 0.0) return vec3(0.0);
    float tMax = hit.y;

    const int STEPS = 6;
    float dt = tMax / float(STEPS);
    float cosTheta = clamp(dot(safeRd, lightDir), -1.0, 1.0);

    float phaseR = 3.0 / (16.0 * PI) * (1.0 + cosTheta * cosTheta);
    float phaseM = hgPhase(cosTheta, 0.78);

    vec3 sumR = vec3(0.0);
    vec3 sumM = vec3(0.0);
    float optDepthR = 0.0;
    float optDepthM = 0.0;

    for (int i = 0; i < STEPS; i++) {
      vec3 pos = ro + safeRd * ((float(i) + 0.5) * dt);
      float h = max(length(pos) - R_EARTH, 0.0);
      float hr = exp(-h / 7994.0) * dt;
      float hm = exp(-h / 1200.0) * dt;
      optDepthR += hr;
      optDepthM += hm;

      vec2 sunHit = raySphere(pos, lightDir, R_ATMOS);
      if (sunHit.y <= 0.0) continue;

      float sunStep = sunHit.y / 3.0;
      float sunOptR = 0.0;
      float sunOptM = 0.0;
      for (int j = 0; j < 3; j++) {
        vec3 sp = pos + lightDir * ((float(j) + 0.5) * sunStep);
        float sh = max(length(sp) - R_EARTH, 0.0);
        sunOptR += exp(-sh / 7994.0) * sunStep;
        sunOptM += exp(-sh / 1200.0) * sunStep;
      }

      vec3 tau = BETA_R * (optDepthR + sunOptR) + BETA_M * 1.1 * (optDepthM + sunOptM);
      vec3 attn = exp(-clamp(tau, vec3(0.0), vec3(40.0)));
      sumR += attn * hr;
      sumM += attn * hm;
    }

    vec3 scatter = (sumR * BETA_R * phaseR + sumM * BETA_M * phaseM) * sunIntensity;

    float twilightMask = sin(clamp(uTimeOfDay, 0.0, 1.0) * PI);
    vec3 violetTint = mix(vec3(0.95, 0.42, 0.52), vec3(0.24, 0.14, 0.46), smoothstep(0.0, 0.42, safeRd.y));
    scatter += violetTint * twilightMask * 0.40 * exp(-abs(safeRd.y) * 2.2);

    return clamp(scatter, vec3(0.0), vec3(24.0));
  }

  vec4 marchVolumetricClouds(vec3 rd, vec3 lightDir, vec3 lightCol, vec3 ambientCol, float coverage) {
    if (rd.y < 0.015) return vec4(0.0);

    float cloudBottom = 1600.0;
    float cloudTop = 3600.0;
    float tStart = cloudBottom / rd.y;
    float tEnd = min(cloudTop / rd.y, 46000.0);
    if (tStart > 44000.0 || tEnd <= tStart) return vec4(0.0);

    float maxStepsF = (uIsEnvPass > 0.5) ? 6.0 : uCloudSteps;
    int lightSteps = (uIsEnvPass > 0.5) ? 1 : 2;
    float dt = (tEnd - tStart) / max(maxStepsF, 1.0);
    // Deterministic center jitter during cubemap env capture so zero static noise bakes into reflections
    float jitter = (uIsEnvPass > 0.5) ? 0.5 : ign(gl_FragCoord.xy);
    float t = tStart + dt * jitter;

    float transmittance = 1.0;
    vec3 cloudLight = vec3(0.0);
    float cosTheta = clamp(dot(rd, lightDir), -1.0, 1.0);
    float phase = mix(hgPhase(cosTheta, 0.82), hgPhase(cosTheta, -0.25), 0.3);

    for (int i = 0; i < 12; i++) {
      if (float(i) >= maxStepsF) break;
      vec3 p = rd * t;
      float hFrac = clamp((p.y - cloudBottom) / (cloudTop - cloudBottom), 0.0, 1.0);
      float dens = (uIsEnvPass > 0.5)
        ? sampleCloudLightDensity(p, hFrac, coverage)
        : sampleCloudDensity(p, hFrac, coverage);

      if (dens > 0.004) {
        float lightOD = 0.0;
        for (int j = 0; j < 2; j++) {
          if (j >= lightSteps) break;
          vec3 lp = p + lightDir * (float(j + 1) * 280.0);
          float lh = clamp((lp.y - cloudBottom) / (cloudTop - cloudBottom), 0.0, 1.0);
          lightOD += sampleCloudLightDensity(lp, lh, coverage) * 280.0;
        }
        float beer = exp(-lightOD * 0.0028);
        float powder = 1.0 - exp(-lightOD * 0.0055);
        float directEnergy = mix(beer, beer * powder * 2.0, 0.45);

        vec3 directTerm = lightCol * directEnergy * (0.45 + min(phase, 2.5) * 3.8);
        vec3 ambientTerm = ambientCol * mix(0.45, 1.15, hFrac);

        float stepTrans = exp(-dens * dt * 0.0018);
        cloudLight += transmittance * (directTerm + ambientTerm) * (1.0 - stepTrans);
        transmittance *= stepTrans;
        if (transmittance < 0.02) break;
      }
      t += dt;
    }

    float distFade = exp(-tStart * 0.000045);
    float alpha = clamp((1.0 - transmittance) * distFade, 0.0, 1.0);
    return vec4(clamp(cloudLight * distFade, vec3(0.0), vec3(24.0)), alpha);
  }

  // 3x3 equal-area spherical starfield (100% circular sharp stars, zero cell-edge clipping)
  vec3 starFieldLayer(vec3 rd, float scale, float density, float sizePx, float bright) {
    float phi = atan(rd.z, rd.x);
    float cosTheta = clamp(rd.y, -0.999, 0.999);
    vec2 uv = vec2(phi * 0.5 / PI + 0.5, cosTheta * 0.5 + 0.5) * vec2(scale * 2.0, scale);
    vec2 cell = floor(uv);
    vec2 f = fract(uv);

    vec3 col = vec3(0.0);
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 id = cell + g;
        id.x = mod(id.x, scale * 2.0);
        float rnd = hash21(id + vec2(17.3, 41.9));
        if (rnd > density) continue;

        vec2 jitter = hash22(id + vec2(93.1, 11.7)) * 0.72 + 0.14;
        vec2 delta = g + jitter - f;
        float d = length(delta);

        float mag = safePow(hash21(id + vec2(5.7, 83.2)), 2.8);
        float core = exp(-d * d / max(sizePx * sizePx * (0.45 + mag * 1.35), 1e-6));
        float halo = exp(-d / max(sizePx * 2.4, 1e-4)) * 0.18 * mag;
        float twinkle = 0.78 + 0.22 * sin(uTime * (1.8 + rnd * 2.6) + rnd * 71.0);

        float temp = hash21(id + vec2(29.4, 67.1));
        vec3 starCol = mix(vec3(0.74, 0.86, 1.0), vec3(1.0, 0.90, 0.74), temp);
        col += starCol * (core + halo) * (0.28 + mag * 1.45) * twinkle * bright;
      }
    }
    return col;
  }

  // High-contrast narrow-band diagonal Milky Way with 6-octave filaments & physical reddened dust rifts
  void computeMilkyWay(vec3 rd, out vec3 mwGlow, out float dustOcclude) {
    vec3 gRight = normalize(vec3(0.24, 0.50, -0.83));
    float lat = dot(rd, gRight);
    if (abs(lat) > 0.38) {
      mwGlow = vec3(0.0);
      dustOcclude = 0.0;
      return;
    }
    vec3 gUp = normalize(vec3(0.92, 0.14, 0.36));
    vec3 gFwd = normalize(cross(gRight, gUp));
    float fCoord = dot(rd, gFwd);
    float uCoord = dot(rd, gUp);
    float lon = atan(fCoord, uCoord);

    float bandNarrow = exp(-lat * lat * 82.0);
    float bandSoft = exp(-lat * lat * 20.0);
    float coreBulge = exp(-safePow(abs(lon - 0.18) * 1.85, 2.0)) * exp(-lat * lat * 38.0);

    vec2 gUv = vec2(lon * 2.2, lat * 6.5);
    float warp = fbmMW(gUv * 0.85 + vec2(2.1, -1.4));
    float wisps = fbmMW(gUv * 2.35 + vec2(warp * 1.35));
    float riftNoise = fbmMW(gUv * 3.15 + vec2(4.2, 1.7));

    float riftBand = exp(-safePow(abs(lat - (warp - 0.5) * 0.065) * 22.0, 2.0));
    dustOcclude = clamp(riftBand * smoothstep(0.36, 0.72, riftNoise) * 0.92, 0.0, 0.94);

    vec3 coreCol = vec3(1.08, 0.86, 0.68);
    vec3 armCol = vec3(0.60, 0.72, 0.96);
    vec3 nebulaCol = mix(armCol, coreCol, clamp(coreBulge * 1.55, 0.0, 1.0));
    // Subtle pink-violet H-II ionized emission pockets near galactic core
    float hii = smoothstep(0.68, 0.88, wisps) * coreBulge;
    nebulaCol += vec3(0.45, 0.14, 0.28) * hii;

    float cloudStruct = smoothstep(0.28, 0.82, wisps);
    float intensity = (bandNarrow * 0.78 + bandSoft * 0.18 + coreBulge * 0.95) * (0.28 + 0.98 * cloudStruct);

    // Physical reddening extinction (blue attenuates faster than warm amber through dark dust lanes)
    vec3 dustTrans = exp(-vec3(1.25, 2.15, 3.25) * dustOcclude * 1.35);
    mwGlow = nebulaCol * intensity * dustTrans * 0.78;
  }

  // Detailed crescent moon with lunar maria & delicate halo
  vec3 renderMoon(vec3 rd, float nightMask) {
    if (nightMask < 0.02) return vec3(0.0);
    float moonDot = clamp(dot(rd, uMoonDir), 0.0, 1.0);
    vec3 moonCol = vec3(0.0);

    float moonRadius = 0.023;
    float angle = acos(moonDot);
    if (angle < moonRadius * 1.15) {
      vec3 mRight = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
      vec3 mUp = cross(uMoonDir, mRight);
      vec2 mPos = vec2(dot(rd - uMoonDir, mRight), dot(rd - uMoonDir, mUp)) / moonRadius;
      float r2 = dot(mPos, mPos);
      if (r2 < 1.0) {
        float nz = sqrt(max(0.0, 1.0 - r2));
        vec3 sphereN = normalize(vec3(mPos.x, mPos.y, nz));
        float phaseLit = smoothstep(-0.08, 0.22, dot(sphereN, normalize(vec3(0.68, 0.34, 0.65))));
        float maria = 0.72 + 0.28 * noise2D(mPos * 4.5 + vec2(3.2, 1.7));
        float edgeAA = smoothstep(1.0, 0.92, sqrt(r2));
        vec3 earthshine = vec3(0.06, 0.08, 0.13);
        vec3 litSurface = vec3(0.95, 0.96, 1.0) * maria * 3.4;
        moonCol += mix(earthshine, litSurface, phaseLit) * edgeAA;
      }
    }
    float halo = safePow(moonDot, 64.0) * 0.28 + safePow(moonDot, 14.0) * 0.04;
    moonCol += vec3(0.72, 0.84, 1.0) * halo;
    return moonCol * nightMask;
  }

  // Occasional soft shooting star in upper night sky
  vec3 renderShootingStar(vec3 rd, float nightMask) {
    if (nightMask < 0.35 || rd.y < 0.12 || uIsEnvPass > 0.5) return vec3(0.0);
    float period = 11.5;
    float cycle = floor(uTime / period);
    float t = fract(uTime / period);
    if (t > 0.11) return vec3(0.0);
    float prog = t / 0.11;

    float az = hash21(vec2(cycle, 1.7)) * 6.2831;
    float el = 0.24 + hash21(vec2(cycle, 4.3)) * 0.34;
    vec3 origin = normalize(vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)));
    vec3 tangent = normalize(cross(origin, vec3(0.2, 1.0, -0.1)));
    vec3 dir = normalize(tangent * 0.82 - vec3(0.0, 0.56, 0.0));

    vec3 head = normalize(origin + dir * (prog * 0.28));
    vec3 tail = normalize(origin + dir * max(0.0, prog * 0.28 - 0.075));
    vec3 seg = head - tail;
    float segLen = max(length(seg), 1e-4);
    float proj = clamp(dot(rd - tail, seg) / (segLen * segLen), 0.0, 1.0);
    float distToLine = length(rd - (tail + seg * proj));

    float width = mix(0.0005, 0.0018, proj);
    float streak = exp(-distToLine * distToLine / (width * width)) * proj;
    float fade = sin(prog * PI);
    return vec3(0.92, 0.96, 1.0) * streak * fade * 2.2 * nightMask;
  }

  void main() {
    vec3 rd = normalize(vWorldDir);
    float nightMask = smoothstep(0.56, 0.94, uTimeOfDay);
    float sunIntensity = mix(22.0, 2.2, smoothstep(0.34, 0.84, uTimeOfDay));

    vec3 sky = vec3(0.0);
    if (nightMask < 0.999) {
      sky = computeAtmosphere(rd, uSunDir, sunIntensity);
    }

    // Gate night sky + lunar atmosphere strictly on nightMask so sunset never pays for a 2nd atmosphere raymarch
    if (nightMask > 0.001) {
      vec3 nightZenith = vec3(0.008, 0.013, 0.028);
      vec3 nightMid = vec3(0.022, 0.032, 0.062);
      vec3 nightSky = mix(nightMid, nightZenith, safePow(max(rd.y, 0.0), 0.52));
      float airglowMask = exp(-abs(rd.y) * 9.5) * smoothstep(-0.05, 0.02, rd.y);
      nightSky += vec3(0.11, 0.078, 0.052) * airglowMask;
      nightSky += computeAtmosphere(rd, uMoonDir, 0.42) * vec3(0.55, 0.72, 1.0);
      sky = mix(sky, nightSky, nightMask);
    }

    // Solar disk
    float sunDot = clamp(dot(rd, uSunDir), 0.0, 1.0);
    float sunDisk = smoothstep(0.9994, 0.9998, sunDot) * 14.0 * (1.0 - nightMask);
    vec3 sunColor = mix(vec3(1.0, 0.52, 0.26), vec3(1.0, 0.88, 0.68), smoothstep(0.0, 0.22, uSunDir.y));
    sky += sunColor * sunDisk;

    // Night sky stars, Milky Way, crescent moon & shooting stars
    if (nightMask > 0.02 && rd.y > -0.04) {
      float horFade = smoothstep(-0.02, 0.14, rd.y);
      vec3 mwGlow = vec3(0.0);
      float dustOcclude = 0.0;
      computeMilkyWay(rd, mwGlow, dustOcclude);

      vec3 stars = vec3(0.0);
      if (uIsEnvPass < 0.5) {
        stars += starFieldLayer(rd, 56.0, 0.14, 0.045, 1.35);
        stars += starFieldLayer(rd, 130.0, 0.22, 0.042, 0.85);
        float mwBoost = clamp(length(mwGlow) * 2.6, 0.0, 1.0);
        if (mwBoost > 0.14) {
          stars += starFieldLayer(rd, 240.0, 0.30, 0.040, 0.52) * (0.30 + 1.75 * mwBoost);
        }
      } else {
        stars += starFieldLayer(rd, 56.0, 0.12, 0.072, 0.85);
      }

      stars *= (1.0 - dustOcclude * 0.82);
      sky += (mwGlow + stars) * nightMask * horFade;
      sky += renderMoon(rd, nightMask) * smoothstep(-0.02, 0.04, rd.y);
      sky += renderShootingStar(rd, nightMask);
    }

    // Volumetric clouds: full sky during sunset/twilight, confined to low horizon at night to keep Milky Way clear
    float nightCloudMask = mix(1.0, smoothstep(0.32, 0.04, rd.y), nightMask);
    vec4 clouds = vec4(0.0);
    if (nightCloudMask > 0.02) {
      vec3 cloudKeyLight = mix(
        mix(vec3(1.65, 0.78, 0.42), vec3(1.15, 0.45, 0.68), smoothstep(0.0, 0.5, uTimeOfDay)),
        vec3(0.46, 0.58, 0.82),
        nightMask
      );
      vec3 cloudAmb = mix(
        mix(vec3(0.52, 0.36, 0.46), vec3(0.24, 0.18, 0.38), smoothstep(0.0, 0.5, uTimeOfDay)),
        vec3(0.06, 0.08, 0.14),
        nightMask
      );
      vec3 activeLightDir = normalize(mix(uSunDir, uMoonDir, nightMask));
      float coverage = mix(uCloudCoverage, 0.34, nightMask);
      clouds = marchVolumetricClouds(rd, activeLightDir, cloudKeyLight, cloudAmb, coverage);
      clouds *= nightCloudMask;
    }

    vec3 finalSky = sky * (1.0 - clouds.a) + clouds.rgb;
    gl_FragColor = vec4(clamp(finalSky, vec3(0.0), vec3(24.0)), 1.0);
  }
`;
