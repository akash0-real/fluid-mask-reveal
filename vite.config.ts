import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'FluidMaskReveal',
      formats: ['es', 'umd'],
      fileName: (format) => `fluid-mask-reveal.${format}.js`,
    },
    sourcemap: true,
    emptyOutDir: true,
  },
});
