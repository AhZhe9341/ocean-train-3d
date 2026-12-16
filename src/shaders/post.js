// --- 1.7 Golden-Angle Bokeh DoF & Film Post Shaders ---
export const BOKEH_DOF_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform vec2 uResolution;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uFocus;
  uniform float uAperture;
  uniform float uMaxBlur;

  varying vec2 vUv;

  vec3 sanitizeHDR(vec3 c) {
    if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
    return clamp(c, vec3(0.0), vec3(24.0));
  }

  float linearizeDepth(float z) {
    float zNdc = clamp(z, 0.0, 1.0) * 2.0 - 1.0;
    float denom = max(uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear), 1e-4);
    return (2.0 * uCameraNear * uCameraFar) / denom;
  }

  void main() {
    vec3 centerCol = sanitizeHDR(texture2D(tDiffuse, vUv).rgb);
    if (uAperture < 0.00001) {
      gl_FragColor = vec4(centerCol, 1.0);
      return;
    }

    float centerDepth = linearizeDepth(texture2D(tDepth, vUv).r);
    float coc = abs(centerDepth - uFocus) / max(centerDepth, 0.15) * uAperture * 18.0;
    coc = clamp(coc, 0.0, uMaxBlur);

    if (coc < 0.0005) {
      gl_FragColor = vec4(centerCol, 1.0);
      return;
    }

    vec2 aspectScale = vec2(uResolution.y / max(uResolution.x, 1.0), 1.0);
    vec3 acc = centerCol;
    float totalWeight = 1.0;

    const float GOLDEN_ANGLE = 2.39996323;
    for (int i = 1; i <= 16; i++) {
      float fi = float(i);
      float r = sqrt(fi / 16.0) * coc;
      float theta = fi * GOLDEN_ANGLE;
      vec2 offset = vec2(cos(theta), sin(theta)) * r * aspectScale;
      vec2 sampleUV = clamp(vUv + offset, 0.001, 0.999);

      vec3 tapCol = sanitizeHDR(texture2D(tDiffuse, sampleUV).rgb);
      float tapDepth = linearizeDepth(texture2D(tDepth, sampleUV).r);

      float tapCoc = clamp(abs(tapDepth - uFocus) / max(tapDepth, 0.15) * uAperture * 18.0, 0.0, uMaxBlur);
      float w = (tapDepth >= centerDepth - 0.15) ? 1.0 : smoothstep(0.0, uMaxBlur * 0.5, tapCoc);
      w = max(w, 0.15);

      acc += tapCol * w;
      totalWeight += w;
    }

    gl_FragColor = vec4(sanitizeHDR(acc / totalWeight), 1.0);
  }
`;

// Merged ACESFilmic ToneMapping + LinearToSRGB + Optical CA + Film Grain + Vignette
// Eliminates a full-resolution 64-bit HalfFloat fullscreen OutputPass on every frame
export const TONEMAP_FILM_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform float uExposure;
  uniform float uGrainIntensity;
  uniform float uVignette;

  varying vec2 vUv;

  vec3 sanitizeHDR(vec3 c) {
    if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
    return clamp(c, vec3(0.0), vec3(24.0));
  }

  vec3 filmRRTAndODTFit(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
  }

  // Exact Three.js Stephen Hill ACESFilmic fit (uniquely named to avoid built-in tonemapping_pars_fragment collision)
  vec3 filmACESFilmic(vec3 color) {
    const mat3 ACESInputMat = mat3(
      vec3(0.59719, 0.07600, 0.02840),
      vec3(0.35458, 0.90834, 0.13383),
      vec3(0.04823, 0.01566, 0.83777)
    );
    const mat3 ACESOutputMat = mat3(
      vec3( 1.60475, -0.10208, -0.00327),
      vec3(-0.53108,  1.10813, -0.07276),
      vec3(-0.07367, -0.00605,  1.07602)
    );
    color *= uExposure / 0.6;
    color = ACESInputMat * color;
    color = filmRRTAndODTFit(color);
    color = ACESOutputMat * color;
    return clamp(color, 0.0, 1.0);
  }

  vec3 filmLinearToSRGB(vec3 c) {
    return mix(
      c * 12.92,
      pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) * 1.055 - 0.055,
      step(vec3(0.0031308), c)
    );
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float distSq = dot(centered, centered);
    vec2 caOffset = centered * distSq * 0.0032;

    float r = texture2D(tDiffuse, clamp(vUv + caOffset, 0.001, 0.999)).r;
    float g = texture2D(tDiffuse, vUv).g;
    float b = texture2D(tDiffuse, clamp(vUv - caOffset, 0.001, 0.999)).b;
    vec3 col = filmLinearToSRGB(filmACESFilmic(sanitizeHDR(vec3(r, g, b))));

    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) * 2.0;
    float grainWeight = (1.0 - smoothstep(0.65, 1.0, luma)) * uGrainIntensity;
    col += grain * grainWeight;

    float vig = smoothstep(0.92, 0.24, distSq * 1.40);
    col *= mix(1.0 - uVignette, 1.0, vig);

    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(1.0)), 1.0);
  }
`;
