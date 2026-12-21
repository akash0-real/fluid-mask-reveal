export const VERTEX_SHADER = /* glsl */ `
attribute vec2 aPosition;
varying vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const SPLAT_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uTarget;
uniform float uAspectRatio;
uniform vec2 uPoint;
uniform vec3 uColor;
uniform float uRadius;
uniform float uClampMax;

varying vec2 vUv;

void main() {
  vec2 p = vUv - uPoint;
  p.x *= uAspectRatio;
  vec3 splat = exp(-dot(p, p) / max(uRadius, 1e-6)) * uColor;
  vec3 base = texture2D(uTarget, vUv).xyz;
  vec3 result = base + splat;
  if (uClampMax > 0.0) {
    result = clamp(result, 0.0, uClampMax);
  }
  gl_FragColor = vec4(result, 1.0);
}
`;

export const CLEAR_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uTexture;
uniform float uValue;

varying vec2 vUv;

void main() {
  gl_FragColor = uValue * texture2D(uTexture, vUv);
}
`;

export const CURL_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

varying vec2 vUv;

void main() {
  float L = texture2D(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).y;
  float R = texture2D(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).y;
  float T = texture2D(uVelocity, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture2D(uVelocity, vUv - vec2(0.0, uTexelSize.y)).x;
  float vorticity = R - L - T + B;
  gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
}
`;

export const VORTICITY_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform vec2 uTexelSize;
uniform float uCurlStrength;
uniform float uDt;

varying vec2 vUv;

void main() {
  float L = texture2D(uCurl, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture2D(uCurl, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture2D(uCurl, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture2D(uCurl, vUv - vec2(0.0, uTexelSize.y)).x;
  float C = texture2D(uCurl, vUv).x;

  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  float len = length(force) + 0.0001;
  force = (force / len) * uCurlStrength * C;

  vec2 velocity = texture2D(uVelocity, vUv).xy;
  velocity += force * uDt;

  gl_FragColor = vec4(velocity, 0.0, 1.0);
}
`;

export const DIVERGENCE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

varying vec2 vUv;

void main() {
  float L = texture2D(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture2D(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture2D(uVelocity, vUv + vec2(0.0, uTexelSize.y)).y;
  float B = texture2D(uVelocity, vUv - vec2(0.0, uTexelSize.y)).y;

  float div = 0.5 * (R - L + T - B);
  gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
}
`;

export const PRESSURE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform vec2 uTexelSize;

varying vec2 vUv;

void main() {
  float L = texture2D(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture2D(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture2D(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture2D(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  float C = texture2D(uDivergence, vUv).x;

  float pressure = (L + R + B + T - C) * 0.25;
  gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
}
`;

export const GRADIENT_SUBTRACT_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uPressure;
uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

varying vec2 vUv;

void main() {
  float L = texture2D(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture2D(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture2D(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture2D(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;

  vec2 velocity = texture2D(uVelocity, vUv).xy;
  velocity -= vec2(R - L, T - B) * 0.5;
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}
`;

export const ADVECTION_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uVelTexelSize;
uniform vec2 uSourceTexelSize;
uniform float uDt;
uniform float uDissipation;

varying vec2 vUv;

vec4 bilerp(sampler2D sam, vec2 uv, vec2 tsize) {
  vec2 st = uv / tsize - 0.5;
  vec2 iuv = floor(st);
  vec2 fuv = fract(st);

  vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize);
  vec4 b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);
  vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize);
  vec4 d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);

  return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
}

void main() {
  vec2 coord = vUv - uDt * texture2D(uVelocity, vUv).xy * uVelTexelSize;
  coord = clamp(coord, uSourceTexelSize * 0.5, 1.0 - uSourceTexelSize * 0.5);
  vec4 result = uDissipation * bilerp(uSource, coord, uSourceTexelSize);
  gl_FragColor = result;
}
`;

export const COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uTopTexture;
uniform sampler2D uBottomTexture;
uniform sampler2D uDye;

uniform float uRevealSize;
uniform float uThreshold;
uniform float uEdgeWidth;

uniform vec2 uResolution;
uniform vec2 uTopSize;
uniform vec2 uBottomSize;
uniform int uFit; // 0 = cover, 1 = contain

varying vec2 vUv;

vec2 computeFitUv(vec2 uv, vec2 containerRes, vec2 mediaRes, int fitMode) {
  float containerAspect = containerRes.x / max(containerRes.y, 1.0);
  float mediaAspect = mediaRes.x / max(mediaRes.y, 1.0);
  vec2 scale = vec2(1.0);

  if (fitMode == 0) {
    if (containerAspect > mediaAspect) {
      scale.y = mediaAspect / containerAspect;
    } else {
      scale.x = containerAspect / mediaAspect;
    }
  } else {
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
  return texture2D(tex, clamp(uv, 0.001, 0.999));
}

void main() {
  float dye = texture2D(uDye, vUv).r;

  vec2 topUv = computeFitUv(vUv, uResolution, uTopSize, uFit);
  vec2 bottomUv = computeFitUv(vUv, uResolution, uBottomSize, uFit);

  vec4 topCorner = texture2D(uTopTexture, vec2(0.002, 0.998));
  vec4 bottomCorner = texture2D(uBottomTexture, vec2(0.002, 0.998));

  vec4 topColor = sampleMedia(uTopTexture, topUv, topCorner);
  vec4 bottomColor = sampleMedia(uBottomTexture, bottomUv, bottomCorner);

  float raw = dye * uRevealSize;
  float width = max(uEdgeWidth, 0.001);
  float mask = smoothstep(uThreshold, uThreshold + width, raw);
  mask = clamp(mask, 0.0, 1.0);

  gl_FragColor = mix(topColor, bottomColor, mask);
}
`;
