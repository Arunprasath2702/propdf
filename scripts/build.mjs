// Pure-JS production bundler using Rollup 3 (no native .node/.exe binaries).
import fs from 'node:fs';
import path from 'node:path';
import { rollup } from 'rollup';
import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(distDir, 'assets');

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(assetsDir, { recursive: true });

// Copy public/ assets (logo.png, app-icon.*, manifest.webmanifest, cmaps/, standard_fonts/)
const publicDir = path.join(rootDir, 'public');
if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, distDir, { recursive: true, force: true });
}

// Handle `?url` imports (e.g. pdfjs-dist/build/pdf.worker.min.mjs?url)
const urlAssetPlugin = {
  name: 'url-assets',
  resolveId(source, importer) {
    if (!source.endsWith('?url')) return null;
    const clean = source.slice(0, -4);
    const resolved = clean.startsWith('.')
      ? path.resolve(path.dirname(importer), clean)
      : path.resolve(rootDir, 'node_modules', clean);
    return `\0url:${resolved}`;
  },
  load(id) {
    if (!id.startsWith('\0url:')) return null;
    const filePath = id.slice(5);
    const base = path.basename(filePath);
    fs.copyFileSync(filePath, path.join(assetsDir, base));
    return `export default "/assets/${base}";`;
  }
};

const jsonPlugin = {
  name: 'json-loader',
  load(id) {
    if (!id.endsWith('.json')) return null;
    const raw = fs.readFileSync(id, 'utf8');
    return `export default ${raw};`;
  }
};

const bundle = await rollup({
  input: path.join(rootDir, 'src', 'main.js'),
  plugins: [
    urlAssetPlugin,
    jsonPlugin,
    resolve({ browser: true, preferBuiltins: false }),
    commonjs()
  ]
});

await bundle.write({
  file: path.join(assetsDir, 'app.js'),
  format: 'es',
  inlineDynamicImports: true
});
await bundle.close();

fs.copyFileSync(path.join(rootDir, 'src', 'styles.css'), path.join(assetsDir, 'app.css'));

let html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
html = html
  .replace('/src/styles.css', '/assets/app.css')
  .replace('/src/main.js', '/assets/app.js');
fs.writeFileSync(path.join(distDir, 'index.html'), html);

console.log('Built PRO PDF production bundle to dist/');
