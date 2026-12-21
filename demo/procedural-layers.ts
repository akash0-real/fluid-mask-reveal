import { createTextLayerCanvas } from '../src';

export const DEMO_WORDMARK = "FLUID'";

/**
 * Generates the high-DPI stark white/black staggered hero wordmark canvas.
 */
export function createWordmarkCanvas(text = DEMO_WORDMARK): HTMLCanvasElement {
  return createTextLayerCanvas({
    text,
    width: 1920,
    height: 1080,
    backgroundColor: '#ffffff',
    textColor: '#050505',
    fontFamily: '"Helvetica Neue", "Inter", Arial, sans-serif',
    fontWeight: 900,
    fontSizeRatio: 0.235,
    letterSpacingRatio: -0.055,
    stagger: 0.04,
  });
}

function createBlurredGlyphMap(text: string): HTMLCanvasElement {
  const width = 1024;
  const height = 576;

  const crisp = createTextLayerCanvas({
    text,
    width,
    height,
    backgroundColor: '#000000',
    textColor: '#ffffff',
    fontFamily: '"Helvetica Neue", "Inter", Arial, sans-serif',
    fontWeight: 900,
    fontSizeRatio: 0.235,
    letterSpacingRatio: -0.055,
    stagger: 0.04,
  });

  // Layer progressively tighter blurs to approximate a smooth pillowy height field.
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx) return crisp;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  ctx.globalCompositeOperation = 'lighter';
  const passes: Array<[number, number]> = [
    [22, 0.22],
    [12, 0.26],
    [5, 0.28],
    [1.5, 0.24],
  ];

  for (const [blurPx, alpha] of passes) {
    ctx.globalAlpha = alpha;
    ctx.filter = `blur(${blurPx}px)`;
    ctx.drawImage(crisp, 0, 0);
  }

  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return out;
}

const VERT_SRC = /* glsl */ `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const SCULPTURAL_FRAG_SRC = /* glsl */ `
precision highp float;

varying vec2 vUv;
uniform sampler2D uGlyphMap;
uniform float uTime;
uniform vec2 uResolution;

float hash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    sum += amp * noise(p);
    p = rot * p * 2.03 + vec2(1.9, 4.7);
    amp *= 0.5;
  }
  return sum;
}

// Compute inflated wrinkled pillow height at UV.
float sampleHeight(vec2 uv, float t) {
  float base = texture2D(uGlyphMap, uv).r;
  float shape = smoothstep(0.06, 0.88, base);
  float dome = pow(shape, 0.62);

  // Anisotropic fabric folds running horizontally & diagonally across the letters.
  vec2 p = vec2(uv.x * 9.5, uv.y * 22.0);
  float warp = fbm(p * 0.42 + vec2(t * 0.14, -t * 0.1));
  float ridgeA = sin(p.y * 1.45 + warp * 5.2 + t * 0.75);
  float ridgeB = sin(p.x * 1.15 - p.y * 0.9 + warp * 4.0 - t * 0.55);
  float creases = (1.0 - abs(ridgeA)) * 0.55 + (1.0 - abs(ridgeB)) * 0.3;
  float fineFold = fbm(vec2(uv.x * 18.0, uv.y * 34.0) + vec2(-t * 0.18, t * 0.12));

  float inflation = dome * (0.78 + 0.16 * creases + 0.12 * (fineFold - 0.5));
  return inflation;
}

void main() {
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  float t = uTime;

  float baseRaw = texture2D(uGlyphMap, vUv).r;
  float mask = smoothstep(0.11, 0.25, baseRaw);

  float hC = sampleHeight(vUv, t);
  float hL = sampleHeight(vUv - vec2(texel.x * 2.4, 0.0), t);
  float hR = sampleHeight(vUv + vec2(texel.x * 2.4, 0.0), t);
  float hD = sampleHeight(vUv - vec2(0.0, texel.y * 2.4), t);
  float hU = sampleHeight(vUv + vec2(0.0, texel.y * 2.4), t);

  vec3 normal = normalize(vec3((hL - hR) * 14.0, (hD - hU) * 14.0, 1.0));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);

  vec3 keyLight = normalize(vec3(0.45 * cos(t * 0.35), 0.55, 0.72));
  vec3 rimLight = normalize(vec3(-0.75, -0.35, 0.45));

  float diffuse = clamp(dot(normal, keyLight), 0.0, 1.0);
  float backDiffuse = clamp(dot(normal, rimLight), 0.0, 1.0);

  vec3 halfKey = normalize(keyLight + viewDir);
  float specKey = pow(clamp(dot(normal, halfKey), 0.0, 1.0), 42.0);
  float specBroad = pow(clamp(dot(normal, halfKey), 0.0, 1.0), 10.0);

  float fresnel = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 3.0);

  // Smoothly cycle between matte wrinkled white plaster/fabric and brushed silver foil.
  float metalMix = 0.5 + 0.5 * sin(t * 0.42 - 0.8);

  // Ambient occlusion tucked into creases and letter valleys.
  float ao = smoothstep(0.08, 0.85, hC);

  // Matte white fabric shading
  vec3 matteColor = vec3(0.16, 0.16, 0.17) * ao
    + vec3(0.84, 0.84, 0.86) * diffuse * (0.55 + 0.45 * ao)
    + vec3(0.24, 0.25, 0.28) * backDiffuse
    + vec3(0.28) * specBroad * 0.55
    + vec3(0.32) * fresnel;

  // Brushed liquid silver / chrome shading
  vec3 refl = reflect(-viewDir, normal);
  float envBand = sin(refl.y * 5.0 + refl.x * 3.0 + t * 0.5) * 0.5 + 0.5;
  float envFine = fbm(refl.xy * 3.2 + vec2(t * 0.12, -t * 0.08));
  vec3 chromeEnv = mix(vec3(0.08, 0.09, 0.11), vec3(0.96, 0.97, 1.0), pow(envBand * 0.65 + envFine * 0.35, 1.35));
  vec3 metalColor = chromeEnv * (0.4 + 0.6 * ao)
    + vec3(1.0) * specKey * 0.95
    + vec3(0.7, 0.74, 0.82) * fresnel * 0.65;

  vec3 sculptural = mix(matteColor, metalColor, metalMix * 0.75);

  // Very subtle dark studio backdrop texture.
  float bgGlow = smoothstep(0.75, 0.0, length((vUv - 0.5) * vec2(1.2, 1.0)));
  vec3 bg = vec3(0.025, 0.025, 0.03) + vec3(0.035) * bgGlow;

  vec3 finalColor = mix(bg, sculptural, mask);
  gl_FragColor = vec4(finalColor, 1.0);
}
`;

const IRIDESCENT_FRAG_SRC = /* glsl */ `
precision highp float;

varying vec2 vUv;
uniform float uTime;
uniform vec2 uResolution;

vec3 palette(float t) {
  vec3 a = vec3(0.18, 0.16, 0.24);
  vec3 b = vec3(0.45, 0.42, 0.52);
  vec3 c = vec3(1.0, 1.0, 1.0);
  vec3 d = vec3(0.05, 0.32, 0.62);
  return a + b * cos(6.28318 * (c * t + d));
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float val = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    val += amp * noise(p);
    p = p * 2.02 + vec2(1.7, -1.3);
    amp *= 0.5;
  }
  return val;
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 uv = (vUv - 0.5) * vec2(aspect, 1.0) * 2.6;
  float t = uTime * 0.28;

  vec2 q = vec2(fbm(uv + vec2(0.0, t)), fbm(uv + vec2(5.2, 1.3 - t * 0.7)));
  vec2 r = vec2(
    fbm(uv + 3.6 * q + vec2(1.7, 9.2) + t * 0.5),
    fbm(uv + 3.6 * q + vec2(8.3, 2.8) - t * 0.4)
  );

  float f = fbm(uv + 2.8 * r);
  float ridge = abs(sin((f + r.x * 0.6) * 8.0 - t * 1.4));

  vec3 base = palette(f * 1.15 + q.x * 0.45 + t * 0.35);
  vec3 sheen = mix(vec3(0.02, 0.02, 0.03), base, smoothstep(0.15, 0.92, f + 0.15));
  sheen += pow(ridge, 6.0) * vec3(0.85, 0.9, 1.0) * 0.42;

  gl_FragColor = vec4(sheen, 1.0);
}
`;

export interface ProceduralRenderer {
  readonly canvas: HTMLCanvasElement;
  render(timeSeconds: number): void;
  destroy(): void;
}

function createProgram(
  gl: WebGLRenderingContext,
  vsSource: string,
  fsSource: string,
): WebGLProgram {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || 'Preset shader error');
    }
    return shader;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'Preset link error');
  }
  return program;
}

export class SculpturalRevealRenderer implements ProceduralRenderer {
  public readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly program: WebGLProgram;
  private readonly quad: WebGLBuffer;
  private readonly glyphTex: WebGLTexture;
  private readonly uTime: WebGLUniformLocation | null;
  private readonly uRes: WebGLUniformLocation | null;

  constructor(text = DEMO_WORDMARK, width = 1280, height = 720) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;

    const gl = this.canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) {
      throw new Error('Unable to initialize WebGL for sculptural preset.');
    }
    this.gl = gl;
    this.program = createProgram(gl, VERT_SRC, SCULPTURAL_FRAG_SRC);

    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const glyphCanvas = createBlurredGlyphMap(text);
    this.glyphTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.glyphTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      glyphCanvas,
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    this.uTime = gl.getUniformLocation(this.program, 'uTime');
    this.uRes = gl.getUniformLocation(this.program, 'uResolution');
    this.render(0.8);
  }

  public render(timeSeconds: number): void {
    const { gl } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);

    const loc = gl.getAttribLocation(this.program, 'aPosition');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphTex);
    gl.uniform1i(gl.getUniformLocation(this.program, 'uGlyphMap'), 0);
    gl.uniform1f(this.uTime, timeSeconds);
    gl.uniform2f(this.uRes, this.canvas.width, this.canvas.height);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  public destroy(): void {
    this.gl.deleteTexture(this.glyphTex);
    this.gl.deleteBuffer(this.quad);
    this.gl.deleteProgram(this.program);
  }
}

export class IridescentFluidRenderer implements ProceduralRenderer {
  public readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly program: WebGLProgram;
  private readonly quad: WebGLBuffer;
  private readonly uTime: WebGLUniformLocation | null;
  private readonly uRes: WebGLUniformLocation | null;

  constructor(width = 1024, height = 576) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;

    const gl = this.canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) {
      throw new Error('Unable to initialize WebGL for iridescent preset.');
    }
    this.gl = gl;
    this.program = createProgram(gl, VERT_SRC, IRIDESCENT_FRAG_SRC);

    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    this.uTime = gl.getUniformLocation(this.program, 'uTime');
    this.uRes = gl.getUniformLocation(this.program, 'uResolution');
    this.render(0);
  }

  public render(timeSeconds: number): void {
    const { gl } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);

    const loc = gl.getAttribLocation(this.program, 'aPosition');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    gl.uniform1f(this.uTime, timeSeconds);
    gl.uniform2f(this.uRes, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  public destroy(): void {
    this.gl.deleteBuffer(this.quad);
    this.gl.deleteProgram(this.program);
  }
}
