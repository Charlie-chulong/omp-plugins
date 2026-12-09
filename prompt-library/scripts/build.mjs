import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const clientShared = ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'zod', '@omp-desktop/plugin', '@omp-desktop/plugin/server'];
const serviceShared = ['zod', '@omp-desktop/plugin/server'];

await Promise.all([
  ['src/client.jsx', 'dist/client.mjs', 'browser', clientShared],
  ['src/service.mjs', 'dist/service.mjs', 'node', serviceShared],
].map(async ([entry, outfile, platform, shared]) => {
  const result = await build({
    absWorkingDir: root, entryPoints: [entry], outfile, platform,
    bundle: true, format: 'esm', target: 'es2020', jsx: 'automatic',
    external: shared, legalComments: 'none', metafile: true, logLevel: 'info',
  });
  for (const output of Object.values(result.metafile.outputs)) {
    for (const item of output.imports) {
      assert(shared.includes(item.path) && item.external, `宿主未提供的外部模块：${item.path}`);
    }
    for (const input of Object.keys(output.inputs)) {
      assert(!/(?:^|\/)node_modules\/(?:react(?:-dom)?|zod|@omp-desktop\/plugin|@oh-my-pi\/pi-coding-agent)\//.test(input), `不得打包宿主共享依赖：${input}`);
    }
  }
  const dependencies = new Set(Object.values(result.metafile.outputs).flatMap(({ imports }) => imports.map(({ path }) => path)));
  console.log(`${outfile} 共享依赖：${[...dependencies].sort().join('、')}`);
}));
