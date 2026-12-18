/**
 * Сборка фонового потока генерации чанков в public/workers/chunk.js.
 * Отдельная сборка надёжнее, чем `new Worker(new URL(...))` внутри Next:
 * Turbopack копирует такой файл как есть (сырой TypeScript), и браузер его не выполнит.
 *
 *   pnpm worker          — собрать один раз (входит в pnpm build)
 *   pnpm worker watch    — пересобирать при изменениях (входит в pnpm dev)
 */
import * as esbuild from 'esbuild';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const options: esbuild.BuildOptions = {
  entryPoints: [path.join(root, 'src/engine/chunkWorker.ts')],
  outfile: path.join(root, 'public/workers/chunk.js'),
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: process.argv[2] !== 'watch',
  sourcemap: process.argv[2] === 'watch' ? 'inline' : false,
  logLevel: 'info',
};

(async () => {
  if (process.argv[2] === 'watch') {
    const ctx = await esbuild.context(options);
    await ctx.watch();
  } else {
    await esbuild.build(options);
  }
})();
