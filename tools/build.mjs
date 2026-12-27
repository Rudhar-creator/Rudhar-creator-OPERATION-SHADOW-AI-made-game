// Bundles src/main.js (ES modules + three.js) into one classic script, dist/game.js,
// so index.html can be opened by double-click (file://) with no server.
//   node tools/build.mjs            production build (minified)
//   node tools/build.mjs --dev      readable build
//   node tools/build.mjs --watch    rebuild on change
import * as esbuild from 'esbuild';
import { packAssets } from './assets.mjs';

const dev = process.argv.includes('--dev');
const watch = process.argv.includes('--watch');

const options = {
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  outfile: 'dist/game.js',
  minify: !dev && !watch,
  sourcemap: dev || watch ? 'inline' : false,
  logLevel: 'info',
};

packAssets(); // photo textures -> dist/assets.js (skipped when it is already up to date)

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('watching src/ ...');
} else {
  await esbuild.build(options);
}
