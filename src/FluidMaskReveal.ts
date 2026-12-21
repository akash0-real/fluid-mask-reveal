import {
  bindLayerSource,
  createDoubleFramebuffer,
  createFramebufferTarget,
  createFullscreenQuad,
  createMediaTextureState,
  createProgram,
  createWebGLContext,
  deleteDoubleFramebuffer,
  deleteFramebufferTarget,
  disposeOwnedMedia,
  getFloatTextureFormat,
  uploadElementToTexture,
  type DoubleFramebufferTarget,
  type FloatTextureFormat,
  type FramebufferTarget,
  type GLContext,
  type MediaTextureState,
} from './gl-utils';
import {
  ADVECTION_FRAGMENT_SHADER,
  CLEAR_FRAGMENT_SHADER,
  COMPOSITE_FRAGMENT_SHADER,
  CURL_FRAGMENT_SHADER,
  DIVERGENCE_FRAGMENT_SHADER,
  GRADIENT_SUBTRACT_FRAGMENT_SHADER,
  PRESSURE_FRAGMENT_SHADER,
  SPLAT_FRAGMENT_SHADER,
  VERTEX_SHADER,
  VORTICITY_FRAGMENT_SHADER,
} from './shaders';
import type {
  FitMode,
  FluidMaskRevealConfig,
  FluidMaskRevealOptions,
  LayerSource,
} from './types';

interface ResolvedConfig {
  simResolution: number;
  dyeResolution: number;
  velocityDissipation: number;
  dyeDissipation: number;
  pressureIterations: number;
  curlStrength: number;
  splatRadius: number;
  splatForce: number;
  revealSize: number;
  threshold: number;
  edgeWidth: number;
  fit: FitMode;
  dpr: number;
  interactive: boolean;
  reducedMotion: 'respect' | 'ignore';
}

const DEFAULT_CONFIG: ResolvedConfig = {
  simResolution: 256,
  dyeResolution: 512,
  velocityDissipation: 0.962,
  dyeDissipation: 0.988,
  pressureIterations: 20,
  curlStrength: 0,
  splatRadius: 0.00015,
  splatForce: 5900,
  revealSize: 3.9,
  threshold: 0.5,
  edgeWidth: 0.01,
  fit: 'cover',
  dpr: 2,
  interactive: true,
  reducedMotion: 'respect',
};

interface ShaderProgram {
  program: WebGLProgram;
  posLoc: number;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

function buildShaderProgram(
  gl: GLContext,
  fragSource: string,
  uniformNames: string[],
): ShaderProgram {
  const program = createProgram(gl, VERTEX_SHADER, fragSource);
  const posLoc = gl.getAttribLocation(program, 'aPosition');
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of uniformNames) {
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, posLoc, uniforms };
}

export class FluidMaskReveal {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: GLContext;
  private readonly floatFormat: FloatTextureFormat;
  private config: ResolvedConfig;

  private readonly quadBuffer: WebGLBuffer;
  private readonly splatProg: ShaderProgram;
  private readonly clearProg: ShaderProgram;
  private readonly curlProg: ShaderProgram;
  private readonly vorticityProg: ShaderProgram;
  private readonly divergenceProg: ShaderProgram;
  private readonly pressureProg: ShaderProgram;
  private readonly gradientSubtractProg: ShaderProgram;
  private readonly advectionProg: ShaderProgram;
  private readonly compositeProg: ShaderProgram;

  private velocity: DoubleFramebufferTarget;
  private pressure: DoubleFramebufferTarget;
  private dye: DoubleFramebufferTarget;
  private divergence: FramebufferTarget;
  private curl: FramebufferTarget;

  private readonly topState: MediaTextureState;
  private readonly bottomState: MediaTextureState;

  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private destroyed = false;
  private paused = false;
  private lastFrameTime = performance.now();
  private width = 1;
  private height = 1;

  private pointerX = 0.5;
  private pointerY = 0.5;
  private prevPointerX = 0.5;
  private prevPointerY = 0.5;
  private hasPointerMoved = false;
  private pointerMovedThisFrame = false;

  private reducedMotionQuery: MediaQueryList | null = null;
  private prefersReducedMotion = false;
  private listenersAttached = false;

  constructor(options: FluidMaskRevealOptions) {
    this.container = options.container;
    this.config = {
      simResolution: options.simResolution ?? DEFAULT_CONFIG.simResolution,
      dyeResolution: options.dyeResolution ?? DEFAULT_CONFIG.dyeResolution,
      velocityDissipation:
        options.velocityDissipation ?? DEFAULT_CONFIG.velocityDissipation,
      dyeDissipation: options.dyeDissipation ?? DEFAULT_CONFIG.dyeDissipation,
      pressureIterations:
        options.pressureIterations ?? DEFAULT_CONFIG.pressureIterations,
      curlStrength: options.curlStrength ?? DEFAULT_CONFIG.curlStrength,
      splatRadius: options.splatRadius ?? DEFAULT_CONFIG.splatRadius,
      splatForce: options.splatForce ?? DEFAULT_CONFIG.splatForce,
      revealSize: options.revealSize ?? DEFAULT_CONFIG.revealSize,
      threshold: options.threshold ?? DEFAULT_CONFIG.threshold,
      edgeWidth: options.edgeWidth ?? DEFAULT_CONFIG.edgeWidth,
      fit: options.fit ?? DEFAULT_CONFIG.fit,
      dpr:
        options.dpr ??
        (typeof window !== 'undefined'
          ? Math.min(window.devicePixelRatio || 1, 2)
          : 1),
      interactive: options.interactive ?? DEFAULT_CONFIG.interactive,
      reducedMotion: options.reducedMotion ?? DEFAULT_CONFIG.reducedMotion,
    };

    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.container.appendChild(this.canvas);

    const gl = createWebGLContext(this.canvas);
    if (!gl) {
      this.canvas.remove();
      throw new Error('[FluidMaskReveal] WebGL is not supported in this browser.');
    }
    this.gl = gl;
    this.floatFormat = getFloatTextureFormat(gl);

    this.quadBuffer = createFullscreenQuad(gl);

    this.splatProg = buildShaderProgram(gl, SPLAT_FRAGMENT_SHADER, [
      'uTarget',
      'uAspectRatio',
      'uPoint',
      'uColor',
      'uRadius',
      'uClampMax',
    ]);
    this.clearProg = buildShaderProgram(gl, CLEAR_FRAGMENT_SHADER, [
      'uTexture',
      'uValue',
    ]);
    this.curlProg = buildShaderProgram(gl, CURL_FRAGMENT_SHADER, [
      'uVelocity',
      'uTexelSize',
    ]);
    this.vorticityProg = buildShaderProgram(gl, VORTICITY_FRAGMENT_SHADER, [
      'uVelocity',
      'uCurl',
      'uTexelSize',
      'uCurlStrength',
      'uDt',
    ]);
    this.divergenceProg = buildShaderProgram(gl, DIVERGENCE_FRAGMENT_SHADER, [
      'uVelocity',
      'uTexelSize',
    ]);
    this.pressureProg = buildShaderProgram(gl, PRESSURE_FRAGMENT_SHADER, [
      'uPressure',
      'uDivergence',
      'uTexelSize',
    ]);
    this.gradientSubtractProg = buildShaderProgram(
      gl,
      GRADIENT_SUBTRACT_FRAGMENT_SHADER,
      ['uPressure', 'uVelocity', 'uTexelSize'],
    );
    this.advectionProg = buildShaderProgram(gl, ADVECTION_FRAGMENT_SHADER, [
      'uVelocity',
      'uSource',
      'uVelTexelSize',
      'uSourceTexelSize',
      'uDt',
      'uDissipation',
    ]);
    this.compositeProg = buildShaderProgram(gl, COMPOSITE_FRAGMENT_SHADER, [
      'uTopTexture',
      'uBottomTexture',
      'uDye',
      'uRevealSize',
      'uThreshold',
      'uEdgeWidth',
      'uResolution',
      'uTopSize',
      'uBottomSize',
      'uFit',
    ]);

    this.topState = createMediaTextureState(gl, [255, 255, 255, 255]);
    this.bottomState = createMediaTextureState(gl, [10, 10, 10, 255]);

    const initW = Math.max(1, this.container.clientWidth || 640);
    const initH = Math.max(1, this.container.clientHeight || 360);
    const simSize = this.computeGridSize(this.config.simResolution, initW, initH);
    const dyeSize = this.computeGridSize(this.config.dyeResolution, initW, initH);

    this.velocity = createDoubleFramebuffer(
      gl,
      simSize.w,
      simSize.h,
      this.floatFormat,
    );
    this.pressure = createDoubleFramebuffer(
      gl,
      simSize.w,
      simSize.h,
      this.floatFormat,
      gl.NEAREST,
    );
    this.dye = createDoubleFramebuffer(
      gl,
      dyeSize.w,
      dyeSize.h,
      this.floatFormat,
    );
    this.divergence = createFramebufferTarget(
      gl,
      simSize.w,
      simSize.h,
      this.floatFormat,
      gl.NEAREST,
    );
    this.curl = createFramebufferTarget(
      gl,
      simSize.w,
      simSize.h,
      this.floatFormat,
      gl.NEAREST,
    );

    this.initReducedMotion();
    this.resize();
    this.setTopLayer(options.topLayer);
    this.setBottomLayer(options.bottomLayer);

    if (this.config.interactive) {
      this.attachListeners();
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    this.startLoop();
  }

  private computeGridSize(
    resolution: number,
    cssW: number,
    cssH: number,
  ): { w: number; h: number } {
    const safeRes = Math.max(32, Math.round(resolution));
    const aspect = Math.max(0.1, cssW / Math.max(1, cssH));
    if (aspect >= 1) {
      return { w: Math.round(safeRes * aspect), h: safeRes };
    }
    return { w: safeRes, h: Math.round(safeRes / aspect) };
  }

  private recreateSimulationBuffers(cssW: number, cssH: number): void {
    const { gl } = this;
    const simSize = this.computeGridSize(this.config.simResolution, cssW, cssH);
    const dyeSize = this.computeGridSize(this.config.dyeResolution, cssW, cssH);

    if (
      Math.abs(this.velocity.width - simSize.w) <= 8 &&
      Math.abs(this.velocity.height - simSize.h) <= 8 &&
      Math.abs(this.dye.width - dyeSize.w) <= 8 &&
      Math.abs(this.dye.height - dyeSize.h) <= 8
    ) {
      return;
    }

    deleteDoubleFramebuffer(gl, this.velocity);
    deleteDoubleFramebuffer(gl, this.pressure);
    deleteDoubleFramebuffer(gl, this.dye);
    deleteFramebufferTarget(gl, this.divergence);
    deleteFramebufferTarget(gl, this.curl);

    this.velocity = createDoubleFramebuffer(
      gl,
      simSize.w,
      simSize.h,
      this.floatFormat,
    );
    this.pressure = createDoubleFramebuffer(
      gl,
      simSize.w,
      simSize.h,
      this.floatFormat,
      gl.NEAREST,
    );
    this.dye = createDoubleFramebuffer(
      gl,
      dyeSize.w,
      dyeSize.h,
      this.floatFormat,
    );
    this.divergence = createFramebufferTarget(
      gl,
      simSize.w,
      simSize.h,
      this.floatFormat,
      gl.NEAREST,
    );
    this.curl = createFramebufferTarget(
      gl,
      simSize.w,
      simSize.h,
      this.floatFormat,
      gl.NEAREST,
    );
  }

  private initReducedMotion(): void {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.prefersReducedMotion = this.reducedMotionQuery.matches;
    this.reducedMotionQuery.addEventListener('change', this.onReducedMotionChange);
  }

  private onReducedMotionChange = (e: MediaQueryListEvent): void => {
    this.prefersReducedMotion = e.matches;
  };

  private attachListeners(): void {
    if (this.listenersAttached) return;
    this.container.addEventListener('pointermove', this.onPointerMove, {
      passive: true,
    });
    this.container.addEventListener('pointerdown', this.onPointerDown, {
      passive: true,
    });
    this.container.addEventListener('pointerleave', this.onPointerLeave, {
      passive: true,
    });
    this.container.addEventListener('pointercancel', this.onPointerLeave, {
      passive: true,
    });
    this.listenersAttached = true;
  }

  private detachListeners(): void {
    if (!this.listenersAttached) return;
    this.container.removeEventListener('pointermove', this.onPointerMove);
    this.container.removeEventListener('pointerdown', this.onPointerDown);
    this.container.removeEventListener('pointerleave', this.onPointerLeave);
    this.container.removeEventListener('pointercancel', this.onPointerLeave);
    this.listenersAttached = false;
  }

  private updatePointerFromEvent(e: PointerEvent): void {
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = 1 - (e.clientY - rect.top) / rect.height;
    this.setPointer(nx, ny);
  }

  private onPointerMove = (e: PointerEvent): void => {
    this.updatePointerFromEvent(e);
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.updatePointerFromEvent(e);
  };

  private onPointerLeave = (): void => {
    this.hasPointerMoved = false;
    this.pointerMovedThisFrame = false;
  };

  /**
   * Programmatically inject pointer motion using normalized container coordinates.
   * `x`: 0 (left) to 1 (right), `y`: 0 (bottom) to 1 (top).
   */
  public setPointer(x: number, y: number): void {
    const cx = Math.max(0, Math.min(1, x));
    const cy = Math.max(0, Math.min(1, y));

    if (!this.hasPointerMoved) {
      this.pointerX = cx;
      this.pointerY = cy;
      this.prevPointerX = cx;
      this.prevPointerY = cy;
      this.hasPointerMoved = true;
      return;
    }

    this.pointerX = cx;
    this.pointerY = cy;
    this.pointerMovedThisFrame = true;
  }

  /** Reset pointer tracking so the next move starts cleanly without a jump splat. */
  public releasePointer(): void {
    this.hasPointerMoved = false;
    this.pointerMovedThisFrame = false;
  }

  /** Immediately clear all velocity, pressure, and dye buffers. */
  public clear(): void {
    const { gl } = this;
    const targets = [
      this.velocity.read,
      this.velocity.write,
      this.pressure.read,
      this.pressure.write,
      this.dye.read,
      this.dye.write,
      this.divergence,
      this.curl,
    ];
    for (const target of targets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.width, target.height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.renderComposite();
  }

  /** Replace the top (default visible) layer at runtime. */
  public setTopLayer(source: LayerSource): void {
    bindLayerSource(this.gl, this.topState, source, () => {
      if (!this.destroyed) {
        this.renderComposite();
      }
    });
  }

  /** Replace the bottom (revealed) layer at runtime. */
  public setBottomLayer(source: LayerSource): void {
    bindLayerSource(this.gl, this.bottomState, source, () => {
      if (!this.destroyed) {
        this.renderComposite();
      }
    });
  }

  /** Update fluid simulation or compositing parameters live. */
  public updateOptions(partial: Partial<FluidMaskRevealConfig>): void {
    const prevDpr = this.config.dpr;
    const prevInteractive = this.config.interactive;
    const prevSim = this.config.simResolution;
    const prevDye = this.config.dyeResolution;

    this.config = { ...this.config, ...partial };

    if (this.config.interactive !== prevInteractive) {
      if (this.config.interactive) {
        this.attachListeners();
      } else {
        this.detachListeners();
        this.releasePointer();
      }
    }

    if (
      this.config.dpr !== prevDpr ||
      this.config.simResolution !== prevSim ||
      this.config.dyeResolution !== prevDye
    ) {
      this.resize();
    }
  }

  /** Recompute canvas and simulation buffer sizes from the container element. */
  public resize(): void {
    if (this.destroyed) return;
    const rect = this.container.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width || this.container.clientWidth || 1));
    const cssH = Math.max(1, Math.round(rect.height || this.container.clientHeight || 1));
    const dpr = Math.max(1, Math.min(this.config.dpr, 3));

    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.width = targetW;
    this.height = targetH;

    this.recreateSimulationBuffers(cssW, cssH);
    this.renderComposite();
  }

  /** Pause the render loop. */
  public pause(): void {
    this.paused = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /** Resume the render loop. */
  public resume(): void {
    if (this.destroyed || !this.paused) return;
    this.paused = false;
    this.lastFrameTime = performance.now();
    this.startLoop();
  }

  /** Get the underlying WebGL canvas element. */
  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  /** Dispose all WebGL resources, listeners, observers, and DOM nodes. */
  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.pause();
    this.detachListeners();

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.reducedMotionQuery) {
      this.reducedMotionQuery.removeEventListener(
        'change',
        this.onReducedMotionChange,
      );
      this.reducedMotionQuery = null;
    }

    const { gl } = this;
    disposeOwnedMedia(this.topState);
    disposeOwnedMedia(this.bottomState);
    gl.deleteTexture(this.topState.texture);
    gl.deleteTexture(this.bottomState.texture);

    deleteDoubleFramebuffer(gl, this.velocity);
    deleteDoubleFramebuffer(gl, this.pressure);
    deleteDoubleFramebuffer(gl, this.dye);
    deleteFramebufferTarget(gl, this.divergence);
    deleteFramebufferTarget(gl, this.curl);

    gl.deleteBuffer(this.quadBuffer);
    for (const p of [
      this.splatProg,
      this.clearProg,
      this.curlProg,
      this.vorticityProg,
      this.divergenceProg,
      this.pressureProg,
      this.gradientSubtractProg,
      this.advectionProg,
      this.compositeProg,
    ]) {
      gl.deleteProgram(p.program);
    }

    this.canvas.remove();
  }

  private startLoop(): void {
    if (this.rafId !== null || this.destroyed || this.paused) return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private drawToTarget(prog: ShaderProgram, target: FramebufferTarget | null): void {
    const { gl } = this;
    if (target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.width, target.height);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(prog.posLoc);
    gl.vertexAttribPointer(prog.posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private bindTexture(unit: number, texture: WebGLTexture, uniform: WebGLUniformLocation | null): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uniform, unit);
  }

  private splat(x: number, y: number, dx: number, dy: number, dyeStrength: number): void {
    const { gl, splatProg } = this;
    const aspect = this.width / Math.max(1, this.height);

    // 1. Velocity splat (unclamped signed vector).
    gl.useProgram(splatProg.program);
    this.bindTexture(0, this.velocity.read.texture, splatProg.uniforms.uTarget);
    gl.uniform1f(splatProg.uniforms.uAspectRatio, aspect);
    gl.uniform2f(splatProg.uniforms.uPoint, x, y);
    gl.uniform3f(
      splatProg.uniforms.uColor,
      dx * this.config.splatForce,
      dy * this.config.splatForce,
      0,
    );
    gl.uniform1f(splatProg.uniforms.uRadius, this.config.splatRadius);
    gl.uniform1f(splatProg.uniforms.uClampMax, 0.0);
    this.drawToTarget(splatProg, this.velocity.write);
    this.velocity.swap();

    // 2. Dye splat (unclamped-like headroom so splashes billow richly).
    this.bindTexture(0, this.dye.read.texture, splatProg.uniforms.uTarget);
    gl.uniform3f(
      splatProg.uniforms.uColor,
      dyeStrength,
      dyeStrength,
      dyeStrength,
    );
    gl.uniform1f(splatProg.uniforms.uClampMax, 3.0);
    this.drawToTarget(splatProg, this.dye.write);
    this.dye.swap();
  }

  private injectPointerSplats(): void {
    if (!this.pointerMovedThisFrame) return;
    this.pointerMovedThisFrame = false;

    let dx = this.pointerX - this.prevPointerX;
    let dy = this.pointerY - this.prevPointerY;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.0002) {
      // Clamp extreme single-frame teleports (e.g. cursor entering viewport) while
      // preserving full energetic flick velocity.
      const maxDelta = 0.16;
      if (dist > maxDelta) {
        const scale = maxDelta / dist;
        dx *= scale;
        dy *= scale;
      }

      this.splat(this.pointerX, this.pointerY, dx, dy, 1.0);
    }

    this.prevPointerX = this.pointerX;
    this.prevPointerY = this.pointerY;
  }

  private stepFluid(dt: number, reduced: boolean): void {
    const { gl } = this;

    // 1. Curl
    gl.useProgram(this.curlProg.program);
    gl.uniform2f(
      this.curlProg.uniforms.uTexelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY,
    );
    this.bindTexture(0, this.velocity.read.texture, this.curlProg.uniforms.uVelocity);
    this.drawToTarget(this.curlProg, this.curl);

    // 2. Vorticity confinement
    const curlStrength = reduced ? 0 : this.config.curlStrength;
    if (curlStrength > 0) {
      gl.useProgram(this.vorticityProg.program);
      gl.uniform2f(
        this.vorticityProg.uniforms.uTexelSize,
        this.velocity.texelSizeX,
        this.velocity.texelSizeY,
      );
      gl.uniform1f(this.vorticityProg.uniforms.uCurlStrength, curlStrength);
      gl.uniform1f(this.vorticityProg.uniforms.uDt, dt);
      this.bindTexture(
        0,
        this.velocity.read.texture,
        this.vorticityProg.uniforms.uVelocity,
      );
      this.bindTexture(1, this.curl.texture, this.vorticityProg.uniforms.uCurl);
      this.drawToTarget(this.vorticityProg, this.velocity.write);
      this.velocity.swap();
    }

    // 3. Semi-Lagrangian velocity advection (frame-normalized dt ≈ 1.0 at 60fps for juicy splash momentum)
    const advectionDt = dt * 60;
    const velDissip = Math.pow(
      Math.max(0.1, Math.min(0.9999, this.config.velocityDissipation)),
      advectionDt,
    );
    gl.useProgram(this.advectionProg.program);
    gl.uniform2f(
      this.advectionProg.uniforms.uVelTexelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY,
    );
    gl.uniform2f(
      this.advectionProg.uniforms.uSourceTexelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY,
    );
    gl.uniform1f(this.advectionProg.uniforms.uDt, advectionDt);
    gl.uniform1f(this.advectionProg.uniforms.uDissipation, velDissip);
    this.bindTexture(
      0,
      this.velocity.read.texture,
      this.advectionProg.uniforms.uVelocity,
    );
    this.bindTexture(
      1,
      this.velocity.read.texture,
      this.advectionProg.uniforms.uSource,
    );
    this.drawToTarget(this.advectionProg, this.velocity.write);
    this.velocity.swap();

    // 4. Semi-Lagrangian dye advection
    const dyeDecayBase = reduced
      ? Math.min(this.config.dyeDissipation, 0.94)
      : this.config.dyeDissipation;
    const dyeDissip = Math.pow(
      Math.max(0.1, Math.min(0.9999, dyeDecayBase)),
      advectionDt,
    );
    gl.uniform2f(
      this.advectionProg.uniforms.uVelTexelSize,
      this.dye.texelSizeX,
      this.dye.texelSizeY,
    );
    gl.uniform2f(
      this.advectionProg.uniforms.uSourceTexelSize,
      this.dye.texelSizeX,
      this.dye.texelSizeY,
    );
    gl.uniform1f(this.advectionProg.uniforms.uDissipation, dyeDissip);
    this.bindTexture(
      0,
      this.velocity.read.texture,
      this.advectionProg.uniforms.uVelocity,
    );
    this.bindTexture(1, this.dye.read.texture, this.advectionProg.uniforms.uSource);
    this.drawToTarget(this.advectionProg, this.dye.write);
    this.dye.swap();

    // 5. Divergence
    gl.useProgram(this.divergenceProg.program);
    gl.uniform2f(
      this.divergenceProg.uniforms.uTexelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY,
    );
    this.bindTexture(
      0,
      this.velocity.read.texture,
      this.divergenceProg.uniforms.uVelocity,
    );
    this.drawToTarget(this.divergenceProg, this.divergence);

    // 6. Clear pressure before Jacobi projection for clean laminar billows
    gl.useProgram(this.clearProg.program);
    gl.uniform1f(this.clearProg.uniforms.uValue, 0.0);
    this.bindTexture(0, this.pressure.read.texture, this.clearProg.uniforms.uTexture);
    this.drawToTarget(this.clearProg, this.pressure.write);
    this.pressure.swap();

    // 7. Pressure Jacobi iterations
    gl.useProgram(this.pressureProg.program);
    gl.uniform2f(
      this.pressureProg.uniforms.uTexelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY,
    );
    this.bindTexture(
      1,
      this.divergence.texture,
      this.pressureProg.uniforms.uDivergence,
    );
    const iterations = Math.max(1, Math.round(this.config.pressureIterations));
    for (let i = 0; i < iterations; i++) {
      this.bindTexture(
        0,
        this.pressure.read.texture,
        this.pressureProg.uniforms.uPressure,
      );
      this.drawToTarget(this.pressureProg, this.pressure.write);
      this.pressure.swap();
    }

    // 8. Gradient subtraction (enforce incompressible velocity field)
    gl.useProgram(this.gradientSubtractProg.program);
    gl.uniform2f(
      this.gradientSubtractProg.uniforms.uTexelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY,
    );
    this.bindTexture(
      0,
      this.pressure.read.texture,
      this.gradientSubtractProg.uniforms.uPressure,
    );
    this.bindTexture(
      1,
      this.velocity.read.texture,
      this.gradientSubtractProg.uniforms.uVelocity,
    );
    this.drawToTarget(this.gradientSubtractProg, this.velocity.write);
    this.velocity.swap();
  }

  private renderComposite(): void {
    const { gl, compositeProg } = this;
    gl.useProgram(compositeProg.program);

    this.bindTexture(0, this.topState.texture, compositeProg.uniforms.uTopTexture);
    this.bindTexture(
      1,
      this.bottomState.texture,
      compositeProg.uniforms.uBottomTexture,
    );
    this.bindTexture(2, this.dye.read.texture, compositeProg.uniforms.uDye);

    gl.uniform1f(compositeProg.uniforms.uRevealSize, this.config.revealSize);
    gl.uniform1f(compositeProg.uniforms.uThreshold, this.config.threshold);
    gl.uniform1f(compositeProg.uniforms.uEdgeWidth, this.config.edgeWidth);
    gl.uniform2f(compositeProg.uniforms.uResolution, this.width, this.height);
    gl.uniform2f(
      compositeProg.uniforms.uTopSize,
      this.topState.width,
      this.topState.height,
    );
    gl.uniform2f(
      compositeProg.uniforms.uBottomSize,
      this.bottomState.width,
      this.bottomState.height,
    );
    gl.uniform1i(compositeProg.uniforms.uFit, this.config.fit === 'contain' ? 1 : 0);

    this.drawToTarget(compositeProg, null);
  }

  private tick = (now: number): void => {
    if (this.destroyed || this.paused) {
      this.rafId = null;
      return;
    }

    const dt = Math.min(0.01667, Math.max(0.001, (now - this.lastFrameTime) * 0.001));
    this.lastFrameTime = now;

    const reduced =
      this.config.reducedMotion === 'respect' && this.prefersReducedMotion;

    if (this.topState.dynamic) {
      uploadElementToTexture(this.gl, this.topState);
    }
    if (this.bottomState.dynamic) {
      uploadElementToTexture(this.gl, this.bottomState);
    }

    this.injectPointerSplats();
    this.stepFluid(dt, reduced);
    this.renderComposite();

    this.rafId = requestAnimationFrame(this.tick);
  };
}
