import type { TextLayerOptions } from './types';

export { FluidMaskReveal } from './FluidMaskReveal';
export type {
  FitMode,
  FluidMaskRevealConfig,
  FluidMaskRevealOptions,
  LayerSource,
  TextLayerOptions,
} from './types';

/**
 * Helper utility to generate a crisp, high-DPI typography canvas layer
 * ready to pass into `topLayer` or `bottomLayer`.
 */
export function createTextLayerCanvas(options: TextLayerOptions): HTMLCanvasElement {
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = options.backgroundColor ?? '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const label = options.uppercase ? options.text.toUpperCase() : options.text;
  const fontSize = Math.round(width * (options.fontSizeRatio ?? 0.21));
  const fontWeight = options.fontWeight ?? 900;
  const fontFamily =
    options.fontFamily ?? '"Inter", "Helvetica Neue", Arial, sans-serif';
  const letterSpacing = fontSize * (options.letterSpacingRatio ?? -0.045);
  const stagger = options.stagger ?? 0.025;

  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.fillStyle = options.textColor ?? '#0a0a0a';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const chars = Array.from(label);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((sum, w) => sum + w, 0) +
    letterSpacing * Math.max(0, chars.length - 1);

  let cursorX = (width - totalWidth) / 2;
  const centerY = height / 2;

  chars.forEach((ch, idx) => {
    const yOffset = ((idx % 2 === 0 ? -1 : 1) * fontSize * stagger) / 2;
    ctx.fillText(ch, cursorX, centerY + yOffset);
    cursorX += widths[idx] + letterSpacing;
  });

  return canvas;
}
