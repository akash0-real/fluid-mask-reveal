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
  /** Bottom (revealed on hover/brush) layer: image/video element, canvas, or URL string. */
  bottomLayer: LayerSource;
  /** Normalized brush radius relative to the viewport min dimension. Default: `0.11`. */
  radius?: number;
  /** Per-frame mask decay factor (0–1, higher = longer trail). Default: `0.955`. */
  decay?: number;
  /** Strength of organic FBM noise perturbing the brush edge. Default: `0.38`. */
  noiseStrength?: number;
  /** Spatial frequency of the organic edge noise. Default: `4.5`. */
  noiseScale?: number;
  /** Softness (feather width) of the organic reveal cutoff. Default: `0.025`. */
  edgeSoftness?: number;
  /** Mask threshold where the organic cutout snaps in (0–1). Default: `0.28`. */
  threshold?: number;
  /** How much pointer velocity widens the brush stroke. Default: `1.35`. */
  velocityScale?: number;
  /** Subtle liquid refraction displacement on the revealed layer edge. Default: `0.008`. */
  distortion?: number;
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
  /** Letter spacing in pixels (scaled relative to font size). Default: `-0.045`. */
  letterSpacingRatio?: number;
  /** Optional subtle vertical stagger per glyph (fraction of font size). Default: `0.025`. */
  stagger?: number;
  /** Optional uppercase transform. Default: `false`. */
  uppercase?: boolean;
}
