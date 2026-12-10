import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/__tests__/**/*.spec.ts', 'apps/**/__tests__/**/*.spec.ts'],
    environment: 'node',
    globals: false,
  },
});
