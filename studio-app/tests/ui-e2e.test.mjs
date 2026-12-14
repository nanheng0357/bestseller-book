import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { findBrowserExecutable, startStudioBrowserHarness } from './cdp-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.resolve(__dirname, '../dist/server.mjs');
const APP_HTML_PATH = path.resolve(__dirname, '../dist/app.html');

function makePngBuffer() {
  return new Promise((resolve, reject) => {
    const py = spawn('python', [
      '-c',
      'import base64, io; from PIL import Image; b=io.BytesIO(); Image.new("RGB",(240,180),(200,120,70)).save(b,"PNG"); print(base64.b64encode(b.getvalue()).decode())',
    ]);
    let out = '';
    py.stdout.on('data', (d) => { out += d.toString(); });
    py.on('close', (c) => (c === 0 ? resolve(Buffer.from(out.trim(), 'base64')) : reject(new Error('PIL failed'))));
  });
}

test('Real browser CDP + MCP Host UI end-to-end regression suite', async (t) => {
  const browserPath = await findBrowserExecutable();
  if (!browserPath) {
    t.skip('No local Chromium/Chrome/Edge executable found; skipping real-browser UI E2E test.');
    return;
  }

  const h = await startStudioBrowserHarness({
    browserPath,
    serverPath: SERVER_PATH,
    appHtmlPath: APP_HTML_PATH,
    openStudioArgs: {},
  });

  try {
    // 1. 初始空态与立项向导 (T2)
    await h.waitFor(`(doc) => doc.querySelector('#btnHeroNewBook') !== null`, 8000, 'empty hero');
    await h.click('#btnNewBook');
    await h.waitFor(`(doc) => doc.querySelector('#wizBrief') !== null`, 5000, 'new book wizard');

    await h.click('#wizVerV1');
    await h.click('#wizVerV2');
    await h.click('#wizFlyleafEnable');
    const flyleafVisible = await h.evalInStudio(`(doc) => !doc.querySelector('#wizFlyleafPanel').classList.contains('hidden')`);
    assert.equal(flyleafVisible, true);
    await h.click('#wizFlyleafEnable'); // 关闭开关以跳过上传图片继续建项目

    const bookDir = path.join(h.tmpRoot, 'ui-book');
    await h.fill('#wizAuthor', 'UI测试作者');
    await h.fill('#wizBrief', '写一本面向职场人的高产出专注力实战手册，基于真实研究，约10万字。');
    await h.fill('#wizBaseDir', h.tmpRoot);
    await h.fill('#wizFolderName', 'ui-book');
    await h.click('#wizInitOnly');

    await h.waitFor(
      `(doc) => doc.querySelector('#stageBadge')?.textContent?.includes('Stage 0')`,
      10000,
      'project initialized to Stage 0',
    );
    const statusExists = await fs.access(path.join(bookDir, 'STATUS.md')).then(() => true, () => false);
    assert.equal(statusExists, true);

    // 1b. Batch 2 Module B: 点击 Stage 0 门禁按钮直接推进至 Stage 1（如当前已自动展开则直接点门禁）
    const stage0Collapsed = await h.evalInStudio(`(doc) => doc.querySelector('#stageDetail').classList.contains('hidden')`);
    if (stage0Collapsed) {
      await h.click('[data-stage-id="0"]');
    }
    await h.waitFor(`(doc) => doc.querySelector('#btnConfirmGate') !== null`, 5000, 'stage 0 gate button');
    await h.click('#btnConfirmGate');
    await h.waitFor(
      `(doc) => doc.querySelector('#stageBadge')?.textContent?.includes('Stage 1')`,
      8000,
      'gate advanced directly to Stage 1',
    );

    // 2. 注入两章含重复段/小节/引文/插图/口播稿 + outline.md，刷新项目
    const dupPara = '换句话说，认知过载往往来源于频繁毫无保护的任务切换，这种注意力残留会持续削弱后续工作一小时内的深度推理质量。';
    await fs.writeFile(
      path.join(bookDir, 'drafts', '01-第一章-闭环方法.md'),
      `# 第一章 闭环方法\n\n导语包含一条已核实引文【S001】以及一个[待核实]标记。\n\n## 第一节 核心机制\n\n${dupPara}\n\n## 第二节 行动清单\n\n行动步骤说明。\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(bookDir, 'drafts', '02-第二章-节奏管理.md'),
      `# 第二章 节奏管理\n\n${dupPara}\n\n换句话说，保护整块时间比忙碌更重要。\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(bookDir, 'sources.txt'),
      '# 来源登记表\nS001 | 注意力残留效应实验结论 | Leroy 2009 | 已核实\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(bookDir, 'outline.md'),
      '# 全书大纲\n\n## 第一编 专注破局\n- 第1章 闭环方法（约 3000 字）\n- 第2章 节奏管理（约 3000 字）\n',
      'utf8',
    );
    await fs.writeFile(path.join(bookDir, 'drafts', 'figs', 'diagram.png'), await makePngBuffer());
    await fs.mkdir(path.join(bookDir, 'exports', 'oral-scripts'), { recursive: true });
    await fs.writeFile(
      path.join(bookDir, 'exports', 'oral-scripts', '01-第一章-闭环方法-oral.md'),
      '# 第一章 领读口播稿\n\n今天我们来拆解深度专注的底层方法。' + '口播文稿内容。'.repeat(25),
      'utf8',
    );
    await fs.mkdir(path.join(bookDir, 'exports', 'promo'), { recursive: true });
    await fs.writeFile(path.join(bookDir, 'exports', 'promo', 'quote-card.png'), await makePngBuffer());

    await h.click('#btnRefresh');
    await h.waitFor(
      `(doc) => doc.querySelector('#sidebarSubtext')?.textContent?.includes('2 章已写')`,
      10000,
      'refreshed overview charts (2 chapters)',
    );

    // 校验概览 SVG 真实渲染非零尺寸且 Stage 流水线节点可展开
    const overviewSvgBoxes = await h.evalInStudio(`(doc) => {
      return Array.from(doc.querySelectorAll('#tab-overview svg')).map((s) => {
        const r = s.getBoundingClientRect();
        return { w: r.width, h: r.height };
      });
    }`);
    assert.ok(overviewSvgBoxes.length >= 2 && overviewSvgBoxes.every((b) => b.w > 0 && b.h > 0));

    // 2b. 固定左侧栏独立滚动 + 自动刷新静默同步 + Stage 2 产物内嵌阅览与 AI 建议提交
    const scrollCheck = await h.evalInStudio(`(doc) => {
      const side = doc.querySelector('.sidebar');
      const main = doc.querySelector('.main-area');
      const topBefore = side.getBoundingClientRect().top;
      main.scrollTop = 360;
      const topAfter = side.getBoundingClientRect().top;
      const scrolled = main.scrollTop;
      main.scrollTop = 0;
      return { topBefore, topAfter, scrolled };
    }`);
    assert.ok(scrollCheck.scrolled > 0, 'right main-area scrolled independently');
    assert.ok(Math.abs(scrollCheck.topAfter - scrollCheck.topBefore) <= 1, 'left sidebar stayed fixed while main-area scrolled');

    const autoRefreshInitial = await h.evalInStudio(`(doc) => doc.querySelector('#btnAutoRefresh')?.classList.contains('active')`);
    assert.equal(autoRefreshInitial, true);

    await h.click('[data-stage-id="2"]');
    await h.waitFor(`(doc) => doc.querySelector('[data-stage-file-idx="0"]') !== null`, 5000, 'stage 2 artifact link');
    await h.click('[data-stage-file-idx="0"]');
    await h.waitFor(
      `(doc) => doc.querySelector('#stagePreviewBody')?.innerText.includes('第一编 专注破局') && doc.querySelector('#stageSuggestionInput') !== null && doc.querySelector('#btnConfirmGate') !== null`,
      8000,
      'inline stage artifact preview and suggestion box',
    );
    await h.fill('#stageSuggestionInput', '请补充第三节实操检查清单。');
    await h.click('#btnSubmitStageFeedback');
    await h.waitFor(
      `(doc, win) => Array.isArray(win.parent.__sentMessages) && win.parent.__sentMessages.length > 0`,
      5000,
      'AI revision prompt sent from stage feedback box',
    );
    const sentMsgs = await h.evalHost('window.__sentMessages');
    const lastSentText = JSON.stringify(sentMsgs[sentMsgs.length - 1]);
    assert.ok(lastSentText.includes('outline.md') && lastSentText.includes('请补充第三节实操检查清单'));

    // 模拟磁盘文件被 AI 修改后触发窗口聚焦自动刷新，校验 Stage 预览自动更新
    await fs.writeFile(
      path.join(bookDir, 'outline.md'),
      '# 全书大纲\n\n## 第一编 专注破局\n- 第1章 闭环方法（约 3000 字）\n- 第2章 节奏管理（约 3000 字）\n\n## 补充实战清单\n已根据建议补充。',
      'utf8',
    );
    await h.evalInStudio(`(_doc, win) => { win.dispatchEvent(new Event('focus')); }`);
    await h.waitFor(
      `(doc) => doc.querySelector('#stagePreviewBody')?.innerText.includes('已根据建议补充')`,
      8000,
      'auto refresh updated inline preview on focus',
    );

    await h.click('[data-stage-id="3"]');
    await h.waitFor(`(doc) => !doc.querySelector('#stageDetail').classList.contains('hidden')`, 5000, 'stage detail');

    // 3. 章节 Tab + 内联分栏编辑器 + 出版块快插菜单自动关闭 (T3)
    await h.click('.tab-btn[data-tab="chapters"]');
    await h.waitFor(`(doc) => !doc.querySelector('#tab-chapters').classList.contains('hidden')`, 5000, 'chapters tab');
    await h.click('[data-inline-idx="0"][data-kind="draft"]');
    await h.waitFor(`(doc) => doc.querySelector('#inlineEditorArea') !== null`, 8000, 'inline editor');

    const initCharsText = await h.evalInStudio(`(doc) => doc.querySelector('#editorCharCount').textContent`);
    // 打开出版块快插菜单，再点击空白区验证自动关闭
    await h.click('#btnEditorSnippetMenu');
    const menuOpen = await h.evalInStudio(`(doc) => !doc.querySelector('#editorSnippetMenu').classList.contains('hidden')`);
    assert.equal(menuOpen, true);
    await h.click('#editorCharCount');
    const menuAutoClosed = await h.evalInStudio(`(doc) => doc.querySelector('#editorSnippetMenu').classList.contains('hidden')`);
    assert.equal(menuAutoClosed, true);

    // 再次打开并插入「核心洞见金句框」，校验字数增长并保存
    await h.click('#btnEditorSnippetMenu');
    await h.click('[data-ed-tpl="insight"]');
    const afterCharsText = await h.evalInStudio(`(doc) => doc.querySelector('#editorCharCount').textContent`);
    assert.notEqual(afterCharsText, initCharsText);
    await h.click('#btnEditorSave');
    await h.waitFor(`(doc) => doc.querySelector('#modalBackdrop').classList.contains('hidden')`, 8000, 'editor saved & closed');
    const ch1Disk = await fs.readFile(path.join(bookDir, 'drafts', '01-第一章-闭环方法.md'), 'utf8');
    assert.ok(ch1Disk.includes('核心洞见'));

    // 4. 审稿 Tab + Batch 2 告警分级筛选 + 跨章查重与口头禅透视 (Z2 + Module A)
    await h.click('.tab-btn[data-tab="check"]');
    await h.waitFor(`(doc) => !doc.querySelector('#tab-check').classList.contains('hidden')`, 5000, 'check tab');
    await h.click('#btnRunCheck');
    await h.waitFor(
      `(doc) => doc.querySelectorAll('#tab-check .issue-row').length > 0 && doc.querySelector('[data-filter-issue="high"]') !== null && doc.querySelector('[data-filter-issue="ai_flavor"]') !== null`,
      10000,
      'check issues & category pills rendered',
    );
    await h.click('[data-filter-issue="all"]');
    await h.waitFor(`(doc) => doc.querySelectorAll('#tab-check .issue-row').length > 0`, 5000, 'all category filter');

    await h.click('#btnStyleDiagnostics');
    await h.waitFor(`(doc) => doc.querySelectorAll('[data-diag-tab]').length === 2`, 10000, 'style diagnostics modal');
    const dupCount = await h.evalInStudio(`(doc) => doc.querySelectorAll('[data-diag-ed-a]').length`);
    assert.ok(dupCount >= 1);
    await h.click('[data-diag-tab="phrases"]');
    await h.waitFor(`(doc) => doc.querySelector('[data-add-aiflavor]') !== null`, 5000, 'phrases tab');
    await h.click('[data-add-aiflavor="0"]');
    await h.waitFor(`(doc) => doc.querySelector('#modalBody').innerText.includes('已在词库')`, 8000, 'added to ai_flavor');
    await h.click('#btnDiagClose');
    const aiFlavorTxt = await fs.readFile(path.join(bookDir, 'ai_flavor.txt'), 'utf8');
    assert.ok(aiFlavorTxt.includes('换句话说'));

    // 5. 登记簿 Tab + sources 反向索引 + 行内编辑 + 规则沙盒 (W + Z3)
    await h.click('.tab-btn[data-tab="registries"]');
    await h.waitFor(`(doc) => doc.querySelectorAll('[data-jump-cite-line]').length >= 1`, 8000, 'sources backlink badge');
    await h.click('[data-edit-reg-row="sources"]');
    await h.waitFor(`(doc) => doc.querySelector('#editRegC3') !== null`, 5000, 'edit registry modal');
    await h.fill('#editRegC3', 'Leroy 2009 (已复核更新)');
    await h.click('#btnEditRegSave');
    await h.waitFor(`(doc) => doc.querySelector('#modalBackdrop').classList.contains('hidden')`, 8000, 'saved source row');
    const srcDisk = await fs.readFile(path.join(bookDir, 'sources.txt'), 'utf8');
    assert.ok(srcDisk.includes('Leroy 2009 (已复核更新)'));

    await h.click('[data-reg-kind="ai_flavor"]');
    await h.waitFor(`(doc) => doc.querySelector('#tab-registries').innerText.includes('换句话说')`, 5000, 'ai_flavor tab');
    await h.click('[data-reg-kind="jargon"]');
    await h.click('#btnWordlistSandbox');
    await h.fill('#sbSampleText', '换句话说，今天先聊到这。');
    await h.click('#btnRunSandbox');
    await h.waitFor(`(doc) => doc.querySelectorAll('.sandbox-hit-ai_flavor').length >= 1`, 8000, 'sandbox hit highlight');
    await h.click('#btnSbClose');

    // 6. 视觉 Tab + 按 ## 小节精准插图 (X)
    await h.click('.tab-btn[data-tab="visuals"]');
    await h.waitFor(`(doc) => doc.querySelector('[data-preview-img="0"]') !== null`, 10000, 'visuals loaded');
    await h.click('[data-preview-img="0"]');
    await h.waitFor(
      `(doc) => {
        const opts = Array.from(doc.querySelectorAll('#insTargetSec option'));
        return opts.some((o) => o.textContent.includes('第一节 核心机制')) && doc.querySelector('#imgRedrawFeedback') !== null && doc.querySelector('#btnImgFreshRedraw') !== null;
      }`,
      8000,
      'chapter sections & single-image redraw panel loaded',
    );
    await h.fill('#imgRedrawFeedback', '去掉多余边框，改画极简概念图案。');
    await h.click('#btnImgRefineRedraw');
    await h.waitFor(`(doc) => doc.querySelector('#modalBackdrop').classList.contains('hidden')`, 5000, 'redraw prompt dispatched');
    const msgsAfterRedraw = await h.evalHost('window.__sentMessages');
    assert.ok(JSON.stringify(msgsAfterRedraw[msgsAfterRedraw.length - 1]).includes('极简概念图案'));

    // 重新点开预览并插入到章节
    await h.click('[data-preview-img="0"]');
    await h.waitFor(
      `(doc) => {
        const opts = Array.from(doc.querySelectorAll('#insTargetSec option'));
        return opts.some((o) => o.textContent.includes('第一节 核心机制'));
      }`,
      8000,
      'chapter sections reloaded for insert',
    );
    await h.select('#insMode', 'after_heading');
    await h.click('#btnDoInsertFig');
    await h.waitFor(`(doc) => doc.querySelector('#modalBackdrop').classList.contains('hidden')`, 8000, 'fig inserted');
    const ch1AfterFig = await fs.readFile(path.join(bookDir, 'drafts', '01-第一章-闭环方法.md'), 'utf8');
    assert.ok(ch1AfterFig.includes('![diagram](figs/diagram.png)'));

    // 6b. 自由封面生成区（无预设锁定）+ 智能双引擎配图设计器弹窗 + 总览对比图弹窗 + 分编编导语保存
    const coverPresetBtns = await h.evalInStudio(`(doc) => doc.querySelectorAll('[data-style-preset]').length`);
    assert.equal(coverPresetBtns, 0, 'hardcoded cover presets removed');
    const hasCoverFeedback = await h.evalInStudio(`(doc) => Boolean(doc.querySelector('#visCoverFeedback') && doc.querySelector('#btnGenCoverFull'))`);
    assert.equal(hasCoverFeedback, true);

    await h.click('[data-gen-chap-fig="0"]');
    await h.waitFor(`(doc) => doc.querySelector('#figEngineSel')?.value === 'auto' && doc.querySelectorAll('#figArchetypeSel option').length === 7`, 5000, 'smart auto dual-engine fig modal');
    await h.click('#figPromptSend');
    await h.waitFor(`(doc) => doc.querySelector('#modalBackdrop').classList.contains('hidden')`, 5000, 'smart fig prompt dispatched cleanly even when fields empty');

    await h.click('#btnComposeOverview');
    await h.waitFor(`(doc) => doc.querySelector('#btnOvClose') !== null`, 15000, 'overview modal');
    await h.click('#btnOvClose');
    await h.waitFor(`(doc) => doc.querySelector('#modalBackdrop').classList.contains('hidden')`, 5000, 'overview modal closed');

    await h.click('.tab-btn[data-tab="chapters"]');
    await h.waitFor(`(doc) => doc.querySelector('#btnManageParts') !== null`, 5000, 'chapters tab');
    await h.click('#btnManageParts');
    await h.waitFor(`(doc) => doc.querySelector('#btnExtractPartsOutline') !== null`, 5000, 'extract parts button');
    await h.click('#btnExtractPartsOutline');
    await h.waitFor(
      `(doc) => doc.querySelector('[data-part-title="0"]')?.value === '第一编 专注破局'`,
      8000,
      'parts synced from outline.md',
    );
    await h.fill('[data-part-lead="0"]', 'E2E 编导语首段。\n\nE2E 编导语次段。');
    await h.click('#btnPartsSave');
    await h.waitFor(`(doc) => doc.querySelector('#modalBackdrop').classList.contains('hidden')`, 8000, 'parts lead saved');
    const savedMeta = JSON.parse(await fs.readFile(path.join(bookDir, 'book-meta.json'), 'utf8'));
    assert.deepEqual(savedMeta.parts[0].lead, ['E2E 编导语首段。', 'E2E 编导语次段。']);

    // 7. 交付 Tab + Preflight + 衍生资产库 + 一键初始化恢复空态 (V + Z4)
    await h.click('.tab-btn[data-tab="deliver"]');
    await h.waitFor(`(doc) => doc.querySelector('#btnPreflight') !== null`, 8000, 'deliver tab');
    await h.click('#btnPreflight');
    await h.waitFor(`(doc) => doc.querySelectorAll('.preflight-row').length === 7`, 8000, 'preflight 7 rows');
    await h.click('#btnPfClose');

    await h.click('#btnDerivativeAssets');
    await h.waitFor(
      `(doc) => doc.querySelector('#modalBody').innerText.includes('01-第一章-闭环方法-oral.md')`,
      8000,
      'derivative assets modal',
    );
    await h.click('#btnDerClose');

    await h.click('#btnResetStudio');
    await h.waitFor(`(doc) => doc.querySelector('#btnResetConfirm') !== null`, 5000, 'reset confirm modal');
    await h.click('#btnResetConfirm');
    await h.waitFor(
      `(doc) => doc.querySelector('#stageBadge')?.textContent?.includes('未加载项目') && doc.querySelector('#btnHeroNewBook') !== null`,
      8000,
      'studio reset to fresh state',
    );

    // 8. 全程零未捕获异常与 console.error
    const errs = h.getErrors();
    assert.deepEqual(errs.runtimeErrors, []);
    assert.deepEqual(errs.consoleErrors, []);
  } finally {
    await h.close();
  }
});
