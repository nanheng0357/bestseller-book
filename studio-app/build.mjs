import * as esbuild from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');

async function build() {
  await fs.mkdir(distDir, { recursive: true });

  // 1. 打包前端脚本并内联到单文件 app.html（符合 MCP App 默认无外链 CSP）
  const uiBundle = await esbuild.build({
    entryPoints: [path.join(__dirname, 'src/ui.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
  });

  const uiJs = uiBundle.outputFiles[0].text;
  const cssRaw = await fs.readFile(path.join(__dirname, 'src/ui/styles.css'), 'utf8');
  const cssMinified = (await esbuild.transform(cssRaw, { loader: 'css', minify: true })).code;
  const htmlTemplate = await fs.readFile(path.join(__dirname, 'src/ui.html'), 'utf8');
  const finalHtml = htmlTemplate
    .replace('<!-- INLINE_STYLE -->', () => `<style>\n${cssMinified}\n</style>`)
    .replace('<!-- INLINE_SCRIPT -->', () => `<script>\n${uiJs}\n</script>`);
  await fs.writeFile(path.join(distDir, 'app.html'), finalHtml, 'utf8');

  // 2. 打包服务端 ESM 入口（node_modules 保留为 external）
  await esbuild.build({
    entryPoints: [path.join(__dirname, 'src/server.ts')],
    outfile: path.join(distDir, 'server.mjs'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node20'],
    packages: 'external',
    sourcemap: false,
  });

  console.log('Built dist/app.html and dist/server.mjs');
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
