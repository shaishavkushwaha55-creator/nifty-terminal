import { defineConfig } from 'vitest/config';
// Measurements, not tests: they take minutes and print numbers. Run one with  npx vitest run -c lab/vitest.config.ts <name>
export default defineConfig({ test: { root: '.', include: ['lab/**/*.lab.ts'], testTimeout: 1_200_000, pool: 'threads', maxWorkers: 1 } });
