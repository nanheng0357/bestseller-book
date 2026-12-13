import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.resolve(__dirname, '../dist/server.mjs');

async function withMcpClient(fn) {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'bb-studio-test-'));
  const dataDir = path.join(tmpRoot, 'data');
  await fs.mkdir(dataDir, { recursive: true });

  const proc = spawn('node', [SERVER_PATH, `--data-dir=${dataDir}`], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '';
  let seq = 1;
  const pending = new Map();

  const callTool = (name, args) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      proc.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }) + '\n',
      );
    });

  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        if (msg.id === 1) {
          proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
          resolve();
        } else if (msg.id && pending.has(msg.id)) {
          const { resolve: res, reject: rej } = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.error) rej(new Error(JSON.stringify(msg.error)));
          else if (msg.result?.isError) rej(new Error(JSON.stringify(msg.result)));
          else res(msg.result);
        }
      }
    });
    proc.on('error', reject);
    proc.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'studio-test', version: '1.0' } },
      }) + '\n',
    );
  });

  try {
    await fn({ tmpRoot, dataDir, callTool });
  } finally {
    proc.kill();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

test('MCP Studio end-to-end regression suite', async () => {
  await withMcpClient(async ({ tmpRoot, callTool }) => {
    const projDir = path.join(tmpRoot, 'book');

    // 1. Environment probe
    const envRes = await callTool('check_environment', { force: true });
    assert.equal(envRes.structuredContent.envStatus.allReady, true);

    // 2. Init with author + WEBP auto-converted to PNG
    const webpB64 = await new Promise((resolve, reject) => {
      const py = spawn('python', [
        '-c',
        'import base64, io; from PIL import Image; b=io.BytesIO(); Image.new("RGB",(120,120),(40,50,60)).save(b,"WEBP"); print("data:image/webp;base64,"+base64.b64encode(b.getvalue()).decode())',
      ]);
      let out = '';
      py.stdout.on('data', (d) => (out += d.toString()));
      py.on('close', (c) => (c === 0 ? resolve(out.trim()) : reject(new Error('PIL failed'))));
    });

    const initRes = await callTool('init_book_project', {
      project_dir: projDir,
      version: 'v2',
      brief: '自动化回归测试图书',
      title: '初始书名',
      author: '测试作者',
      flyleaf_image_base64: webpB64,
      flyleaf_image_name: 'qr.webp',
      flyleaf_caption: '扫码获取资料',
    });
    assert.equal(initRes.structuredContent.activeProject.lockedVersion, 'v2');
    const figs = await fs.readdir(path.join(projDir, 'drafts', 'figs'));
    assert.ok(figs.includes('flyleaf-guide.png'));

    // 3. Naming confirmation & parts/targets/theme persistence
    await fs.writeFile(
      path.join(projDir, 'naming-candidates.md'),
      '1. 《回归之书：模块化测试实践》 — 一句话卖点\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(projDir, 'drafts', '01-第一 章 测试.md'),
      '# 第一章 聚焦\n\n正文中包含 DeepWork 术语与[待核实]。\n',
      'utf8',
    );
    const ov = await callTool('get_project_overview', { project_dir: projDir });
    assert.equal(ov.structuredContent.activeProject.namingCandidates[0].title, '回归之书');

    await callTool('confirm_book_title', {
      project_dir: projDir,
      title: '回归之书',
      subtitle: '模块化测试实践',
      advance_stage: true,
    });
    await callTool('save_book_parts', {
      project_dir: projDir,
      parts: [{ title: '第一编 架构', chapters: ['01-第一 章 测试.md'] }],
    });
    await callTool('save_book_targets', {
      project_dir: projDir,
      target_total_chars: 50000,
      min_chapter_chars: 200,
      max_chapter_chars: 5000,
    });
    await callTool('save_visual_theme', { project_dir: projDir, visual_theme: 'business' });

    // 4. Wordlist validation & check.py forwarding + tone snapshot
    await assert.rejects(() =>
      callTool('update_wordlist_entry', {
        project_dir: projDir,
        kind: 'banned',
        action: 'add',
        col1: '[unclosed',
        is_regex: true,
      }),
    );
    await callTool('update_wordlist_entry', {
      project_dir: projDir,
      kind: 'terms',
      action: 'add',
      col1: 'DeepWork',
      col2: '',
    });

    const chk = await callTool('run_check', { project_dir: projDir, version: 'v2' });
    const issues = chk.structuredContent.checkResult.issues;
    assert.ok(!issues.some((i) => i.text.includes('疑似未转中文的英文"DeepWork"')));
    assert.ok(issues.some((i) => i.text.includes('低于立项区间下限200字')));
    const todo = issues.find((i) => i.text.includes('残留[待核实]'));
    assert.equal(todo.fileName, '01-第一 章 测试.md');
    assert.equal(todo.lineNo, 3);

    await callTool('save_tone_snapshot', {
      project_dir: projDir,
      kind: 'before',
      report: chk.structuredContent.checkResult.toneReport,
    });

    // 5. Delivery note generation & PDF build with @part
    const pdfBuild = await callTool('build_deliverable', {
      project_dir: projDir,
      version: 'v2',
      target: 'pdf',
      title: '回归之书',
      subtitle: '模块化测试实践',
      author: '测试作者',
      regen_pdf_md: true,
    });
    assert.equal(pdfBuild.structuredContent.buildResult.allOk, true);
    const mdText = await fs.readFile(path.join(projDir, 'book_source.md'), 'utf8');
    assert.ok(mdText.includes('@part 第一编 架构'));

    await callTool('generate_delivery_note', {
      project_dir: projDir,
      title: '回归之书',
      author: '测试作者',
      version_label: 'v1.0',
    });
    const note = await fs.readFile(path.join(projDir, '交付说明.md'), 'utf8');
    assert.ok(note.includes('《回归之书》') && note.includes('[待核实]'));

    // 6. Reset state
    await callTool('reset_studio_state', {});
    const openFresh = await callTool('open_studio', {});
    assert.equal(openFresh.structuredContent.activeProject, null);
    assert.equal(openFresh.structuredContent.discoveredProjects.length, 0);
  });
});
