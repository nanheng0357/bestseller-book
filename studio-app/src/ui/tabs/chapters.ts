import { bindChartTooltips, inferShortLabelFromName } from '../charts.js';
import { closeModal, openInlineEditor, openModal, openPartsManagerModal } from '../modals.js';
import { openGlobalReplaceModal, openOutlineComparisonModal } from '../p3modals.js';
import { openNewChapterModal, openRenameChapterModal } from '../p4modals.js';
import { openDraftSnapshotsModal, openReorderChaptersModal } from '../p5modals.js';
import { el, escapeHtml, openFileInAuxPane, sendPromptToChat, state } from '../state.js';
import type { BookMeta, ChapterInfo } from '../types.js';

export function buildSingleChapterRowHtml(c: ChapterInfo, origIdx: number, maxChars: number, bm?: BookMeta): string {
  const pct = Math.max(3, Math.round((c.chars / maxChars) * 100));
  const imgCount = c.imageCount ?? 0;
  const minT = bm?.minChapterChars ?? 0;
  const maxT = bm?.maxChapterChars ?? 0;
  const rangeBadge =
    minT > 0 && c.chars < minT
      ? `<span class="badge badge-warn">偏瘦 (&lt;${minT})</span>`
      : maxT > 0 && c.chars > maxT
        ? `<span class="badge badge-err">超长 (&gt;${maxT})</span>`
        : '';
  return `
    <div class="chapter-row">
      <div class="chapter-main">
        <div class="chapter-title">${escapeHtml(c.title)}</div>
        <div class="chapter-sub">${escapeHtml(c.file)} · ${c.chars.toLocaleString('zh-CN')} 字${c.briefFile ? ` · 简报 ${escapeHtml(c.briefFile)}` : ''}</div>
        <div class="chapter-bar-track"><div class="chapter-bar-fill" style="width:${pct}%"></div></div>
      </div>
      <div class="controls">
        ${rangeBadge}
        ${imgCount > 0 ? `<span class="badge badge-ok">配图 ${imgCount}</span>` : ''}
        ${c.hasTodoMark ? '<span class="badge badge-warn">含 [待核实]</span>' : ''}
        ${c.briefPath ? `<button class="btn" data-inline-idx="${origIdx}" data-kind="brief" type="button">简报</button>` : ''}
        <button class="btn" data-inline-idx="${origIdx}" data-kind="draft" type="button">阅读/编辑</button>
        <button class="btn" data-rename-idx="${origIdx}" type="button">改名</button>
        <button class="btn" data-open-idx="${origIdx}" data-kind="draft" type="button">侧边栏</button>
        <select class="select" data-chap-ai-idx="${origIdx}" style="max-width:136px; min-height:28px; padding:3px 8px; font-size:11px;" aria-label="单章 AI 快捷指令">
          <option value="">AI 快捷指令 ▾</option>
          <option value="write">按简报写/扩写</option>
          <option value="deai">${state.version === 'v2' ? '31点去AI味精修' : '去AI味润色'}</option>
          <option value="todo">核查 [待核实] 标记</option>
          <option value="oral">提炼口播/领读脚本</option>
        </select>
      </div>
    </div>
  `;
}

/* ==================== Tab 2: 章节与简报 ==================== */
export function renderChaptersTab() {
  const root = el('tab-chapters');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目。</div>`;
    return;
  }

  if (p.chapters.length === 0 && p.extraBriefs.length === 0) {
    root.innerHTML = `<div class="empty-state">当前项目的 drafts/ 与 briefs/ 目录暂无文稿。</div>`;
    return;
  }

  const maxChars = Math.max(1, ...p.chapters.map((c) => c.chars));
  const q = state.chapterSearch.trim().toLowerCase();
  const filteredChapters = p.chapters.filter(
    (c) => !q || `${c.title} ${c.file}`.toLowerCase().includes(q),
  );
  const bm = p.bookMeta;
  const parts = bm?.parts ?? [];

  const matrixCells = p.chapters
    .map((c, idx) => {
      const label = c.shortLabel || inferShortLabelFromName(c.file, idx);
      const hasFig = (c.imageCount ?? 0) > 0;
      const tip = `<strong>${escapeHtml(c.title)}</strong><br/>字数：${c.chars.toLocaleString('zh-CN')} 字<br/>简报：${c.briefFile ? '✓ 已关联' : '× 缺简报'}<br/>配图：${hasFig ? `✓ ${c.imageCount} 张` : '× 暂无'}<br/>核实：${c.hasTodoMark ? '含 [待核实]' : '洁净'}`;
      return `
        <div class="matrix-cell" data-matrix-chap="${idx}" data-tip="${escapeHtml(tip)}">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong style="font-size:11.5px;">${label === '序' || label === '跋' ? label : `第${label}章`}</strong>
            <span style="font-size:10px; color:var(--ink-muted);">${(c.chars / 1000).toFixed(1)}k</span>
          </div>
          <div class="matrix-dots">
            <span class="m-dot ${c.briefPath ? 'ok' : ''}" title="写作简报"></span>
            <span class="m-dot ${hasFig ? 'fig' : ''}" title="正文配图"></span>
            <span class="m-dot ${c.hasTodoMark ? 'warn' : 'ok'}" title="核实洁净"></span>
          </div>
        </div>
      `;
    })
    .join('');

  let chaptersListHtml = '';
  if (state.chapterGroupByPart && parts.length > 0) {
    const groupedSet = new Set<string>();
    const groupBlocks = parts
      .map((pt) => {
        const chapsInPart = filteredChapters.filter((c) => pt.chapters.includes(c.file));
        pt.chapters.forEach((f) => groupedSet.add(f));
        const partAll = p.chapters.filter((c) => pt.chapters.includes(c.file));
        const partWords = partAll.reduce((a, b) => a + b.chars, 0);
        if (q && chapsInPart.length === 0) return '';
        return `
          <div class="part-group-box">
            <div class="part-group-head">
              <strong>@part ${escapeHtml(pt.title)}</strong>
              <span class="badge badge-copper">${partAll.length} 章 · ${partWords.toLocaleString('zh-CN')} 字</span>
            </div>
            ${
              chapsInPart.length > 0
                ? chapsInPart.map((c) => buildSingleChapterRowHtml(c, p.chapters.indexOf(c), maxChars, bm)).join('')
                : '<div style="font-size:11px; color:var(--ink-muted); padding:4px;">该分编下暂未分配章节</div>'
            }
          </div>
        `;
      })
      .filter(Boolean);
    const ungrouped = filteredChapters.filter((c) => !groupedSet.has(c.file));
    if (ungrouped.length > 0) {
      groupBlocks.push(`
        <div class="part-group-box">
          <div class="part-group-head">
            <strong>未分配分编章节（序 / 跋 / 独立章节）</strong>
            <span class="badge">${ungrouped.length} 篇</span>
          </div>
          ${ungrouped.map((c) => buildSingleChapterRowHtml(c, p.chapters.indexOf(c), maxChars, bm)).join('')}
        </div>
      `);
    }
    chaptersListHtml = groupBlocks.join('');
  } else {
    chaptersListHtml = filteredChapters
      .map((c) => buildSingleChapterRowHtml(c, p.chapters.indexOf(c), maxChars, bm))
      .join('');
  }

  const extraBriefRows = p.extraBriefs
    .filter((b) => !q || `${b.title} ${b.file}`.toLowerCase().includes(q))
    .map((b) => {
      const origIdx = p.extraBriefs.indexOf(b);
      return `
      <div class="chapter-row">
        <div class="chapter-main">
          <div class="chapter-title">[仅简报] ${escapeHtml(b.title)}</div>
          <div class="chapter-sub">${escapeHtml(b.file)}</div>
        </div>
        <div class="controls">
          <button class="btn" data-extra-brief="${origIdx}" type="button">打开简报</button>
        </div>
      </div>
    `;
    })
    .join('');

  root.innerHTML = `
    <div class="subcard" style="margin-bottom:14px;">
      <div class="subcard-title">
        <span>章节生产状态条带矩阵（点击卡片快速阅读）</span>
        <div class="controls" style="font-size:11px; color:var(--ink-soft);">
          <span style="display:inline-flex;align-items:center;gap:4px;"><span class="m-dot ok"></span>简报/洁净</span>
          <span style="display:inline-flex;align-items:center;gap:4px;"><span class="m-dot fig"></span>已配图</span>
          <span style="display:inline-flex;align-items:center;gap:4px;"><span class="m-dot warn"></span>待核实</span>
        </div>
      </div>
      <div class="matrix-strip">${matrixCells}</div>
    </div>

    <div class="subcard">
      <div class="subbar">
        <div class="controls">
          <input id="chapterSearchInput" class="input" type="text" placeholder="筛选章节标题或文件名..." value="${escapeHtml(state.chapterSearch)}" />
          <span class="badge">显示 ${filteredChapters.length} / ${p.chapters.length} 章</span>
          ${
            parts.length > 0
              ? `<button id="btnTogglePartGroup" class="btn" type="button" style="min-height:28px; padding:3px 10px;">${state.chapterGroupByPart ? '切为扁平列表' : '按 @part 分编查看'}</button>`
              : ''
          }
        </div>
        <div class="controls">
          <button id="btnNewChapter" class="btn btn-primary" type="button">+ 新建章节</button>
          <button id="btnReorderChapters" class="btn" type="button">章序重排</button>
          <button id="btnDraftSnapshots" class="btn" type="button">草稿快照</button>
          <button id="btnOutlineCompare" class="btn" type="button">
            大纲对照${(p.outlineComparison?.missingCount || 0) + (p.outlineComparison?.warningCount || 0) > 0 ? ` (${(p.outlineComparison?.missingCount || 0) + (p.outlineComparison?.warningCount || 0)})` : ''}
          </button>
          <button id="btnChapterGlobalReplace" class="btn" type="button">全书批量替换</button>
          <button id="btnManageParts" class="btn" type="button">分编编排 (@part)</button>
          <span class="badge badge-copper">总计 ${p.stats.totalChars.toLocaleString('zh-CN')} 字</span>
        </div>
      </div>
      <div class="chapter-list">${chaptersListHtml}${extraBriefRows}</div>
    </div>
  `;

  el<HTMLInputElement>('chapterSearchInput').addEventListener('input', (e) => {
    state.chapterSearch = (e.target as HTMLInputElement).value;
    renderChaptersTab();
    const inp = document.getElementById('chapterSearchInput') as HTMLInputElement | null;
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  });

  root.querySelectorAll<HTMLElement>('[data-matrix-chap]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const idx = Number(cell.dataset.matrixChap);
      const item = p.chapters[idx];
      if (item) openInlineEditor(item.path, item.title);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-inline-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.inlineIdx);
      const kind = btn.dataset.kind;
      const item = p.chapters[idx];
      if (!item) return;
      const target = kind === 'brief' ? item.briefPath : item.path;
      const label = kind === 'brief' ? `写作简报 · ${item.file}` : item.title;
      if (target) openInlineEditor(target, label);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-open-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.openIdx);
      const kind = btn.dataset.kind;
      const item = p.chapters[idx];
      if (!item) return;
      const target = kind === 'brief' ? item.briefPath : item.path;
      if (target) openFileInAuxPane(target);
    });
  });

  document.getElementById('btnNewChapter')?.addEventListener('click', () => openNewChapterModal(p));
  document.getElementById('btnReorderChapters')?.addEventListener('click', () => openReorderChaptersModal(p));
  document.getElementById('btnDraftSnapshots')?.addEventListener('click', () => openDraftSnapshotsModal(p));
  document.getElementById('btnOutlineCompare')?.addEventListener('click', () => openOutlineComparisonModal(p));
  root.querySelectorAll<HTMLButtonElement>('[data-rename-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = p.chapters[Number(btn.dataset.renameIdx)];
      if (item) openRenameChapterModal(p, item.file);
    });
  });
  document.getElementById('btnChapterGlobalReplace')?.addEventListener('click', () => openGlobalReplaceModal(p.projectDir, 'custom'));
  document.getElementById('btnManageParts')?.addEventListener('click', () => openPartsManagerModal(p));
  document.getElementById('btnTogglePartGroup')?.addEventListener('click', () => {
    state.chapterGroupByPart = !state.chapterGroupByPart;
    renderChaptersTab();
  });

  root.querySelectorAll<HTMLSelectElement>('[data-chap-ai-idx]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const action = sel.value;
      const idx = Number(sel.dataset.chapAiIdx);
      sel.value = '';
      const item = p.chapters[idx];
      if (!item || !action) return;
      let prompt = '';
      if (action === 'write') {
        prompt = `请按 ${state.version.toUpperCase()} 规范为项目 ${p.projectDir} 撰写或扩写章节「${item.title}」（${item.file}）${item.briefFile ? `，严格遵循写作简报 ${item.briefFile} 的钩子、论点与案例清单` : ''}，直接写入 drafts/${item.file}。`;
      } else if (action === 'deai') {
        prompt = `请对项目 ${p.projectDir} 的章节 drafts/${item.file} 执行 ${state.version === 'v2' ? '31 点全量去 AI 味结构级改写与终稿润色' : '20 组去 AI 味润色'}，保留全部真实事实引文【Sxxx】，改写后直接写回原文件。`;
      } else if (action === 'oral') {
        const stem = item.file.replace(/\.(md|txt)$/i, '');
        prompt = `请读取项目 ${p.projectDir} 的章节 drafts/${item.file}，提炼一篇时长约 3 分钟（约 650–800 字）的真诚自然口播/新书领读逐字稿（含开篇金句钩子、核心方法拆解、结尾互动引导，适合直接导入 chuyi-oral-voice 口播配音或 hyperframes 短视频脚本文案），保存至 ${p.projectDir}/exports/oral-scripts/${stem}-oral.md。`;
      } else {
        prompt = `请逐条核查项目 ${p.projectDir} 的章节 drafts/${item.file} 中所有 [待核实] 标记与引文来源，若核实通过请更新 sources.txt 并替换正文标记。`;
      }
      if (state.canMessage) {
        sendPromptToChat(prompt);
      } else {
        openModal(
          `单章 AI 指令 · ${item.file}`,
          `<textarea id="chapAiPromptCopy" class="textarea-brief" readonly>${escapeHtml(prompt)}</textarea>`,
          `<button id="btnCopyChapAi" class="btn btn-primary" type="button">复制指令</button><button id="btnCloseChapAi" class="btn" type="button">关闭</button>`,
        );
        el('btnCloseChapAi').addEventListener('click', closeModal);
        el('btnCopyChapAi').addEventListener('click', async () => {
          await navigator.clipboard.writeText(prompt).catch(() => undefined);
          el('btnCopyChapAi').textContent = '已复制 ✓';
        });
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-extra-brief]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.extraBrief);
      const item = p.extraBriefs[idx];
      if (item) openFileInAuxPane(item.path);
    });
  });

  bindChartTooltips(root);
}

/* ==================== Tab 3: 脚本审稿 + 去 AI 味图表 ==================== */
