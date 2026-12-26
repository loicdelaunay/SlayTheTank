import { defineConfig } from 'vitest/config';

// Les parties complètes jouées par le bot prennent quelques secondes chacune.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 } });
