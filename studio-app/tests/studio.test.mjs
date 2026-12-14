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

  const listTools = () =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list', params: {} }) + '\n');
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
    await fn({ tmpRoot, dataDir, callTool, listTools });
  } finally {
    proc.kill();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

test('MCP Studio end-to-end regression suite', async () => {
  await withMcpClient(async ({ tmpRoot, callTool, listTools }) => {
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

    // 5. Delivery note generation & PDF + HTML build with @part and business theme
    const allBuild = await callTool('build_deliverable', {
      project_dir: projDir,
      version: 'v2',
      target: 'all',
      title: '回归之书',
      subtitle: '模块化测试实践',
      author: '测试作者',
      regen_pdf_md: true,
    });
    assert.equal(allBuild.structuredContent.buildResult.allOk, true);
    const mdText = await fs.readFile(path.join(projDir, 'book_source.md'), 'utf8');
    assert.ok(mdText.includes('@part 第一编 架构'));
    assert.ok(mdText.includes('theme: business'));

    // 5b. P3 Module A: read_html_preview
    const htmlDeliver = allBuild.structuredContent.buildResult.deliverables.find((d) => d.kind === 'html');
    assert.ok(htmlDeliver?.exists);
    const htmlPrev = await callTool('read_html_preview', {
      project_dir: projDir,
      file_path: htmlDeliver.path,
    });
    assert.ok(htmlPrev.structuredContent.content.includes('data-preset="business"'));

    // 5c. P3 Module B: Global replace preview + apply + undo
    await callTool('update_wordlist_entry', {
      project_dir: projDir,
      kind: 'terms',
      action: 'add',
      col1: '深度工作',
      col2: 'DeepWork',
    });
    const scanTerms = await callTool('preview_global_replace', {
      project_dir: projDir,
      mode: 'terms',
    });
    assert.equal(scanTerms.structuredContent.totalMatches, 1);
    const m = scanTerms.structuredContent.matches[0];
    await callTool('apply_global_replace', {
      project_dir: projDir,
      edits: [{ file: m.file, lineNo: m.lineNo, beforeLine: m.beforeLine, afterLine: m.afterLine }],
    });
    const replacedDraft = await fs.readFile(path.join(projDir, 'drafts', '01-第一 章 测试.md'), 'utf8');
    assert.ok(replacedDraft.includes('深度工作'));
    assert.ok(!replacedDraft.includes('DeepWork'));

    await callTool('undo_global_replace', { project_dir: projDir });
    const restoredDraft = await fs.readFile(path.join(projDir, 'drafts', '01-第一 章 测试.md'), 'utf8');
    assert.ok(restoredDraft.includes('DeepWork'));

    // 5d. P3 Module C: blurb.md + Delivery note integration
    await callTool('save_blurb', {
      project_dir: projDir,
      blurb200: '这是一段两百字左右的核心简介，聚焦深度专注力建设。',
      blurb50: '一句话讲透如何重建高效专注力。',
      author_bio100: '专注力研究与一线作者。',
    });
    const blurbRead = await callTool('read_blurb', { project_dir: projDir });
    assert.equal(blurbRead.structuredContent.blurb.exists, true);
    assert.ok(blurbRead.structuredContent.blurb.blurb50.includes('一句话讲透'));

    await callTool('generate_delivery_note', {
      project_dir: projDir,
      title: '回归之书',
      author: '测试作者',
      version_label: 'v1.0',
    });
    const note = await fs.readFile(path.join(projDir, '交付说明.md'), 'utf8');
    assert.ok(note.includes('《回归之书》') && note.includes('[待核实]') && note.includes('blurb.md'));

    // 5e. P3 Module D: Outline comparison + Export ZIP archive
    await fs.writeFile(
      path.join(projDir, 'outline.md'),
      '## 第1章 聚焦（约 6000 字）\n\n## 第2章 闭环方法（约 5000 字）\n',
      'utf8',
    );
    const ov2 = await callTool('get_project_overview', { project_dir: projDir });
    const oc = ov2.structuredContent.activeProject.outlineComparison;
    assert.equal(oc.hasOutline, true);
    assert.equal(oc.totalPlanned, 2);
    assert.equal(oc.matchedCount, 1);
    assert.equal(oc.missingCount, 1);

    const zipRes = await callTool('export_project_archive', { project_dir: projDir, file_prefix: '回归之书' });
    assert.equal(zipRes.structuredContent.archive.ok, true);
    assert.ok(zipRes.structuredContent.archive.fileCount >= 8);
    assert.ok(zipRes.structuredContent.archive.sizeBytes > 1000);

    // 5f. P4 Module F2: Merged Markdown & Sample Bundle
    const mergedRes = await callTool('export_merged_markdown', {
      project_dir: projDir,
      file_prefix: '回归之书',
      strip_cites: true,
    });
    assert.equal(mergedRes.structuredContent.merged.ok, true);
    assert.equal(mergedRes.structuredContent.merged.chapterCount, 1);

    const sampleRes = await callTool('export_sample_bundle', {
      project_dir: projDir,
      version: 'v2',
      title: '回归之书',
      subtitle: '模块化测试实践',
      author: '测试作者',
      file_prefix: '回归之书',
      visual_theme: 'business',
      sample_chapters: 1,
    });
    assert.equal(sampleRes.structuredContent.sampleBundle.allOk, true);

    // 5g. P4 Module G: Review Checklist & Claims
    const chkSaved = await callTool('save_review_checklist', {
      project_dir: projDir,
      checklist: { '0_script': true, '1_cold_read': true },
    });
    assert.equal(chkSaved.structuredContent.activeProject.bookMeta.reviewChecklist['0_script'], true);

    await callTool('save_claims', {
      project_dir: projDir,
      entries: [{ chapter: '第1章', claim: '深度工作需要结构化保护时间窗口' }],
    });
    const claimsRead = await callTool('read_claims_and_reports', { project_dir: projDir });
    assert.equal(claimsRead.structuredContent.claims.length, 1);

    // 5h. P4 Module H: Project Audit (Orphan citations & Unused sources & Structure)
    await fs.writeFile(
      path.join(projDir, 'sources.txt'),
      'S001 | 有效事实 | 文献A | 待核实\nS002 | 未引用条目 | 文献B | 已核实\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(projDir, 'drafts', '01-第一 章 测试.md'),
      '# 第一章 聚焦\n\n正文中引用了【S001】以及未登记的【S999】。\n',
      'utf8',
    );
    const auditRes = await callTool('audit_project_health', { project_dir: projDir });
    const aud = auditRes.structuredContent.audit;
    assert.equal(aud.orphanCitations.length, 1);
    assert.equal(aud.orphanCitations[0].citeId, 'S999');
    assert.equal(aud.unusedSources.length, 1);
    assert.equal(aud.unusedSources[0].id, 'S002');
    assert.equal(aud.pendingOccurrences.length, 1);

    // 5i. P4 Module I: Scaffold & Rename syncing parts
    const scafRes = await callTool('create_chapter_scaffold', {
      project_dir: projDir,
      items: [{ title: '第2章 闭环方法', targetChars: 5000, createBrief: true }],
    });
    assert.equal(scafRes.structuredContent.scaffold.createdFiles.length, 2);

    const renRes = await callTool('rename_chapter_file', {
      project_dir: projDir,
      old_file_name: '01-第一 章 测试.md',
      new_file_name: '01-第一章-聚焦重构.md',
    });
    assert.equal(renRes.structuredContent.renameResult.renamed, true);
    assert.ok(renRes.structuredContent.activeProject.bookMeta.parts[0].chapters.includes('01-第一章-聚焦重构.md'));

    // 5j. P4 Module J: Search & Status update
    const srchRes = await callTool('search_project_text', {
      project_dir: projDir,
      query: 'S999',
      scope: 'drafts',
    });
    assert.equal(srchRes.structuredContent.totalMatches, 1);

    const stRes = await callTool('update_project_status', {
      project_dir: projDir,
      stage: 'Stage 5 审稿与去 AI 味',
      completed_chapters: '2 章',
      next_steps: '完成十二项复核',
    });
    assert.equal(stRes.structuredContent.activeProject.currentStageId, '5');

    // 5k. P5 Module L/M/N: Reorder chapters, PDF/EPUB inspection & Draft snapshots/restore
    const pdfDeliver = allBuild.structuredContent.buildResult.deliverables.find((d) => d.kind === 'pdf');
    const epubDeliver = allBuild.structuredContent.buildResult.deliverables.find((d) => d.kind === 'epub');
    assert.ok(pdfDeliver?.exists && epubDeliver?.exists);

    const pdfInsp = await callTool('inspect_pdf_deliverable', { project_dir: projDir, file_path: pdfDeliver.path });
    assert.ok(pdfInsp.structuredContent.pdfInfo.pageCount >= 4);
    assert.ok(pdfInsp.structuredContent.pdfInfo.outlines.length >= 1);
    assert.ok(pdfInsp.structuredContent.pdfInfo.dataUrl.startsWith('data:application/pdf;base64,'));

    const epubInsp = await callTool('inspect_epub_deliverable', { project_dir: projDir, file_path: epubDeliver.path });
    assert.equal(epubInsp.structuredContent.epubInfo.title, '回归之书');
    assert.ok(epubInsp.structuredContent.epubInfo.spineCount >= 1);

    // Save draft snapshot, modify draft, verify restore & guard backup
    const snapRes = await callTool('save_draft_snapshot', { project_dir: projDir, note: '重构前备份' });
    assert.equal(snapRes.structuredContent.snapshot.fileCount, 2);
    await fs.writeFile(path.join(projDir, 'drafts', '01-第一章-聚焦重构.md'), '# 第一章 损坏测试\n\n临时覆盖内容\n', 'utf8');
    await callTool('restore_draft_snapshot', { project_dir: projDir, snapshot_id: snapRes.structuredContent.snapshot.id });
    const recoveredTxt = await fs.readFile(path.join(projDir, 'drafts', '01-第一章-聚焦重构.md'), 'utf8');
    assert.ok(recoveredTxt.includes('【S999】'));
    const snapsAfter = await callTool('list_draft_snapshots', { project_dir: projDir });
    assert.ok(snapsAfter.structuredContent.snapshots.length >= 2);

    // Reorder chapters (swap 02 before 01) & sync book-meta parts
    const roRes = await callTool('reorder_chapters', {
      project_dir: projDir,
      ordered_files: ['02-第2章-闭环方法.md', '01-第一章-聚焦重构.md'],
    });
    assert.equal(roRes.structuredContent.reorderResult.renamedCount, 2);
    const syncedParts = roRes.structuredContent.activeProject.bookMeta.parts[0].chapters;
    assert.ok(syncedParts.includes('02-第一章-聚焦重构.md'));

    // 5l. P6 Module P/R/S: Upload, optimize & clean images, batch import, clone config, promo kit & quote card
    const hugePngB64 = await new Promise((resolve, reject) => {
      const py = spawn('python', [
        '-c',
        'import base64, io; from PIL import Image; b=io.BytesIO(); Image.new("RGB",(2200,1800),(180,140,100)).save(b,"PNG"); print("data:image/png;base64,"+base64.b64encode(b.getvalue()).decode())',
      ]);
      let out = '';
      py.stdout.on('data', (d) => (out += d.toString()));
      py.on('close', (c) => (c === 0 ? resolve(out.trim()) : reject(new Error('PIL failed'))));
    });
    const upRes = await callTool('upload_visual_image', {
      project_dir: projDir,
      image_base64: hugePngB64,
      file_name: 'unused_pic.png',
      kind: 'fig',
    });
    assert.equal(upRes.structuredContent.uploadResult.ok, true);

    const optRes = await callTool('optimize_project_images', { project_dir: projDir, max_width: 1400 });
    assert.ok(optRes.structuredContent.optimizeResult.optimizedCount >= 1);

    const cleanRes = await callTool('clean_unused_images', {
      project_dir: projDir,
      file_paths: [upRes.structuredContent.uploadResult.path],
    });
    assert.equal(cleanRes.structuredContent.cleanResult.deletedCount, 1);

    await assert.rejects(() =>
      callTool('batch_import_wordlist', { project_dir: projDir, kind: 'banned', raw_text: 're:[broken' }),
    );
    const impRes = await callTool('batch_import_wordlist', {
      project_dir: projDir,
      kind: 'terms',
      raw_text: '注意力=专注度,注意\n注意力=专注度,注意\n认知负荷=认知负担',
    });
    assert.equal(impRes.structuredContent.importResult.addedCount, 2);
    assert.equal(impRes.structuredContent.importResult.skippedDuplicates, 1);

    const projDir2 = path.join(tmpRoot, 'book2');
    await callTool('init_book_project', { project_dir: projDir2, version: 'v2', brief: '第二本书' });
    const cloneRes = await callTool('clone_project_config', {
      target_project_dir: projDir2,
      source_project_dir: projDir,
      include_wordlists: ['terms'],
      include_meta: true,
    });
    assert.ok(cloneRes.structuredContent.cloneResult.copiedFiles.length >= 1);
    assert.equal(cloneRes.structuredContent.cloneResult.syncedMeta, true);

    const promoRes = await callTool('generate_promo_kit', { project_dir: projDir });
    assert.equal(promoRes.structuredContent.promoKit.ok, true);
    const cardRes = await callTool('render_quote_card', {
      project_dir: projDir,
      quote_text: '结构决定输出上限，留白保护专注深度。',
      visual_theme: 'business',
      include_flyleaf_qr: true,
    });
    assert.equal(cardRes.structuredContent.quoteCard.ok, true);
    assert.ok(cardRes.structuredContent.quoteCard.dataUrl.startsWith('data:image/png;base64,'));

    // 5m. P7 Modules U–X: Modular tools, CSS inline bundle, preflight, DOCX verify, ai_flavor/jargon & sandbox, section figure insertion
    const toolsListRes = await listTools();
    const toolNames = new Set((toolsListRes.tools || []).map((t) => t.name));
    for (const reqTool of [
      'open_studio',
      'run_delivery_preflight',
      'verify_docx_deliverable',
      'test_wordlist_rules',
      'get_chapter_sections',
      'insert_figure_to_chapter',
    ]) {
      assert.ok(toolNames.has(reqTool), `Missing registered tool: ${reqTool}`);
    }

    const appHtmlTxt = await fs.readFile(path.resolve(__dirname, '../dist/app.html'), 'utf8');
    assert.ok(appHtmlTxt.includes('.preflight-row') && appHtmlTxt.includes('.sandbox-hit'));

    const docxDeliver = allBuild.structuredContent.buildResult.deliverables.find((d) => d.kind === 'docx');
    assert.ok(docxDeliver?.exists);
    // Old 1-chapter DOCX must flag drift against 2-chapter drafts/
    const staleVerify = await callTool('verify_docx_deliverable', {
      project_dir: projDir,
      file_path: docxDeliver.path,
      expect_stripped: true,
    });
    assert.equal(staleVerify.structuredContent.docxInfo.ok, false);
    assert.ok(staleVerify.structuredContent.docxInfo.errors.some((e) => e.includes('一级章节数不一致')));

    // Rebuild DOCX for current 2 chapters and verify cleanly
    const freshDocxBuild = await callTool('build_deliverable', {
      project_dir: projDir,
      version: 'v2',
      target: 'docx',
      title: '回归之书',
      author: '测试作者',
      strip_cites: true,
    });
    assert.equal(freshDocxBuild.structuredContent.buildResult.allOk, true);
    const docxVerify = await callTool('verify_docx_deliverable', {
      project_dir: projDir,
      file_path: docxDeliver.path,
      expect_stripped: true,
    });
    assert.equal(docxVerify.structuredContent.docxInfo.ok, true);
    assert.deepEqual(docxVerify.structuredContent.docxInfo.citeLeaks, []);

    const pfRes = await callTool('run_delivery_preflight', { project_dir: projDir });
    assert.ok(Array.isArray(pfRes.structuredContent.preflight.items));
    assert.equal(pfRes.structuredContent.preflight.items.length, 7);

    await callTool('update_wordlist_entry', {
      project_dir: projDir,
      kind: 'ai_flavor',
      action: 'add',
      col1: '总的来说',
    });
    await callTool('batch_import_wordlist', {
      project_dir: projDir,
      kind: 'jargon',
      raw_text: '赋能\n底层逻辑',
    });
    const sbRes = await callTool('test_wordlist_rules', {
      project_dir: projDir,
      sample_text: '总的来说，我们要赋能专注度，构建底层逻辑。',
    });
    assert.ok(sbRes.structuredContent.sandboxResult.summary.ai_flavor >= 1);
    assert.ok(sbRes.structuredContent.sandboxResult.summary.jargon >= 2);
    assert.ok(sbRes.structuredContent.sandboxResult.summary.terms >= 1);

    const ch1Path = path.join(projDir, 'drafts', '01-第2章-闭环方法.md');
    await fs.writeFile(
      ch1Path,
      '# 第1章 闭环方法\n\n导语内容。\n\n## 第一节 核心机制\n\n机制正文段落。\n\n## 第二节 行动清单\n\n动作内容。\n',
      'utf8',
    );
    const secRes = await callTool('get_chapter_sections', { project_dir: projDir, chapter_path: ch1Path });
    assert.equal(secRes.structuredContent.sections.length, 2);

    const secPngRes = await callTool('upload_visual_image', {
      project_dir: projDir,
      image_base64: hugePngB64,
      file_name: 'sec_fig.png',
      kind: 'fig',
    });
    const insSecRes = await callTool('insert_figure_to_chapter', {
      project_dir: projDir,
      chapter_path: ch1Path,
      image_rel_path: secPngRes.structuredContent.uploadResult.relToDrafts,
      caption: '机制示意图',
      insert_mode: 'after_heading',
      section_line_no: secRes.structuredContent.sections[0].lineNo,
    });
    assert.equal(insSecRes.structuredContent.inserted, true);
    const updatedCh1 = await fs.readFile(ch1Path, 'utf8');
    const secIdx = updatedCh1.indexOf('## 第一节 核心机制');
    const figIdx = updatedCh1.indexOf('![机制示意图](figs/');
    const sec2Idx = updatedCh1.indexOf('## 第二节 行动清单');
    assert.ok(secIdx >= 0 && figIdx > secIdx && figIdx < sec2Idx);

    // 5n. P8 Modules Z1–Z4: verify_ebooks integration, style diagnostics, sources backlinks & cleanup, derivative assets
    const dupPara = '换句话说，认知过载往往来源于频繁毫无保护的任务切换，这种注意力残留会持续削弱后续工作一小时内的深度推理质量。';
    const ch2Path = path.join(projDir, 'drafts', '02-第一章-聚焦重构.md');
    await fs.writeFile(
      ch1Path,
      `# 第1章 闭环方法\n\n${dupPara}\n\n这里保留一条已核实引文【S001】。\n`,
      'utf8',
    );
    await fs.writeFile(
      ch2Path,
      `# 第2章 聚焦重构\n\n${dupPara}\n\n换句话说，我们需要在每天早上先隔离出完整的时间块。\n`,
      'utf8',
    );

    const diagRes = await callTool('analyze_style_diagnostics', { project_dir: projDir });
    assert.ok(diagRes.structuredContent.diagnostics.duplicatePairs.length >= 1);
    assert.ok(diagRes.structuredContent.diagnostics.topPhrases.some((ph) => ph.phrase === '换句话说' && ph.count >= 2));

    await callTool('update_registry_entry', {
      project_dir: projDir,
      kind: 'sources',
      action: 'add',
      col1: 'S888',
      col2: '正文中从未引用的冗余来源条目',
      col3: '测试来源',
      col4: '已核实',
    });
    const regBeforeClean = await callTool('get_registries', { project_dir: projDir });
    const s001 = regBeforeClean.structuredContent.registries.sources.find((s) => s.id === 'S001');
    assert.ok(s001 && Array.isArray(s001.citedIn) && s001.citedIn.length >= 1);
    const cleanSrcRes = await callTool('update_registry_entry', {
      project_dir: projDir,
      kind: 'sources',
      action: 'clean_unused',
    });
    assert.ok(cleanSrcRes.structuredContent.removed.removedIds.includes('S888'));
    assert.ok(!cleanSrcRes.structuredContent.removed.removedIds.includes('S001'));

    const ebBuild = await callTool('build_deliverable', {
      project_dir: projDir,
      version: 'v2',
      target: 'epub',
      title: '回归之书',
      author: '测试作者',
      strip_cites: true,
    });
    assert.equal(ebBuild.structuredContent.buildResult.allOk, true);
    assert.ok(ebBuild.structuredContent.buildResult.steps.some((s) => s.step === '验收 EPUB 电子书' && s.ok));
    const epubAfter = ebBuild.structuredContent.buildResult.deliverables.find((d) => d.kind === 'epub');
    const ebVerify = await callTool('verify_ebook_deliverable', {
      project_dir: projDir,
      file_path: epubAfter.path,
      expect_stripped: true,
    });
    assert.equal(ebVerify.structuredContent.ebookInfo.ok, true);

    await fs.mkdir(path.join(projDir, 'exports', 'oral-scripts'), { recursive: true });
    await fs.writeFile(
      path.join(projDir, 'exports', 'oral-scripts', '01-第2章-闭环方法-oral.md'),
      '# 第1章 领读口播稿\n\n大家好，今天我们聊聊为什么忙碌却没有真实产出。' + '测试文稿内容。'.repeat(25),
      'utf8',
    );
    const derivRes = await callTool('scan_derivative_assets', { project_dir: projDir });
    assert.equal(derivRes.structuredContent.assets.oralScripts.length, 1);
    assert.equal(derivRes.structuredContent.assets.coveredOralCount, 1);
    assert.ok(derivRes.structuredContent.assets.promoCards.length >= 1);
    assert.equal(derivRes.structuredContent.assets.hasPromoKit, true);

    // 5o. Batch 1 Upgrade: parts[].lead preservation, cover upload no double-prefix, SVG 2x render & overview grid, delivery-note reuse
    const leadPara1 = '这是第一编强钩子导语第一段。';
    const leadPara2 = '这是第一编强钩子导语第二段。';
    const partsSaved = await callTool('save_book_parts', {
      project_dir: projDir,
      parts: [{ title: '破局篇', chapters: ['01-第2章-闭环方法.md', '02-第一章-聚焦重构.md'], lead: [leadPara1, leadPara2] }],
    });
    assert.deepEqual(partsSaved.structuredContent.activeProject.bookMeta.parts[0].lead, [leadPara1, leadPara2]);

    // Triggering save_visual_theme / save_book_targets / build_deliverable MUST NOT strip parts[].lead
    await callTool('save_visual_theme', { project_dir: projDir, visual_theme: 'warm' });
    const afterTheme = await callTool('save_book_targets', { project_dir: projDir, target_total_chars: 50000 });
    assert.deepEqual(afterTheme.structuredContent.activeProject.bookMeta.parts[0].lead, [leadPara1, leadPara2]);

    const upCovRes = await callTool('upload_visual_image', {
      project_dir: projDir,
      image_base64: hugePngB64,
      file_name: 'cover_full.png',
      kind: 'cover',
    });
    assert.equal(path.basename(upCovRes.structuredContent.uploadResult.path), 'cover_full.png');

    const svgSample = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200"><rect width="1600" height="1200" fill="#FFFFFF"/><text x="120" y="160" font-size="36" fill="#1F2326">SVG 测试标题</text></svg>';
    const svgRenderRes = await callTool('render_svg_figure', {
      project_dir: projDir,
      output_name: 'ch01-svgtest',
      svg_code: svgSample,
      width: 1600,
      height: 1200,
      dpr: 2,
    });
    assert.equal(svgRenderRes.structuredContent.svgRender.ok, true);
    assert.equal(svgRenderRes.structuredContent.svgRender.relToDrafts, 'figs/ch01-svgtest.png');
    assert.equal(svgRenderRes.structuredContent.svgRender.width, 1600);
    assert.equal(svgRenderRes.structuredContent.svgRender.height, 1200);

    const visAfterSvg = await callTool('get_visual_assets', { project_dir: projDir });
    const svgItem = visAfterSvg.structuredContent.visuals.images.find((im) => im.name === 'ch01-svgtest.svg');
    assert.ok(svgItem && typeof svgItem.thumbUrl === 'string' && svgItem.thumbUrl.startsWith('data:image/svg+xml;base64,'));

    const ovGridRes = await callTool('compose_figures_overview', { project_dir: projDir });
    assert.equal(ovGridRes.structuredContent.overview.ok, true);
    assert.ok(ovGridRes.structuredContent.overview.count >= 2);
    assert.ok(ovGridRes.structuredContent.overview.dataUrl.startsWith('data:image/png;base64,'));

    await fs.writeFile(path.join(projDir, 'delivery-note.md'), '# 《交付说明》\n\n- 建议：保留自定义合规建议。\n', 'utf8');
    await fs.unlink(path.join(projDir, '交付说明.md')).catch(() => undefined);
    const dnRes = await callTool('generate_delivery_note', { project_dir: projDir, title: '回归之书', version_label: 'v1.3' });
    assert.equal(path.basename(dnRes.structuredContent.notePath), 'delivery-note.md');
    assert.ok(dnRes.structuredContent.content.includes('保留自定义合规建议'));
    await assert.rejects(() => fs.access(path.join(projDir, '交付说明.md')));

    // 5p. Batch 2 Module A & B: check categoryCounts / priority preservation + extract_parts_from_outline + advance_stage_gate
    const lateAiChapter = path.join(projDir, 'drafts', '10-第十章-收官思考.md');
    await fs.writeFile(
      lateAiChapter,
      '# 第十章 收官思考\n\n这是一段没有提问也没有数据的平铺引出段落，用来确保开篇触发钩子信号提示。\n\n不仅如此，总而言之，综上所述，不难发现这种规律在现实中屡见不鲜。值得注意的是一些表面现象背后的本质，这意味着我们必须换一个角度看问题。',
      'utf8',
    );
    const catCheck = await callTool('run_check', { project_dir: projDir, version: 'v2' });
    assert.ok(catCheck.structuredContent.checkResult.categoryCounts, 'categoryCounts returned');
    assert.ok(
      catCheck.structuredContent.checkResult.issues.some((iss) => iss.fileName === '10-第十章-收官思考.md' && iss.category && iss.category !== 'long_sentence'),
      'late chapter high-priority AI/hook issue preserved',
    );

    await fs.writeFile(
      path.join(projDir, 'outline.md'),
      [
        '# 全书大纲',
        '',
        '## 第一编 破局篇',
        '- 第2章 闭环方法（约 3000 字）',
        '- 第1章 聚焦重构（约 3000 字）',
        '',
        '## 第二编 升华篇',
        '- 第10章 收官思考（约 3000 字）',
      ].join('\n'),
      'utf8',
    );
    const extractedParts = await callTool('extract_parts_from_outline', { project_dir: projDir, save: true });
    assert.equal(extractedParts.structuredContent.extracted.totalParts, 2);
    assert.equal(extractedParts.structuredContent.parts[0].title, '第一编 破局篇');
    assert.deepEqual(extractedParts.structuredContent.parts[0].lead, [leadPara1, leadPara2], 'preserved existing lead on outline extract');
    assert.ok(extractedParts.structuredContent.parts[1].chapters.includes('10-第十章-收官思考.md'));

    await callTool('update_project_status', { project_dir: projDir, stage: 'Stage 0 选题立项' });
    const gateRes = await callTool('advance_stage_gate', { project_dir: projDir, current_stage_id: '0' });
    assert.equal(gateRes.structuredContent.gateResult.toStage, '1');
    assert.equal(gateRes.structuredContent.activeProject.currentStageId, '1');

    // 6. Reset state
    await callTool('reset_studio_state', {});
    const openFresh = await callTool('open_studio', {});
    assert.equal(openFresh.structuredContent.activeProject, null);
    assert.equal(openFresh.structuredContent.discoveredProjects.length, 0);
  });
});
