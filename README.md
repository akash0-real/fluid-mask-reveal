# fluid-mask-reveal

[![CI](https://github.com/akash0-real/fluid-mask-reveal/actions/workflows/ci.yml/badge.svg)](https://github.com/akash0-real/fluid-mask-reveal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](./LICENSE)

Plug-and-play **zero-dependency WebGL** cursor mask-reveal powered by a real **2D incompressible Navier-Stokes fluid simulation**. Move your cursor to inject velocity and dye that billow, curl, and contract with razor-crisp liquid edges — revealing video, images, or animated canvas layers underneath.

## Features

- **Real Eulerian fluid physics** — GPU ping-pong solver implementing Gaussian velocity/dye splats, curl & vorticity confinement, semi-Lagrangian advection (`bilerp`), divergence, Jacobi pressure projection (20 iterations), and gradient subtraction.
- **Zero runtime dependencies** — pure WebGL2 (with WebGL1 fallback) and TypeScript.
- **Razor-crisp liquid mask** — thresholds advected dye directly (`smoothstep(threshold, threshold + edgeWidth, dye * revealSize)`) so the organic billowing silhouette comes purely from real fluid dynamics rather than artificial static noise.
- **Any media layer** — accepts image URLs, video URLs (`.mp4`, `.webm`, `.mov`, `.ogg`), `HTMLImageElement`, `HTMLVideoElement`, or live `HTMLCanvasElement`.
- **Responsive & accessible** — handles `ResizeObserver`, DPR capping, pointer/touch input, `prefers-reduced-motion`, and full GPU resource cleanup via `destroy()`.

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
  splatRadius: 0.00015,
  splatForce: 5900,
  dyeDissipation: 0.988,
  curlStrength: 0,
  edgeWidth: 0.01,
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
| `bottomLayer` | `LayerSource` | required | Layer revealed beneath the fluid dye mask. |
| `simResolution` | `number` | `256` | Resolution of the shorter side of the velocity/pressure grid. |
| `dyeResolution` | `number` | `512` | Resolution of the shorter side of the dye mask grid. |
| `velocityDissipation` | `number` | `0.962` | Per-frame velocity damping (0–1, higher = longer momentum). |
| `dyeDissipation` | `number` | `0.988` | Per-frame dye persistence (0–1, higher = slower contraction). |
| `pressureIterations` | `number` | `20` | Jacobi iterations used to enforce incompressibility. |
| `curlStrength` | `number` | `0` | Vorticity confinement (`0` = smooth billows, higher = swirly curls). |
| `splatRadius` | `number` | `0.00015` | Gaussian splat variance controlling brush width. |
| `splatForce` | `number` | `5900` | Pointer delta multiplier driving velocity injection. |
| `revealSize` | `number` | `3.9` | Multiplier applied to raw dye before thresholding. |
| `threshold` | `number` | `0.5` | Dye threshold where the reveal mask engages. |
| `edgeWidth` | `number` | `0.01` | Feather width of the liquid boundary. |
| `fit` | `'cover' \| 'contain'` | `'cover'` | Aspect-ratio fitting mode for both layers. |
| `dpr` | `number` | `min(devicePixelRatio, 2)` | Max pixel ratio for the WebGL canvas. |
| `interactive` | `boolean` | `true` | Automatically bind pointer and touch events. |
| `reducedMotion` | `'respect' \| 'ignore'` | `'respect'` | Honor `prefers-reduced-motion: reduce`. |

## Methods

| Method | Description |
| --- | --- |
| `updateOptions(partial)` | Update any simulation or compositing parameter live. |
| `setTopLayer(source)` | Swap the top layer at runtime. |
| `setBottomLayer(source)` | Swap the bottom layer at runtime. |
| `setPointer(x, y)` | Inject pointer motion programmatically (`0–1` normalized, bottom-left origin). |
| `releasePointer()` | Reset pointer tracking so the next move starts cleanly. |
| `clear()` | Immediately wipe all velocity, pressure, and dye buffers. |
| `resize()` | Manually recompute canvas and simulation buffer sizes. |
| `pause()` / `resume()` | Pause or resume the `requestAnimationFrame` loop. |
| `getCanvas()` | Return the underlying `HTMLCanvasElement`. |
| `destroy()` | Clean up all WebGL resources, listeners, observers, and DOM nodes. |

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
