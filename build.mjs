// Bundles src/main.js (three.js stays external, loaded from the CDN by the import map) and
// writes one self-contained page: dist/index.html.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'esm',
  write: false,
  external: ['three', 'three/addons/*'],
  target: 'es2020',
  charset: 'utf8',
  legalComments: 'inline',
});
const app = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const template = await readFile('page/template.html', 'utf8');
if (!template.includes('/*APP*/')) throw new Error('template is missing the /*APP*/ slot');
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', template.replace('/*APP*/', () => app));
console.log(`dist/index.html written (${Math.round((template.length + app.length) / 1024)} KB)`);
