import {
  bindLayerSource,
  createFramebufferTarget,
  createFullscreenQuad,
  createMediaTextureState,
  createProgram,
  createWebGLContext,
  deleteFramebufferTarget,
  disposeOwnedMedia,
  uploadElementToTexture,
  type FramebufferTarget,
  type GLContext,
  type MediaTextureState,
} from './gl-utils';
import {
  COMPOSITE_FRAGMENT_SHADER,
  MASK_UPDATE_FRAGMENT_SHADER,
  VERTEX_SHADER,
} from './shaders';
import type {
  FitMode,
  FluidMaskRevealConfig,
  FluidMaskRevealOptions,
  LayerSource,
} from './types';

interface ResolvedConfig {
  radius: number;
  decay: number;
  noiseStrength: number;
  noiseScale: number;
  edgeSoftness: number;
  threshold: number;
  velocityScale: number;
  distortion: number;
  fit: FitMode;
  dpr: number;
  interactive: boolean;
  reducedMotion: 'respect' | 'ignore';
}

const DEFAULT_CONFIG: ResolvedConfig = {
  radius: 0.11,
  decay: 0.955,
  noiseStrength: 0.38,
  noiseScale: 4.5,
  edgeSoftness: 0.025,
  threshold: 0.28,
  velocityScale: 1.35,
  distortion: 0.008,
  fit: 'cover',
  dpr: 2,
  interactive: true,
  reducedMotion: 'respect',
};

interface MaskUniforms {
  uPrevMask: WebGLUniformLocation | null;
  uPointer: WebGLUniformLocation | null;
  uPrevPointer: WebGLUniformLocation | null;
  uAspect: WebGLUniformLocation | null;
  uRadius: WebGLUniformLocation | null;
  uDecay: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uActive: WebGLUniformLocation | null;
  uNoiseStrength: WebGLUniformLocation | null;
  uNoiseScale: WebGLUniformLocation | null;
  uVelocity: WebGLUniformLocation | null;
  uVelocityScale: WebGLUniformLocation | null;
}

interface CompositeUniforms {
  uTopTexture: WebGLUniformLocation | null;
  uBottomTexture: WebGLUniformLocation | null;
  uMaskTexture: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uMaskTexel: WebGLUniformLocation | null;
  uTopSize: WebGLUniformLocation | null;
  uBottomSize: WebGLUniformLocation | null;
  uFit: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uThreshold: WebGLUniformLocation | null;
  uEdgeSoftness: WebGLUniformLocation | null;
  uNoiseStrength: WebGLUniformLocation | null;
  uNoiseScale: WebGLUniformLocation | null;
  uDistortion: WebGLUniformLocation | null;
}

export class FluidMaskReveal {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: GLContext;
  private config: ResolvedConfig;

  private readonly quadBuffer: WebGLBuffer;
  private readonly maskProgram: WebGLProgram;
  private readonly compositeProgram: WebGLProgram;
  private readonly maskPosLoc: number;
  private readonly compositePosLoc: number;
  private readonly maskUniforms: MaskUniforms;
  private readonly compositeUniforms: CompositeUniforms;

  private fboA: FramebufferTarget;
  private fboB: FramebufferTarget;
  private readonly topState: MediaTextureState;
  private readonly bottomState: MediaTextureState;

  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private destroyed = false;
  private paused = false;
  private startTime = performance.now();
  private lastFrameTime = performance.now();
  private width = 1;
  private height = 1;

  private pointerX = 0.5;
  private pointerY = 0.5;
  private prevPointerX = 0.5;
  private prevPointerY = 0.5;
  private targetPointerX = 0.5;
  private targetPointerY = 0.5;
  private pointerActive = false;
  private hasPointerMoved = false;
  private velocity = 0;

  private reducedMotionQuery: MediaQueryList | null = null;
  private prefersReducedMotion = false;
  private listenersAttached = false;

  constructor(options: FluidMaskRevealOptions) {
    this.container = options.container;
    this.config = {
      ...DEFAULT_CONFIG,
      dpr:
        options.dpr ??
        (typeof window !== 'undefined'
          ? Math.min(window.devicePixelRatio || 1, 2)
          : 1),
      radius: options.radius ?? DEFAULT_CONFIG.radius,
      decay: options.decay ?? DEFAULT_CONFIG.decay,
      noiseStrength: options.noiseStrength ?? DEFAULT_CONFIG.noiseStrength,
      noiseScale: options.noiseScale ?? DEFAULT_CONFIG.noiseScale,
      edgeSoftness: options.edgeSoftness ?? DEFAULT_CONFIG.edgeSoftness,
      threshold: options.threshold ?? DEFAULT_CONFIG.threshold,
      velocityScale: options.velocityScale ?? DEFAULT_CONFIG.velocityScale,
      distortion: options.distortion ?? DEFAULT_CONFIG.distortion,
      fit: options.fit ?? DEFAULT_CONFIG.fit,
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

    this.quadBuffer = createFullscreenQuad(gl);
    this.maskProgram = createProgram(gl, VERTEX_SHADER, MASK_UPDATE_FRAGMENT_SHADER);
    this.compositeProgram = createProgram(
      gl,
      VERTEX_SHADER,
      COMPOSITE_FRAGMENT_SHADER,
    );

    this.maskPosLoc = gl.getAttribLocation(this.maskProgram, 'aPosition');
    this.compositePosLoc = gl.getAttribLocation(this.compositeProgram, 'aPosition');

    this.maskUniforms = {
      uPrevMask: gl.getUniformLocation(this.maskProgram, 'uPrevMask'),
      uPointer: gl.getUniformLocation(this.maskProgram, 'uPointer'),
      uPrevPointer: gl.getUniformLocation(this.maskProgram, 'uPrevPointer'),
      uAspect: gl.getUniformLocation(this.maskProgram, 'uAspect'),
      uRadius: gl.getUniformLocation(this.maskProgram, 'uRadius'),
      uDecay: gl.getUniformLocation(this.maskProgram, 'uDecay'),
      uTime: gl.getUniformLocation(this.maskProgram, 'uTime'),
      uActive: gl.getUniformLocation(this.maskProgram, 'uActive'),
      uNoiseStrength: gl.getUniformLocation(this.maskProgram, 'uNoiseStrength'),
      uNoiseScale: gl.getUniformLocation(this.maskProgram, 'uNoiseScale'),
      uVelocity: gl.getUniformLocation(this.maskProgram, 'uVelocity'),
      uVelocityScale: gl.getUniformLocation(this.maskProgram, 'uVelocityScale'),
    };

    this.compositeUniforms = {
      uTopTexture: gl.getUniformLocation(this.compositeProgram, 'uTopTexture'),
      uBottomTexture: gl.getUniformLocation(this.compositeProgram, 'uBottomTexture'),
      uMaskTexture: gl.getUniformLocation(this.compositeProgram, 'uMaskTexture'),
      uResolution: gl.getUniformLocation(this.compositeProgram, 'uResolution'),
      uMaskTexel: gl.getUniformLocation(this.compositeProgram, 'uMaskTexel'),
      uTopSize: gl.getUniformLocation(this.compositeProgram, 'uTopSize'),
      uBottomSize: gl.getUniformLocation(this.compositeProgram, 'uBottomSize'),
      uFit: gl.getUniformLocation(this.compositeProgram, 'uFit'),
      uTime: gl.getUniformLocation(this.compositeProgram, 'uTime'),
      uThreshold: gl.getUniformLocation(this.compositeProgram, 'uThreshold'),
      uEdgeSoftness: gl.getUniformLocation(this.compositeProgram, 'uEdgeSoftness'),
      uNoiseStrength: gl.getUniformLocation(this.compositeProgram, 'uNoiseStrength'),
      uNoiseScale: gl.getUniformLocation(this.compositeProgram, 'uNoiseScale'),
      uDistortion: gl.getUniformLocation(this.compositeProgram, 'uDistortion'),
    };

    this.topState = createMediaTextureState(gl, [255, 255, 255, 255]);
    this.bottomState = createMediaTextureState(gl, [10, 10, 10, 255]);

    const { maskW, maskH } = this.computeMaskSize(
      this.container.clientWidth || 640,
      this.container.clientHeight || 360,
    );
    this.fboA = createFramebufferTarget(gl, maskW, maskH);
    this.fboB = createFramebufferTarget(gl, maskW, maskH);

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

  private initReducedMotion(): void {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.prefersReducedMotion = this.reducedMotionQuery.matches;
    this.reducedMotionQuery.addEventListener('change', this.onReducedMotionChange);
  }

  private onReducedMotionChange = (e: MediaQueryListEvent): void => {
    this.prefersReducedMotion = e.matches;
  };

  private computeMaskSize(cssW: number, cssH: number): { maskW: number; maskH: number } {
    const safeW = Math.max(1, cssW);
    const safeH = Math.max(1, cssH);
    const maxDim = 640;
    const scale = Math.min(0.65, maxDim / Math.max(safeW, safeH));
    return {
      maskW: Math.max(64, Math.round(safeW * scale)),
      maskH: Math.max(64, Math.round(safeH * scale)),
    };
  }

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
    this.pointerActive = false;
    this.hasPointerMoved = false;
    this.velocity = 0;
  };

  /**
   * Programmatically move the reveal brush using normalized container coordinates.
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
      this.targetPointerX = cx;
      this.targetPointerY = cy;
      this.hasPointerMoved = true;
    } else {
      this.targetPointerX = cx;
      this.targetPointerY = cy;
    }
    this.pointerActive = true;
  }

  /** Deactivate the brush and let the current mask smoothly contract away. */
  public releasePointer(): void {
    this.pointerActive = false;
    this.hasPointerMoved = false;
    this.velocity = 0;
  }

  /** Immediately clear the mask trail. */
  public clear(): void {
    const { gl } = this;
    for (const target of [this.fboA, this.fboB]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.width, target.height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.velocity = 0;
    this.renderComposite(this.elapsedSeconds());
  }

  /** Replace the top (default visible) layer at runtime. */
  public setTopLayer(source: LayerSource): void {
    bindLayerSource(this.gl, this.topState, source, () => {
      if (!this.destroyed) {
        this.renderComposite(this.elapsedSeconds());
      }
    });
  }

  /** Replace the bottom (revealed) layer at runtime. */
  public setBottomLayer(source: LayerSource): void {
    bindLayerSource(this.gl, this.bottomState, source, () => {
      if (!this.destroyed) {
        this.renderComposite(this.elapsedSeconds());
      }
    });
  }

  /** Update effect configuration options live. */
  public updateOptions(partial: Partial<FluidMaskRevealConfig>): void {
    const prevDpr = this.config.dpr;
    const prevInteractive = this.config.interactive;

    this.config = { ...this.config, ...partial };

    if (this.config.interactive !== prevInteractive) {
      if (this.config.interactive) {
        this.attachListeners();
      } else {
        this.detachListeners();
        this.releasePointer();
      }
    }

    if (this.config.dpr !== prevDpr) {
      this.resize();
    }
  }

  /** Recompute canvas and mask FBO sizes from the container element. */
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

    const { maskW, maskH } = this.computeMaskSize(cssW, cssH);
    if (
      Math.abs(this.fboA.width - maskW) > 16 ||
      Math.abs(this.fboA.height - maskH) > 16
    ) {
      deleteFramebufferTarget(this.gl, this.fboA);
      deleteFramebufferTarget(this.gl, this.fboB);
      this.fboA = createFramebufferTarget(this.gl, maskW, maskH);
      this.fboB = createFramebufferTarget(this.gl, maskW, maskH);
    }

    this.renderComposite(this.elapsedSeconds());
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
    deleteFramebufferTarget(gl, this.fboA);
    deleteFramebufferTarget(gl, this.fboB);
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteProgram(this.maskProgram);
    gl.deleteProgram(this.compositeProgram);

    this.canvas.remove();
  }

  private elapsedSeconds(): number {
    return (performance.now() - this.startTime) * 0.001;
  }

  private startLoop(): void {
    if (this.rafId !== null || this.destroyed || this.paused) return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    if (this.destroyed || this.paused) {
      this.rafId = null;
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) * 0.001));
    this.lastFrameTime = now;

    const elapsed = (now - this.startTime) * 0.001;
    const reduced =
      this.config.reducedMotion === 'respect' && this.prefersReducedMotion;

    // Upload dynamic media textures (videos / animated canvases).
    if (this.topState.dynamic) {
      uploadElementToTexture(this.gl, this.topState);
    }
    if (this.bottomState.dynamic) {
      uploadElementToTexture(this.gl, this.bottomState);
    }

    // Smooth pointer interpolation so strokes glide fluidly.
    this.prevPointerX = this.pointerX;
    this.prevPointerY = this.pointerY;

    const follow = reduced ? 1 : 1 - Math.exp(-dt * 26);
    this.pointerX += (this.targetPointerX - this.pointerX) * follow;
    this.pointerY += (this.targetPointerY - this.pointerY) * follow;

    const dx = this.pointerX - this.prevPointerX;
    const dy = this.pointerY - this.prevPointerY;
    const instantSpeed = Math.hypot(dx, dy) / dt;
    this.velocity += (instantSpeed - this.velocity) * Math.min(1, dt * 12);

    this.updateMaskPass(elapsed, dt, reduced);
    this.renderComposite(reduced ? 0 : elapsed);

    this.rafId = requestAnimationFrame(this.tick);
  };

  private updateMaskPass(elapsed: number, dt: number, reduced: boolean): void {
    const { gl } = this;

    // Frame-rate independent decay normalized to 60fps.
    const decayRate = reduced ? Math.min(this.config.decay, 0.88) : this.config.decay;
    const frameDecay = Math.pow(Math.max(0.01, Math.min(0.999, decayRate)), dt * 60);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboB.fbo);
    gl.viewport(0, 0, this.fboB.width, this.fboB.height);
    gl.useProgram(this.maskProgram);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(this.maskPosLoc);
    gl.vertexAttribPointer(this.maskPosLoc, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboA.texture);
    gl.uniform1i(this.maskUniforms.uPrevMask, 0);

    gl.uniform2f(this.maskUniforms.uPointer, this.pointerX, this.pointerY);
    gl.uniform2f(this.maskUniforms.uPrevPointer, this.prevPointerX, this.prevPointerY);
    gl.uniform1f(this.maskUniforms.uAspect, this.width / Math.max(1, this.height));
    gl.uniform1f(this.maskUniforms.uRadius, this.config.radius);
    gl.uniform1f(this.maskUniforms.uDecay, frameDecay);
    gl.uniform1f(this.maskUniforms.uTime, reduced ? 0 : elapsed);
    gl.uniform1f(this.maskUniforms.uActive, this.pointerActive ? 1.0 : 0.0);
    gl.uniform1f(
      this.maskUniforms.uNoiseStrength,
      reduced ? 0.12 : this.config.noiseStrength,
    );
    gl.uniform1f(this.maskUniforms.uNoiseScale, this.config.noiseScale);
    gl.uniform1f(this.maskUniforms.uVelocity, this.velocity);
    gl.uniform1f(this.maskUniforms.uVelocityScale, this.config.velocityScale);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Ping-pong swap.
    const tmp = this.fboA;
    this.fboA = this.fboB;
    this.fboB = tmp;
  }

  private renderComposite(elapsed: number): void {
    const { gl } = this;
    const reduced =
      this.config.reducedMotion === 'respect' && this.prefersReducedMotion;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.compositeProgram);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(this.compositePosLoc);
    gl.vertexAttribPointer(this.compositePosLoc, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.topState.texture);
    gl.uniform1i(this.compositeUniforms.uTopTexture, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bottomState.texture);
    gl.uniform1i(this.compositeUniforms.uBottomTexture, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.fboA.texture);
    gl.uniform1i(this.compositeUniforms.uMaskTexture, 2);

    gl.uniform2f(this.compositeUniforms.uResolution, this.width, this.height);
    gl.uniform2f(
      this.compositeUniforms.uMaskTexel,
      1 / Math.max(1, this.fboA.width),
      1 / Math.max(1, this.fboA.height),
    );
    gl.uniform2f(this.compositeUniforms.uTopSize, this.topState.width, this.topState.height);
    gl.uniform2f(
      this.compositeUniforms.uBottomSize,
      this.bottomState.width,
      this.bottomState.height,
    );
    gl.uniform1i(this.compositeUniforms.uFit, this.config.fit === 'contain' ? 1 : 0);
    gl.uniform1f(this.compositeUniforms.uTime, elapsed);
    gl.uniform1f(this.compositeUniforms.uThreshold, this.config.threshold);
    gl.uniform1f(this.compositeUniforms.uEdgeSoftness, this.config.edgeSoftness);
    gl.uniform1f(
      this.compositeUniforms.uNoiseStrength,
      reduced ? 0.1 : this.config.noiseStrength,
    );
    gl.uniform1f(this.compositeUniforms.uNoiseScale, this.config.noiseScale);
    gl.uniform1f(
      this.compositeUniforms.uDistortion,
      reduced ? 0 : this.config.distortion,
    );

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
