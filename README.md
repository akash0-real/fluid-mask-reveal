# fluid-mask-reveal

[![CI](https://github.com/akash0-real/fluid-mask-reveal/actions/workflows/ci.yml/badge.svg)](https://github.com/akash0-real/fluid-mask-reveal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](./LICENSE)

Plug-and-play **zero-dependency WebGL** cursor mask-reveal effect. Move your cursor to paint an organic, fading fluid trail that reveals video, images, or animated canvas layers underneath.

## Features

- **Zero runtime dependencies** — pure WebGL2 (with WebGL1 fallback) and TypeScript (~8 kB gzipped).
- **Ping-pong FBO trail** — continuous capsule SDF strokes so fast pointer movement never breaks into dots, with animated FBM edge drift and smooth contraction back to zero.
- **Crisp organic cutout** — thresholded liquid boundary with subtle refractive UV distortion along the reveal edge.
- **Any media layer** — accepts image URLs, video URLs (`.mp4`, `.webm`, `.mov`, `.ogg`), `HTMLImageElement`, `HTMLVideoElement`, or live `HTMLCanvasElement`.
- **Responsive & accessible** — handles `ResizeObserver`, DPR capping, pointer/touch input, `prefers-reduced-motion`, and full resource cleanup via `destroy()`.

## Quick Start

### Install

```bash
npm install fluid-mask-reveal
```

### Vanilla JS / TypeScript

```ts
import { FluidMaskReveal } from 'fluid-mask-reveal';

const reveal = new FluidMaskReveal({
  container: document.querySelector('#hero')!,
  topLayer: '/images/wordmark.png',
  bottomLayer: '/videos/sculptural-3d.mp4',
  radius: 0.12,
  decay: 0.955,
  noiseStrength: 0.42,
  edgeSoftness: 0.022,
  distortion: 0.008,
});

// Later, when unmounting:
reveal.destroy();
```

### Built-in Wordmark Helper

```ts
import { FluidMaskReveal, createTextLayerCanvas } from 'fluid-mask-reveal';

const topCanvas = createTextLayerCanvas({
  text: "FLUID'",
  backgroundColor: '#ffffff',
  textColor: '#050505',
  stagger: 0.04,
});

new FluidMaskReveal({
  container: document.querySelector('#hero')!,
  topLayer: topCanvas,
  bottomLayer: '/videos/reveal.mp4',
});
```

### React / Next.js

```tsx
import { useEffect, useRef } from 'react';
import { FluidMaskReveal } from 'fluid-mask-reveal';

export function HeroReveal() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    const fx = new FluidMaskReveal({
      container: ref.current,
      topLayer: '/top.png',
      bottomLayer: '/bottom.mp4',
    });
    return () => fx.destroy();
  }, []);

  return <div ref={ref} style={{ width: '100%', height: '100vh' }} />;
}
```

### CDN (UMD)

```html
<script src="https://unpkg.com/fluid-mask-reveal/dist/fluid-mask-reveal.umd.js"></script>
<script>
  new FluidMaskReveal.FluidMaskReveal({
    container: document.getElementById('hero'),
    topLayer: '/top.png',
    bottomLayer: '/bottom.mp4',
  });
</script>
```

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `container` | `HTMLElement` | required | Element where the WebGL canvas is mounted. |
| `topLayer` | `LayerSource` | required | Default visible layer (`img`, `video`, `canvas`, or URL). |
| `bottomLayer` | `LayerSource` | required | Layer revealed beneath the fluid brush trail. |
| `radius` | `number` | `0.11` | Brush radius normalized to the viewport min dimension. |
| `decay` | `number` | `0.955` | Trail persistence per frame (0–1, higher lasts longer). |
| `noiseStrength` | `number` | `0.38` | Strength of organic FBM edge perturbation. |
| `noiseScale` | `number` | `4.5` | Spatial frequency of organic noise. |
| `edgeSoftness` | `number` | `0.025` | Feather width of the organic reveal cutoff. |
| `threshold` | `number` | `0.28` | FBO threshold where the reveal cutout engages. |
| `velocityScale` | `number` | `1.35` | How much pointer speed expands brush radius. |
| `distortion` | `number` | `0.008` | Subtle edge refraction on the revealed layer. |
| `fit` | `'cover' \| 'contain'` | `'cover'` | Aspect-ratio fitting mode for both layers. |
| `dpr` | `number` | `min(devicePixelRatio, 2)` | Max pixel ratio for the WebGL canvas. |
| `interactive` | `boolean` | `true` | Automatically bind pointer and touch events. |
| `reducedMotion` | `'respect' \| 'ignore'` | `'respect'` | Honor `prefers-reduced-motion: reduce`. |

## Methods

| Method | Description |
| --- | --- |
| `updateOptions(partial)` | Update any effect parameter live without rebuilding WebGL state. |
| `setTopLayer(source)` | Swap the top layer at runtime. |
| `setBottomLayer(source)` | Swap the bottom layer at runtime. |
| `setPointer(x, y)` | Drive the brush programmatically (`0–1` normalized, bottom-left origin). |
| `releasePointer()` | Stop painting and let the trail fade smoothly away. |
| `clear()` | Immediately wipe the mask trail. |
| `resize()` | Manually recompute canvas and FBO sizes. |
| `pause()` / `resume()` | Pause or resume the `requestAnimationFrame` loop. |
| `getCanvas()` | Return the underlying `HTMLCanvasElement`. |
| `destroy()` | Clean up all WebGL buffers, textures, listeners, observers, and DOM nodes. |

## Local Development

```bash
npm install
npm run dev          # Launch interactive demo
npm run typecheck    # Strict TypeScript check
npm run build        # Build ESM, UMD, and .d.ts into dist/
npm run build:demo   # Build static demo into dist-demo/
```

## License

[MIT](./LICENSE) © Akash Bisht
