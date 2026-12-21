export type LayerSource =
  | HTMLImageElement
  | HTMLVideoElement
  | HTMLCanvasElement
  | string;

export type FitMode = 'cover' | 'contain';

export interface FluidMaskRevealOptions {
  /** Container element where the WebGL canvas will be mounted. */
  container: HTMLElement;
  /** Top (default visible) layer: image/video element, canvas, or URL string. */
  topLayer: LayerSource;
  /** Bottom (revealed by fluid dye) layer: image/video element, canvas, or URL string. */
  bottomLayer: LayerSource;
  /** Resolution of the shorter side of the velocity/pressure grid. Default: `256`. */
  simResolution?: number;
  /** Resolution of the shorter side of the dye mask grid. Default: `512`. */
  dyeResolution?: number;
  /** Per-frame velocity damping (0–1, higher = longer momentum). Default: `0.962`. */
  velocityDissipation?: number;
  /** Per-frame dye persistence (0–1, higher = slower contraction/fade). Default: `0.988`. */
  dyeDissipation?: number;
  /** Number of Jacobi pressure projection iterations per frame. Default: `20`. */
  pressureIterations?: number;
  /** Vorticity confinement strength (`0` = pure smooth billows, higher = swirly curls). Default: `0`. */
  curlStrength?: number;
  /** Gaussian splat variance controlling brush width. Default: `0.00015`. */
  splatRadius?: number;
  /** Pointer delta multiplier driving fluid velocity injection. Default: `5900`. */
  splatForce?: number;
  /** Multiplier applied to raw dye before thresholding. Default: `3.9`. */
  revealSize?: number;
  /** Dye threshold where the reveal mask snaps in. Default: `0.5`. */
  threshold?: number;
  /** Feather width of the reveal boundary (`0.01` = razor-crisp liquid edge). Default: `0.01`. */
  edgeWidth?: number;
  /** Object-fit strategy for both layers. Default: `'cover'`. */
  fit?: FitMode;
  /** Maximum device pixel ratio for the composite canvas. Default: `Math.min(devicePixelRatio, 2)`. */
  dpr?: number;
  /** Automatically attach pointer and touch listeners to the container. Default: `true`. */
  interactive?: boolean;
  /** Honor `prefers-reduced-motion: reduce`. Default: `'respect'`. */
  reducedMotion?: 'respect' | 'ignore';
}

export type FluidMaskRevealConfig = Omit<
  FluidMaskRevealOptions,
  'container' | 'topLayer' | 'bottomLayer'
>;

export interface TextLayerOptions {
  /** Text string to render. */
  text: string;
  /** Canvas width in pixels. Default: `1920`. */
  width?: number;
  /** Canvas height in pixels. Default: `1080`. */
  height?: number;
  /** Background CSS color. Default: `'#ffffff'`. */
  backgroundColor?: string;
  /** Text fill CSS color. Default: `'#0a0a0a'`. */
  textColor?: string;
  /** CSS font family. Default: `'"Inter", "Helvetica Neue", Arial, sans-serif'`. */
  fontFamily?: string;
  /** Font weight. Default: `900`. */
  fontWeight?: number | string;
  /** Relative font size factor based on canvas width. Default: `0.21`. */
  fontSizeRatio?: number;
  /** Letter spacing relative to font size. Default: `-0.045`. */
  letterSpacingRatio?: number;
  /** Subtle vertical stagger per glyph (fraction of font size). Default: `0.025`. */
  stagger?: number;
  /** Optional uppercase transform. Default: `false`. */
  uppercase?: boolean;
}
