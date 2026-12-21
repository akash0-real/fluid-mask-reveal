export const VERTEX_SHADER = /* glsl */ `
attribute vec2 aPosition;
varying vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const MASK_UPDATE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uPrevMask;
uniform vec2 uPointer;
uniform vec2 uPrevPointer;
uniform float uAspect;
uniform float uRadius;
uniform float uDecay;
uniform float uTime;
uniform float uActive;
uniform float uNoiseStrength;
uniform float uNoiseScale;
uniform float uVelocity;
uniform float uVelocityScale;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    amplitude *= 0.5;
  }
  return value;
}

float segmentDistance(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float denom = max(dot(ba, ba), 1e-6);
  float h = clamp(dot(pa, ba) / denom, 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  // Subtle organic drift so fading edges breathe like liquid ink.
  vec2 driftCoord = vec2(vUv.x * uAspect, vUv.y) * max(uNoiseScale, 0.1) * 0.85;
  float driftX = fbm(driftCoord + vec2(uTime * 0.14, -uTime * 0.1)) - 0.5;
  float driftY = fbm(driftCoord + vec2(-uTime * 0.11, uTime * 0.16) + 3.1) - 0.5;
  vec2 driftOffset = vec2(driftX, driftY) * 0.0028 * (0.35 + uNoiseStrength);

  vec2 sampleUv = clamp(vUv - driftOffset, 0.0, 1.0);
  float prev = texture2D(uPrevMask, sampleUv).r;

  // Exponential decay plus a tiny linear erosion so 8-bit buffers cleanly hit 0.
  float decayed = max(0.0, prev * uDecay - 0.0022);

  float brush = 0.0;
  if (uActive > 0.5) {
    vec2 aspectScale = vec2(uAspect, 1.0);
    vec2 p = vUv * aspectScale;
    vec2 a = uPrevPointer * aspectScale;
    vec2 b = uPointer * aspectScale;

    float d = segmentDistance(p, a, b);

    // Perturb brush radius with FBM noise for an organic, brush-like silhouette.
    vec2 nCoord = p * max(uNoiseScale, 0.1) + vec2(uTime * 0.28, -uTime * 0.22);
    float n1 = fbm(nCoord);
    float n2 = fbm(nCoord * 1.9 - vec2(uTime * 0.35, uTime * 0.27) + 5.7);
    float organic = (n1 * 0.65 + n2 * 0.35) - 0.5;

    float velocityBoost = 1.0 + clamp(uVelocity * uVelocityScale, 0.0, 0.85);
    float localRadius = uRadius * velocityBoost * (1.0 + organic * uNoiseStrength * 1.15);

    brush = smoothstep(localRadius, localRadius * 0.18, d);
  }

  float nextMask = max(decayed, brush);
  gl_FragColor = vec4(nextMask, nextMask, nextMask, 1.0);
}
`;

export const COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uTopTexture;
uniform sampler2D uBottomTexture;
uniform sampler2D uMaskTexture;

uniform vec2 uResolution;
uniform vec2 uMaskTexel;
uniform vec2 uTopSize;
uniform vec2 uBottomSize;
uniform int uFit; // 0 = cover, 1 = contain

uniform float uTime;
uniform float uThreshold;
uniform float uEdgeSoftness;
uniform float uNoiseStrength;
uniform float uNoiseScale;
uniform float uDistortion;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise(p);
    p = rot * p * 2.02 + vec2(2.3, 6.1);
    amplitude *= 0.5;
  }
  return value;
}

vec2 computeFitUv(vec2 uv, vec2 containerRes, vec2 mediaRes, int fitMode) {
  float containerAspect = containerRes.x / max(containerRes.y, 1.0);
  float mediaAspect = mediaRes.x / max(mediaRes.y, 1.0);
  vec2 scale = vec2(1.0);

  if (fitMode == 0) {
    // cover
    if (containerAspect > mediaAspect) {
      scale.y = mediaAspect / containerAspect;
    } else {
      scale.x = containerAspect / mediaAspect;
    }
  } else {
    // contain
    if (containerAspect > mediaAspect) {
      scale.x = containerAspect / mediaAspect;
    } else {
      scale.y = mediaAspect / containerAspect;
    }
  }

  return (uv - 0.5) * scale + 0.5;
}

vec4 sampleMedia(sampler2D tex, vec2 uv, vec4 fallbackColor) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return fallbackColor;
  }
  return texture2D(tex, uv);
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 p = vec2(vUv.x * aspect, vUv.y);

  // Sample mask and local gradient for organic edge refraction.
  float maskCenter = texture2D(uMaskTexture, vUv).r;
  float maskL = texture2D(uMaskTexture, vUv - vec2(uMaskTexel.x * 2.0, 0.0)).r;
  float maskR = texture2D(uMaskTexture, vUv + vec2(uMaskTexel.x * 2.0, 0.0)).r;
  float maskD = texture2D(uMaskTexture, vUv - vec2(0.0, uMaskTexel.y * 2.0)).r;
  float maskU = texture2D(uMaskTexture, vUv + vec2(0.0, uMaskTexel.y * 2.0)).r;
  vec2 maskGrad = vec2(maskR - maskL, maskU - maskD);

  // Perturb mask threshold with animated FBM noise for a torn/liquid cutout edge.
  vec2 nUv = p * max(uNoiseScale, 0.1);
  float n1 = fbm(nUv + vec2(uTime * 0.22, -uTime * 0.17));
  float n2 = fbm(nUv * 2.2 - vec2(uTime * 0.31, uTime * 0.19) + 4.3);
  float edgeNoise = ((n1 * 0.65 + n2 * 0.35) - 0.5) * uNoiseStrength * 0.48;

  // Weight noise so zero-mask areas remain completely clean.
  float weightedMask = maskCenter + edgeNoise * smoothstep(0.02, 0.24, maskCenter);

  float softness = max(uEdgeSoftness, 0.002);
  float reveal = smoothstep(uThreshold - softness, uThreshold + softness, weightedMask);

  // Subtle refractive displacement localized along the fluid boundary.
  float edgeBand = smoothstep(0.0, 0.45, reveal) * (1.0 - smoothstep(0.55, 1.0, reveal));
  vec2 refractOffset = -maskGrad * uDistortion * (0.35 + edgeBand * 2.8);

  vec2 topUv = computeFitUv(vUv, uResolution, uTopSize, uFit);
  vec2 bottomUv = computeFitUv(clamp(vUv + refractOffset, 0.0, 1.0), uResolution, uBottomSize, uFit);

  vec4 topCorner = texture2D(uTopTexture, vec2(0.002, 0.998));
  vec4 bottomCorner = texture2D(uBottomTexture, vec2(0.002, 0.998));

  vec4 topColor = sampleMedia(uTopTexture, topUv, topCorner);
  vec4 bottomColor = sampleMedia(uBottomTexture, bottomUv, bottomCorner);

  vec3 color = mix(topColor.rgb, bottomColor.rgb, reveal);
  gl_FragColor = vec4(color, 1.0);
}
`;
