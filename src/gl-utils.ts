import type { LayerSource } from './types';

export type GLContext = WebGL2RenderingContext | WebGLRenderingContext;

export interface FloatTextureFormat {
  internalFormat: number;
  format: number;
  type: number;
  filter: number;
}

export interface FramebufferTarget {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
  texelSizeX: number;
  texelSizeY: number;
}

export interface DoubleFramebufferTarget {
  read: FramebufferTarget;
  write: FramebufferTarget;
  width: number;
  height: number;
  texelSizeX: number;
  texelSizeY: number;
  swap(): void;
}

export interface MediaTextureState {
  texture: WebGLTexture;
  width: number;
  height: number;
  ready: boolean;
  dynamic: boolean;
  element: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | null;
  ownedVideo: boolean;
  version: number;
}

function isWebGL2(gl: GLContext): gl is WebGL2RenderingContext {
  return (
    typeof WebGL2RenderingContext !== 'undefined' &&
    gl instanceof WebGL2RenderingContext
  );
}

export function createWebGLContext(canvas: HTMLCanvasElement): GLContext | null {
  const attributes: WebGLContextAttributes = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  };

  return (
    canvas.getContext('webgl2', attributes) ||
    canvas.getContext('webgl', attributes) ||
    (canvas.getContext('experimental-webgl', attributes) as WebGLRenderingContext | null)
  );
}

function testRenderableFormat(
  gl: GLContext,
  internalFormat: number,
  format: number,
  type: number,
): boolean {
  const texture = gl.createTexture();
  if (!texture) return false;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);

  const fbo = gl.createFramebuffer();
  if (!fbo) {
    gl.deleteTexture(texture);
    return false;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.deleteFramebuffer(fbo);
  gl.deleteTexture(texture);

  return status === gl.FRAMEBUFFER_COMPLETE;
}

/**
 * Detects the best renderable signed floating-point texture format for
 * Navier-Stokes velocity, pressure, and dye framebuffers.
 */
export function getFloatTextureFormat(gl: GLContext): FloatTextureFormat {
  if (isWebGL2(gl)) {
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    const linearExt = gl.getExtension('OES_texture_float_linear');
    const filter = linearExt ? gl.LINEAR : gl.NEAREST;

    if (testRenderableFormat(gl, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT)) {
      return {
        internalFormat: gl.RGBA16F,
        format: gl.RGBA,
        type: gl.HALF_FLOAT,
        filter,
      };
    }

    if (testRenderableFormat(gl, gl.RGBA32F, gl.RGBA, gl.FLOAT)) {
      return {
        internalFormat: gl.RGBA32F,
        format: gl.RGBA,
        type: gl.FLOAT,
        filter,
      };
    }
  } else {
    const halfFloatExt = gl.getExtension('OES_texture_half_float');
    gl.getExtension('EXT_color_buffer_half_float');
    const halfLinearExt = gl.getExtension('OES_texture_half_float_linear');

    if (
      halfFloatExt &&
      testRenderableFormat(
        gl,
        gl.RGBA,
        gl.RGBA,
        halfFloatExt.HALF_FLOAT_OES,
      )
    ) {
      return {
        internalFormat: gl.RGBA,
        format: gl.RGBA,
        type: halfFloatExt.HALF_FLOAT_OES,
        filter: halfLinearExt ? gl.LINEAR : gl.NEAREST,
      };
    }

    const floatExt = gl.getExtension('OES_texture_float');
    const floatLinearExt = gl.getExtension('OES_texture_float_linear');
    if (floatExt && testRenderableFormat(gl, gl.RGBA, gl.RGBA, gl.FLOAT)) {
      return {
        internalFormat: gl.RGBA,
        format: gl.RGBA,
        type: gl.FLOAT,
        filter: floatLinearExt ? gl.LINEAR : gl.NEAREST,
      };
    }
  }

  // Last-resort unsigned-byte fallback (fluid velocities cannot go negative).
  console.warn(
    '[FluidMaskReveal] Floating-point render targets unavailable; falling back to RGBA8.',
  );
  return {
    internalFormat: gl.RGBA,
    format: gl.RGBA,
    type: gl.UNSIGNED_BYTE,
    filter: gl.LINEAR,
  };
}

export function compileShader(
  gl: GLContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to create WebGL shader.');
  }

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`WebGL shader compilation failed:\n${info}`);
  }

  return shader;
}

export function createProgram(
  gl: GLContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Failed to create WebGL program.');
  }

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`WebGL program link failed:\n${info}`);
  }

  return program;
}

export function createFullscreenQuad(gl: GLContext): WebGLBuffer {
  const buffer = gl.createBuffer();
  if (!buffer) {
    throw new Error('Failed to create quad vertex buffer.');
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  return buffer;
}

export function createFramebufferTarget(
  gl: GLContext,
  width: number,
  height: number,
  fmt: FloatTextureFormat,
  filterOverride?: number,
): FramebufferTarget {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const filter = filterOverride ?? fmt.filter;

  const texture = gl.createTexture();
  if (!texture) {
    throw new Error('Failed to create FBO texture.');
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    fmt.internalFormat,
    safeW,
    safeH,
    0,
    fmt.format,
    fmt.type,
    null,
  );

  const fbo = gl.createFramebuffer();
  if (!fbo) {
    gl.deleteTexture(texture);
    throw new Error('Failed to create WebGL framebuffer.');
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );

  gl.viewport(0, 0, safeW, safeH);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  return {
    fbo,
    texture,
    width: safeW,
    height: safeH,
    texelSizeX: 1 / safeW,
    texelSizeY: 1 / safeH,
  };
}

export function createDoubleFramebuffer(
  gl: GLContext,
  width: number,
  height: number,
  fmt: FloatTextureFormat,
  filterOverride?: number,
): DoubleFramebufferTarget {
  let read = createFramebufferTarget(gl, width, height, fmt, filterOverride);
  let write = createFramebufferTarget(gl, width, height, fmt, filterOverride);

  return {
    get read() {
      return read;
    },
    get write() {
      return write;
    },
    width: read.width,
    height: read.height,
    texelSizeX: read.texelSizeX,
    texelSizeY: read.texelSizeY,
    swap() {
      const tmp = read;
      read = write;
      write = tmp;
    },
  };
}

export function deleteFramebufferTarget(
  gl: GLContext,
  target: FramebufferTarget | null,
): void {
  if (!target) return;
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.texture);
}

export function deleteDoubleFramebuffer(
  gl: GLContext,
  target: DoubleFramebufferTarget | null,
): void {
  if (!target) return;
  deleteFramebufferTarget(gl, target.read);
  deleteFramebufferTarget(gl, target.write);
}

export function createMediaTextureState(
  gl: GLContext,
  fill: [number, number, number, number],
): MediaTextureState {
  const texture = gl.createTexture();
  if (!texture) {
    throw new Error('Failed to create media texture.');
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array(fill),
  );
  gl.bindTexture(gl.TEXTURE_2D, null);

  return {
    texture,
    width: 1,
    height: 1,
    ready: false,
    dynamic: false,
    element: null,
    ownedVideo: false,
    version: 0,
  };
}

function isVideoUrl(url: string): boolean {
  const clean = url.split(/[?#]/)[0].toLowerCase();
  return (
    clean.endsWith('.mp4') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.ogg') ||
    clean.endsWith('.ogv') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.m4v')
  );
}

export function uploadElementToTexture(
  gl: GLContext,
  state: MediaTextureState,
): boolean {
  const el = state.element;
  if (!el) return false;

  let width = 0;
  let height = 0;

  if (el instanceof HTMLImageElement) {
    if (!el.complete || el.naturalWidth === 0) return false;
    width = el.naturalWidth;
    height = el.naturalHeight;
  } else if (el instanceof HTMLVideoElement) {
    if (el.readyState < 2 || el.videoWidth === 0) return false;
    width = el.videoWidth;
    height = el.videoHeight;
  } else {
    if (el.width === 0 || el.height === 0) return false;
    width = el.width;
    height = el.height;
  }

  gl.bindTexture(gl.TEXTURE_2D, state.texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.bindTexture(gl.TEXTURE_2D, null);

  state.width = width;
  state.height = height;
  state.ready = true;
  return true;
}

export function disposeOwnedMedia(state: MediaTextureState): void {
  if (state.ownedVideo && state.element instanceof HTMLVideoElement) {
    state.element.pause();
    state.element.removeAttribute('src');
    state.element.load();
  }
  state.element = null;
  state.ownedVideo = false;
  state.dynamic = false;
  state.ready = false;
}

export function bindLayerSource(
  gl: GLContext,
  state: MediaTextureState,
  source: LayerSource,
  onReady?: () => void,
): void {
  disposeOwnedMedia(state);
  const currentVersion = ++state.version;

  const isStale = () => state.version !== currentVersion;

  if (typeof source === 'string') {
    if (isVideoUrl(source)) {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.autoplay = true;
      video.preload = 'auto';
      video.src = source;

      state.element = video;
      state.ownedVideo = true;
      state.dynamic = true;

      const handleReady = () => {
        if (isStale()) return;
        uploadElementToTexture(gl, state);
        onReady?.();
      };
      video.addEventListener('loadeddata', handleReady, { once: true });
      video.play().catch(() => {
        // Autoplay may be deferred until user interaction.
      });
    } else {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      state.element = img;
      state.dynamic = false;

      img.onload = () => {
        if (isStale()) return;
        uploadElementToTexture(gl, state);
        onReady?.();
      };
      img.onerror = () => {
        if (isStale()) return;
        console.warn(`[FluidMaskReveal] Failed to load image layer: ${source}`);
      };
      img.src = source;
    }
    return;
  }

  state.element = source;

  if (source instanceof HTMLVideoElement) {
    state.dynamic = true;
    if (source.readyState >= 2) {
      uploadElementToTexture(gl, state);
      onReady?.();
    } else {
      source.addEventListener(
        'loadeddata',
        () => {
          if (isStale()) return;
          uploadElementToTexture(gl, state);
          onReady?.();
        },
        { once: true },
      );
    }
    return;
  }

  if (source instanceof HTMLImageElement) {
    state.dynamic = false;
    if (source.complete && source.naturalWidth > 0) {
      uploadElementToTexture(gl, state);
      onReady?.();
    } else {
      source.addEventListener(
        'load',
        () => {
          if (isStale()) return;
          uploadElementToTexture(gl, state);
          onReady?.();
        },
        { once: true },
      );
    }
    return;
  }

  // HTMLCanvasElement — treat as dynamic so animated procedural canvases stay live.
  state.dynamic = true;
  uploadElementToTexture(gl, state);
  onReady?.();
}
