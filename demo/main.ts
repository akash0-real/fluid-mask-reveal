import { FluidMaskReveal } from '../src';
import {
  DEMO_WORDMARK,
  IridescentFluidRenderer,
  SculpturalRevealRenderer,
  createWordmarkCanvas,
  type ProceduralRenderer,
} from './procedural-layers';

type PresetName = 'sculptural' | 'iridescent';

const DEFAULTS = {
  splatRadius: 0.00015,
  splatForce: 5900,
  dyeDissipation: 0.988,
  curlStrength: 0,
  edgeWidth: 0.01,
};

const mount = document.getElementById('canvas-mount')!;
const toggleBtn = document.getElementById('controls-toggle') as HTMLButtonElement;
const panel = document.getElementById('controls-panel') as HTMLElement;
const resetBtn = document.getElementById('reset-btn') as HTMLButtonElement;
const copyBtn = document.getElementById('copy-config-btn') as HTMLButtonElement;
const presetBtns = Array.from(
  document.querySelectorAll<HTMLButtonElement>('.seg-btn[data-preset]'),
);
const uploadTop = document.getElementById('upload-top') as HTMLInputElement;
const uploadBottom = document.getElementById('upload-bottom') as HTMLInputElement;

const topWordmark = createWordmarkCanvas(DEMO_WORDMARK);
const sculptural = new SculpturalRevealRenderer(DEMO_WORDMARK);
const iridescent = new IridescentFluidRenderer();

const renderers: Record<PresetName, ProceduralRenderer> = {
  sculptural,
  iridescent,
};

let activePreset: PresetName = 'sculptural';
let usingCustomBottom = false;
let currentOptions = { ...DEFAULTS };
const activeObjectUrls: string[] = [];

const reveal = new FluidMaskReveal({
  container: mount,
  topLayer: topWordmark,
  bottomLayer: sculptural.canvas,
  ...currentOptions,
  simResolution: 256,
  dyeResolution: 512,
  velocityDissipation: 0.962,
  pressureIterations: 20,
  revealSize: 3.9,
  threshold: 0.5,
  fit: 'cover',
});

// Animate the active procedural bottom layer at display refresh rate.
const animStart = performance.now();
let animRaf = 0;

function tickProcedural(now: number): void {
  const t = (now - animStart) * 0.001 + 0.8;
  if (!usingCustomBottom) {
    renderers[activePreset].render(t);
  }
  animRaf = requestAnimationFrame(tickProcedural);
}
animRaf = requestAnimationFrame(tickProcedural);

// Collapsible Controls panel toggle.
toggleBtn.addEventListener('click', () => {
  const isOpen = toggleBtn.getAttribute('aria-expanded') === 'true';
  toggleBtn.setAttribute('aria-expanded', String(!isOpen));
  panel.hidden = isOpen;
});

// Close panel when pressing Escape.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && toggleBtn.getAttribute('aria-expanded') === 'true') {
    toggleBtn.setAttribute('aria-expanded', 'false');
    panel.hidden = true;
    toggleBtn.focus();
  }
});

// Preset switcher.
presetBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = btn.dataset.preset as PresetName;
    if (!preset) return;
    activePreset = preset;
    usingCustomBottom = false;

    presetBtns.forEach((b) =>
      b.classList.toggle('is-active', b.dataset.preset === preset),
    );
    reveal.setBottomLayer(renderers[preset].canvas);
  });
});

// Slider bindings.
const sliderKeys = [
  'splatRadius',
  'splatForce',
  'dyeDissipation',
  'curlStrength',
  'edgeWidth',
] as const;

function formatValue(key: (typeof sliderKeys)[number], value: number): string {
  switch (key) {
    case 'splatRadius':
      return value.toFixed(5);
    case 'splatForce':
    case 'curlStrength':
      return String(Math.round(value));
    case 'dyeDissipation':
    case 'edgeWidth':
      return value.toFixed(3);
  }
}

function syncSliders(): void {
  for (const key of sliderKeys) {
    const input = document.getElementById(`ctrl-${key}`) as HTMLInputElement;
    const output = document.getElementById(`val-${key}`) as HTMLOutputElement;
    input.value = String(currentOptions[key]);
    output.textContent = formatValue(key, currentOptions[key]);
  }
}

sliderKeys.forEach((key) => {
  const input = document.getElementById(`ctrl-${key}`) as HTMLInputElement;
  const output = document.getElementById(`val-${key}`) as HTMLOutputElement;
  input.addEventListener('input', () => {
    const value = Number(input.value);
    currentOptions = { ...currentOptions, [key]: value };
    output.textContent = formatValue(key, value);
    reveal.updateOptions({ [key]: value });
  });
});

syncSliders();

// Reset button.
resetBtn.addEventListener('click', () => {
  currentOptions = { ...DEFAULTS };
  usingCustomBottom = false;
  activePreset = 'sculptural';
  presetBtns.forEach((b) =>
    b.classList.toggle('is-active', b.dataset.preset === 'sculptural'),
  );
  syncSliders();
  reveal.updateOptions(currentOptions);
  reveal.setTopLayer(topWordmark);
  reveal.setBottomLayer(sculptural.canvas);
});

// Custom file uploads (images or videos).
function createMediaSourceFromFile(file: File): HTMLImageElement | HTMLVideoElement {
  const url = URL.createObjectURL(file);
  activeObjectUrls.push(url);

  if (file.type.startsWith('video/')) {
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.autoplay = true;
    video.play().catch(() => {});
    return video;
  }

  const img = new Image();
  img.src = url;
  return img;
}

uploadTop.addEventListener('change', () => {
  const file = uploadTop.files?.[0];
  if (!file) return;
  reveal.setTopLayer(createMediaSourceFromFile(file));
});

uploadBottom.addEventListener('change', () => {
  const file = uploadBottom.files?.[0];
  if (!file) return;
  usingCustomBottom = true;
  presetBtns.forEach((b) => b.classList.remove('is-active'));
  reveal.setBottomLayer(createMediaSourceFromFile(file));
});

// Copy Config snippet.
copyBtn.addEventListener('click', async () => {
  const snippet = `import { FluidMaskReveal } from 'fluid-mask-reveal';

const reveal = new FluidMaskReveal({
  container: document.querySelector('#hero'),
  topLayer: '/path/to/top.png',
  bottomLayer: '/path/to/reveal.mp4',
  splatRadius: ${currentOptions.splatRadius},
  splatForce: ${currentOptions.splatForce},
  dyeDissipation: ${currentOptions.dyeDissipation},
  curlStrength: ${currentOptions.curlStrength},
  edgeWidth: ${currentOptions.edgeWidth},
});`;

  try {
    await navigator.clipboard.writeText(snippet);
    copyBtn.textContent = 'Copied!';
    setTimeout(() => {
      copyBtn.textContent = 'Copy Config';
    }, 1600);
  } catch {
    copyBtn.textContent = 'Clipboard blocked';
    setTimeout(() => {
      copyBtn.textContent = 'Copy Config';
    }, 1600);
  }
});

// Cleanup on unload.
window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(animRaf);
  reveal.destroy();
  sculptural.destroy();
  iridescent.destroy();
  activeObjectUrls.forEach((url) => URL.revokeObjectURL(url));
});
