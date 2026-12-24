import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

export default defineConfig({
  plugins: [dts({ include: ['src'], exclude: ['**/__tests__/**'], rollupTypes: true })],
  build: {
    lib: { entry: ['src/index.ts', 'src/internal.ts'], formats: ['es'] },
    sourcemap: true,
    minify: false,
  },
});
