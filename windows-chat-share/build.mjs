import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const absWorkingDir = fileURLToPath(new URL('.', import.meta.url));
await Promise.all([
  build({ absWorkingDir, entryPoints: ['src/client.mjs'], outfile: 'dist/client.mjs', format: 'esm', platform: 'browser', target: 'es2022', bundle: true, packages: 'external' }),
  build({ absWorkingDir, entryPoints: ['src/native.mjs'], outfile: 'dist/native.cjs', format: 'cjs', platform: 'node', target: 'node22', bundle: true, packages: 'external' }),
]);
