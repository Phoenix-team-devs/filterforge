import { defineConfig } from 'vitest/config';

// `forks`: tests set `process.env.TZ`, which has no effect in worker threads.
export default defineConfig({ test: { pool: 'forks' } });
