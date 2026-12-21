<div align="center">

# fluid-mask-reveal

**Plug-and-play, zero-dependency WebGL cursor mask-reveal powered by a real 2D Navier-Stokes fluid simulation.**

Move your cursor to splash an organic, billowing liquid trail that peels back the top layer to reveal video, images, or live canvas artwork underneath.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0a0a0a?style=flat-square)](https://akash0-real.github.io/fluid-mask-reveal/)
[![CI](https://github.com/akash0-real/fluid-mask-reveal/actions/workflows/ci.yml/badge.svg)](https://github.com/akash0-real/fluid-mask-reveal/actions/workflows/ci.yml)
[![Bundle Size](https://img.shields.io/badge/gzip-~8.8%20kB-0e8a16?style=flat-square)](./package.json)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-blue?style=flat-square)](./package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-black?style=flat-square)](./LICENSE)

<br />

<a href="https://akash0-real.github.io/fluid-mask-reveal/">
  <img src="./assets/demo.gif" alt="fluid-mask-reveal interactive WebGL cursor mask demo" width="100%" />
</a>

*[Try the interactive demo →](https://akash0-real.github.io/fluid-mask-reveal/) · [Watch HD recording (MP4)](./assets/demo.mp4)*

</div>

---

## Why `fluid-mask-reveal`?

Most cursor reveal effects draw a simple circle or noise-wobbled eraser. **`fluid-mask-reveal`** runs a real GPU **2D incompressible Navier-Stokes Eulerian fluid solver** (`velocity`, `pressure`, `divergence`, `curl`, and `dye` ping-pong framebuffers) in pure WebGL — with **zero runtime dependencies** (~8.8 kB gzipped).

- **Authentic fluid physics** — cursor flicks inject velocity and dye that splash, billow, shear into droplets, and smoothly contract back to zero.
- **Razor-crisp liquid cutout** — thresholds the advected dye field (`smoothstep(threshold, threshold + edgeWidth, dye * revealSize)`) so the organic silhouette comes purely from fluid dynamics.
- **Any media in either layer** — drop in image URLs, looping videos (`.mp4`, `.webm`, `.mov`, `.ogg`), `HTMLImageElement`, `HTMLVideoElement`, or live animated `HTMLCanvasElement`s.
- **Framework-agnostic & production-ready** — WebGL2 with automatic WebGL1 fallback, `ResizeObserver`, DPR capping, pointer/touch support, `prefers-reduced-motion` handling, and complete GPU cleanup via `destroy()`.

---

## How It Works

```text
Pointer move ──▶ Gaussian Velocity & Dye Splat
                        │
                        ▼
       Curl & Vorticity Confinement (optional)
                        │
                        ▼
     Semi-Lagrangian Advection (velocity + dye)
                        │
                        ▼
   Divergence ──▶ 20× Jacobi Pressure Projection ──▶ Gradient Subtract
                        │
                        ▼
   Composite Pass: mix(topLayer, bottomLayer, smoothstep(dye * revealSize))
```

1. **You supply two layers**: `topLayer` (what visitors see by default, e.g. crisp typography or a static image) and `bottomLayer` (what is revealed inside the fluid splash, e.g. a 3D video or artwork).
2. **The GPU simulates the fluid**: moving the pointer injects momentum into a signed half-float velocity grid and paints dye into a higher-resolution mask grid.
3. **The composite shader blends them**: wherever `dye * revealSize` crosses `threshold`, the bottom layer shines through with a clean liquid edge.

---

## Quick Start

### 1. Install

Install directly from GitHub (builds `dist/` automatically via `prepare`):

```bash
npm install github:akash0-real/fluid-mask-reveal
```

Or pin a specific release tag:

```bash
npm install github:akash0-real/fluid-mask-reveal#v0.1.0
```

### 2. Vanilla JS / TypeScript

```ts
import { FluidMaskReveal } from 'fluid-mask-reveal';

const reveal = new FluidMaskReveal({
  container: document.querySelector('#hero')!,
  topLayer: '/images/wordmark.png',
  bottomLayer: '/videos/sculptural-3d.mp4',
});

// Clean up WebGL resources when done:
// reveal.destroy();
```

### 3. React / Next.js

```tsx
import { useEffect, useRef } from 'react';
import { FluidMaskReveal } from 'fluid-mask-reveal';

export function HeroReveal() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const fx = new FluidMaskReveal({
      container: containerRef.current,
      topLayer: '/images/top.png',
      bottomLayer: '/videos/reveal.mp4',
      splatForce: 5900,
      dyeDissipation: 0.988,
    });

    return () => fx.destroy();
  }, []);

  return <div ref={containerRef} style={{ width: '100%', height: '100vh' }} />;
}
```

### 4. Plain HTML / CDN / Webflow (ESM)

```html
<div id="hero" style="width: 100vw; height: 100vh;"></div>

<script type="module">
  import { FluidMaskReveal } from 'https://esm.sh/gh/akash0-real/fluid-mask-reveal';

  new FluidMaskReveal({
    container: document.getElementById('hero'),
    topLayer: '/images/top.png',
    bottomLayer: '/videos/reveal.mp4',
  });
</script>
```

### 5. Built-in Typography Wordmark Helper

Don't have a top image yet? Generate a crisp high-DPI wordmark canvas in one call:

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

---

## Tuning Recipes

| Look | Recommended Overrides |
| --- | --- |
| **Crisp editorial splash** *(default)* | `splatRadius: 0.00015`, `splatForce: 5900`, `curlStrength: 0`, `edgeWidth: 0.01` |
| **Swirly ink / smoke curls** | `curlStrength: 18`, `dyeDissipation: 0.992`, `edgeWidth: 0.06` |
| **Soft dreamy veil** | `splatRadius: 0.0004`, `splatForce: 3200`, `edgeWidth: 0.16` |
| **Snappy fast-fading trail** | `dyeDissipation: 0.96`, `velocityDissipation: 0.93` |

---

## API Reference

### Options (`FluidMaskRevealOptions`)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `container` | `HTMLElement` | **required** | Element where the WebGL `<canvas>` is mounted. |
| `topLayer` | `LayerSource` | **required** | Default visible layer (`img`, `video`, `canvas`, or URL). |
| `bottomLayer` | `LayerSource` | **required** | Layer revealed beneath the fluid dye mask. |
| `simResolution` | `number` | `256` | Shorter-side resolution of the velocity/pressure grid. |
| `dyeResolution` | `number` | `512` | Shorter-side resolution of the dye mask grid. |
| `velocityDissipation` | `number` | `0.962` | Per-frame velocity damping (`0`–`1`; higher = longer momentum). |
| `dyeDissipation` | `number` | `0.988` | Per-frame dye persistence (`0`–`1`; higher = slower fade). |
| `pressureIterations` | `number` | `20` | Jacobi iterations enforcing incompressible fluid flow. |
| `curlStrength` | `number` | `0` | Vorticity confinement (`0` = smooth billows, higher = swirls). |
| `splatRadius` | `number` | `0.00015` | Gaussian splat variance controlling initial splash width. |
| `splatForce` | `number` | `5900` | Pointer delta multiplier driving velocity injection. |
| `revealSize` | `number` | `3.9` | Multiplier applied to raw dye before thresholding. |
| `threshold` | `number` | `0.5` | Dye threshold where the reveal mask engages. |
| `edgeWidth` | `number` | `0.01` | Feather width of the liquid cutout (`0.01` = razor-crisp). |
| `fit` | `'cover' \| 'contain'` | `'cover'` | Aspect-ratio fitting mode for both layers. |
| `dpr` | `number` | `min(devicePixelRatio, 2)` | Max pixel ratio for the WebGL canvas. |
| `interactive` | `boolean` | `true` | Automatically bind pointer and touch events on `container`. |
| `reducedMotion` | `'respect' \| 'ignore'` | `'respect'` | Honor `prefers-reduced-motion: reduce`. |

### Instance Methods

| Method | Description |
| --- | --- |
| `updateOptions(partial)` | Update any simulation or compositing parameter live. |
| `setTopLayer(source)` | Swap the top layer at runtime. |
| `setBottomLayer(source)` | Swap the bottom layer at runtime. |
| `setPointer(x, y)` | Drive the fluid programmatically (`0`–`1` normalized, bottom-left origin). |
| `releasePointer()` | Reset pointer tracking so the next move starts cleanly. |
| `clear()` | Immediately wipe all velocity, pressure, and dye buffers. |
| `resize()` | Manually recompute canvas and simulation buffer sizes. |
| `pause()` / `resume()` | Pause or resume the `requestAnimationFrame` loop. |
| `getCanvas()` | Return the underlying `HTMLCanvasElement`. |
| `destroy()` | Clean up all WebGL buffers, textures, programs, listeners, and DOM nodes. |

---

## Local Development

```bash
git clone https://github.com/akash0-real/fluid-mask-reveal.git
cd fluid-mask-reveal
npm install
npm run dev          # Launch interactive playground on http://localhost:5173
npm run typecheck    # Strict TypeScript check
npm run build        # Build ESM, UMD, and .d.ts into dist/
npm run build:demo   # Build static demo into dist-demo/
```

## Contributing

PRs are welcome! Please use [Conventional Commits](https://www.conventionalcommits.org/) in your PR title (e.g. `feat: ...`, `fix: ...`, `docs: ...`) — CI automatically validates titles, applies labels, and drives SemVer releases via `release-please`.

## License

[MIT](./LICENSE) © Akash Bisht
