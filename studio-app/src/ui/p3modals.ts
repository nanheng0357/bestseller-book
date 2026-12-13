import { closeModal, openModal } from './modals.js';
import { actions, app, el, escapeHtml, formatBytes, openFileInAuxPane, sendPromptToChat, showBanner, state } from './state.js';
import type { BlurbPackage, GlobalReplaceMatch, ProjectOverview } from './types.js';

function countNoSpaceChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

/* ==================== Module A4: 精装 HTML 电子书内嵌试读器 ==================== */
export async function openHtmlReaderModal(projectDir: string, filePath: string, titleLabel: string) {
  openModal(
    `精装 HTML 试读器 · ${titleLabel}`,
    `<div class="empty-state">正在读取电子书内容，请稍候...</div>`,
    `<button id="btnHtmlReaderClose" class="btn" type="button">关闭</button>`,
  );
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  el('btnHtmlReaderClose').addEventListener('click', () => {
    dialog?.classList.remove('modal-wide');
    closeModal();
  });

  try {
    const res = await app.callServerTool({
      name: 'read_html_preview',
      arguments: { project_dir: projectDir, file_path: filePath },
    });
    const sc = res.structuredContent as { fileName?: string; sizeBytes?: number; content?: string } | undefined;
    const htmlContent = sc?.content || '';
    if (!htmlContent) {
      throw new Error('未能读取到 HTML 内容');
    }

    let viewportMode: 'mobile' | 'desktop' = 'mobile';

    openModal(
      `精装 HTML 试读器 · ${sc?.fileName || titleLabel}`,
      `
        <div class="subbar" style="margin-bottom:10px;">
          <div class="controls">
            <div class="seg-group">
              <button id="btnReaderMobile" class="seg-btn active" type="button">手机仿真 (390px)</button>
              <button id="btnReaderDesktop" class="seg-btn" type="button">桌面宽屏</button>
            </div>
            <span class="badge badge-ok">${formatBytes(sc?.sizeBytes)}</span>
          </div>
          <div class="controls">
            <span style="font-size:11px; color:var(--ink-muted);">支持内置目录、纸色切换与手写表格交互</span>
          </div>
        </div>
        <div class="reader-stage">
          <div id="readerViewportShell" class="phone-shell">
            <iframe id="htmlReaderIframe" class="reader-iframe" sandbox="allow-scripts allow-same-origin" title="HTML Ebook Preview"></iframe>
          </div>
        </div>
      `,
      `
        <button id="btnReaderAuxOpen" class="btn" type="button">侧边栏打开原文件</button>
        <button id="btnHtmlReaderDone" class="btn btn-primary" type="button">完成试读</button>
      `,
    );

    const frame = el<HTMLIFrameElement>('htmlReaderIframe');
    frame.srcdoc = htmlContent;

    const btnMob = el('btnReaderMobile');
    const btnDesk = el('btnReaderDesktop');
    const shell = el('readerViewportShell');
    const applyViewport = (mode: 'mobile' | 'desktop') => {
      viewportMode = mode;
      btnMob.classList.toggle('active', mode === 'mobile');
      btnDesk.classList.toggle('active', mode === 'desktop');
      shell.className = viewportMode === 'mobile' ? 'phone-shell' : 'desktop-shell';
    };
    btnMob.addEventListener('click', () => applyViewport('mobile'));
    btnDesk.addEventListener('click', () => applyViewport('desktop'));
    el('btnReaderAuxOpen').addEventListener('click', () => openFileInAuxPane(filePath));
    el('btnHtmlReaderDone').addEventListener('click', () => {
      dialog?.classList.remove('modal-wide');
      closeModal();
    });
  } catch (err) {
    openModal(
      `试读加载失败`,
      `<div class="toast" style="background:#fff4ef; color:#8f2d1b;"><span>${escapeHtml(err instanceof Error ? err.message : String(err))}</span></div>`,
      `<button id="btnReaderErrClose" class="btn" type="button">关闭</button>`,
    );
    el('btnReaderErrClose').addEventListener('click', () => {
      dialog?.classList.remove('modal-wide');
      closeModal();
    });
  }
}

/* ==================== Module B: 跨章节术语统一与安全批量替换 ==================== */
export function openGlobalReplaceModal(projectDir: string, initialMode: 'terms' | 'custom' = 'terms') {
  let mode: 'terms' | 'custom' = initialMode;
  let searchPattern = '';
  let replaceText = '';
  let isRegex = false;
  let caseSensitive = false;
  let matches: GlobalReplaceMatch[] = [];
  let selectedIds = new Set<string>();
  let rulesSummary: string[] = [];
  let hasUndoBackup = false;
  let truncated = false;
  let scanned = false;

  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');

  const closeAndRestore = () => {
    dialog?.classList.remove('modal-wide');
    closeModal();
  };

  async function runPreview() {
    const res = await app.callServerTool({
      name: 'preview_global_replace',
      arguments: {
        project_dir: projectDir,
        mode,
        search_pattern: mode === 'custom' ? searchPattern : undefined,
        replace_text: mode === 'custom' ? replaceText : undefined,
        is_regex: mode === 'custom' ? isRegex : undefined,
        case_sensitive: mode === 'custom' ? caseSensitive : undefined,
      },
    });
    const sc = res.structuredContent as {
      matches?: GlobalReplaceMatch[];
      rulesSummary?: string[];
      hasUndoBackup?: boolean;
      truncated?: boolean;
    } | undefined;
    matches = sc?.matches || [];
    rulesSummary = sc?.rulesSummary || [];
    hasUndoBackup = Boolean(sc?.hasUndoBackup);
    truncated = Boolean(sc?.truncated);
    selectedIds = new Set(matches.map((m) => m.id));
    scanned = true;
    renderReplaceModal();
  }

  function renderReplaceModal() {
    const listHtml = !scanned
      ? `<div class="empty-state">请选择模式并点击「扫描预览」查看 drafts/ 逐行替换差异，确认无误后再写入磁盘。</div>`
      : matches.length === 0
        ? `<div class="empty-state">未在 drafts/ 中检测到需要替换的匹配项。${mode === 'terms' ? '（请确认 terms.txt 中包含「标准词=别名」规则）' : ''}</div>`
        : `
          <div class="subbar" style="margin-bottom:6px;">
            <div class="controls">
              <span class="badge badge-copper">共匹配 ${matches.length} 行${truncated ? '（仅显示前 300 处）' : ''}</span>
              <span class="badge badge-ok">已勾选 ${selectedIds.size} 项</span>
            </div>
            <div class="controls">
              <button id="btnGrpSelAll" class="btn" type="button" style="min-height:26px; padding:2px 8px; font-size:11px;">全选</button>
              <button id="btnGrpSelNone" class="btn" type="button" style="min-height:26px; padding:2px 8px; font-size:11px;">全不选</button>
            </div>
          </div>
          <div class="diff-list">
            ${matches
              .map(
                (m) => `
              <label class="diff-row" style="cursor:pointer;">
                <input type="checkbox" data-diff-id="${escapeHtml(m.id)}" ${selectedIds.has(m.id) ? 'checked' : ''} style="margin-top:3px;" />
                <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:4px;">
                  <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                    <strong>${escapeHtml(m.file)} : 第 ${m.lineNo} 行</strong>
                    ${m.ruleLabel ? `<span class="badge">${escapeHtml(m.ruleLabel)}</span>` : ''}
                  </div>
                  <div class="diff-del">- ${escapeHtml(m.beforeLine)}</div>
                  <div class="diff-ins">+ ${escapeHtml(m.afterLine)}</div>
                </div>
              </label>
            `,
              )
              .join('')}
          </div>
        `;

    openModal(
      '全书术语纠偏与安全批量替换',
      `
        <div class="subbar" style="margin-bottom:8px;">
          <div class="seg-group">
            <button id="btnModeTerms" class="seg-btn ${mode === 'terms' ? 'active' : ''}" type="button">按 terms.txt 别名自动纠偏</button>
            <button id="btnModeCustom" class="seg-btn ${mode === 'custom' ? 'active' : ''}" type="button">自定义查找替换</button>
          </div>
          <div class="controls">
            ${
              hasUndoBackup
                ? `<button id="btnUndoGlobalReplace" class="btn" type="button" style="color:#a9362e;">撤回上次替换</button>`
                : ''
            }
          </div>
        </div>
        ${
          mode === 'custom'
            ? `
          <div class="form-grid" style="margin-bottom:10px;">
            <div class="field">
              <label>查找内容（关键词或正则）</label>
              <input id="grSearchInp" class="input" type="text" value="${escapeHtml(searchPattern)}" placeholder="输入待查找文本..." />
            </div>
            <div class="field">
              <label>替换为</label>
              <input id="grReplaceInp" class="input" type="text" value="${escapeHtml(replaceText)}" placeholder="输入目标文本..." />
            </div>
            <div class="controls" style="grid-column: 1 / -1;">
              <label class="check-inline"><input id="grRegexChk" type="checkbox" ${isRegex ? 'checked' : ''} /> 启用正则表达式</label>
              <label class="check-inline"><input id="grCaseChk" type="checkbox" ${caseSensitive ? 'checked' : ''} /> 区分大小写</label>
              <button id="btnRunReplaceScan" class="btn btn-primary" type="button">扫描预览</button>
            </div>
          </div>
        `
            : `
          <div class="subcard" style="padding:10px 12px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
            <div style="font-size:12px; color:var(--ink-soft);">
              自动读取项目 <code>terms.txt</code> 中「标准词=别名1,别名2」映射，跳过已包含标准词的安全片段。
              ${rulesSummary.length > 0 ? `<div style="margin-top:4px; color:var(--ink-muted);">规则预览：${escapeHtml(rulesSummary.slice(0, 5).join('、'))}${rulesSummary.length > 5 ? ' 等' : ''}</div>` : ''}
            </div>
            <button id="btnRunReplaceScan" class="btn btn-primary" type="button">扫描 terms.txt 纠偏项</button>
          </div>
        `
        }
        ${listHtml}
      `,
      `
        <button id="btnGrClose" class="btn" type="button">关闭</button>
        <button id="btnGrApply" class="btn btn-primary" type="button" ${selectedIds.size === 0 ? 'disabled' : ''}>应用已选 (${selectedIds.size})</button>
      `,
    );

    el('btnGrClose').addEventListener('click', closeAndRestore);
    el('btnModeTerms').addEventListener('click', () => {
      mode = 'terms';
      scanned = false;
      matches = [];
      selectedIds.clear();
      renderReplaceModal();
      void runPreview().catch((e) => showBanner(String(e)));
    });
    el('btnModeCustom').addEventListener('click', () => {
      mode = 'custom';
      scanned = false;
      matches = [];
      selectedIds.clear();
      renderReplaceModal();
    });

    if (mode === 'custom') {
      el<HTMLInputElement>('grSearchInp').addEventListener('input', (e) => {
        searchPattern = (e.target as HTMLInputElement).value;
      });
      el<HTMLInputElement>('grReplaceInp').addEventListener('input', (e) => {
        replaceText = (e.target as HTMLInputElement).value;
      });
      el<HTMLInputElement>('grRegexChk').addEventListener('change', (e) => {
        isRegex = (e.target as HTMLInputElement).checked;
      });
      el<HTMLInputElement>('grCaseChk').addEventListener('change', (e) => {
        caseSensitive = (e.target as HTMLInputElement).checked;
      });
    }

    el('btnRunReplaceScan').addEventListener('click', async () => {
      try {
        await runPreview();
      } catch (err) {
        showBanner(`扫描失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });

    document.getElementById('btnGrpSelAll')?.addEventListener('click', () => {
      selectedIds = new Set(matches.map((m) => m.id));
      renderReplaceModal();
    });
    document.getElementById('btnGrpSelNone')?.addEventListener('click', () => {
      selectedIds.clear();
      renderReplaceModal();
    });
    document.querySelectorAll<HTMLInputElement>('[data-diff-id]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = chk.dataset.diffId!;
        if (chk.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        const btnApply = document.getElementById('btnGrApply') as HTMLButtonElement | null;
        if (btnApply) {
          btnApply.disabled = selectedIds.size === 0;
          btnApply.textContent = `应用已选 (${selectedIds.size})`;
        }
      });
    });

    document.getElementById('btnUndoGlobalReplace')?.addEventListener('click', async () => {
      try {
        const res = await app.callServerTool({
          name: 'undo_global_replace',
          arguments: { project_dir: projectDir },
        });
        const sc = res.structuredContent as { result?: { restoredFiles?: number }; activeProject?: ProjectOverview } | undefined;
        if (sc?.activeProject && state.project?.projectDir === projectDir) {
          state.project = sc.activeProject;
          actions.renderAll();
        }
        hasUndoBackup = false;
        showBanner(`已撤回上一次批量替换，恢复 ${sc?.result?.restoredFiles ?? 0} 个文件。`);
        await runPreview();
      } catch (err) {
        showBanner(`撤回失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });

    el('btnGrApply').addEventListener('click', async () => {
      const edits = matches
        .filter((m) => selectedIds.has(m.id))
        .map((m) => ({
          file: m.file,
          lineNo: m.lineNo,
          beforeLine: m.beforeLine,
          afterLine: m.afterLine,
        }));
      if (edits.length === 0) return;
      const applyBtn = el<HTMLButtonElement>('btnGrApply');
      applyBtn.disabled = true;
      applyBtn.textContent = '写入中...';
      try {
        const res = await app.callServerTool({
          name: 'apply_global_replace',
          arguments: { project_dir: projectDir, edits },
        });
        const sc = res.structuredContent as {
          result?: { replacedCount?: number; updatedFiles?: number };
          activeProject?: ProjectOverview;
        } | undefined;
        if (sc?.activeProject && state.project?.projectDir === projectDir) {
          state.project = sc.activeProject;
          actions.renderAll();
        }
        showBanner(`已完成批量替换：修改 ${sc?.result?.replacedCount ?? edits.length} 处（涉及 ${sc?.result?.updatedFiles ?? 0} 个文件），支持随时撤回。`);
        await runPreview();
      } catch (err) {
        showBanner(`替换写入失败：${err instanceof Error ? err.message : String(err)}`);
        renderReplaceModal();
      }
    });
  }

  renderReplaceModal();
  if (mode === 'terms') {
    void runPreview().catch(() => undefined);
  }
}

/* ==================== Module C: Stage 6 配套简介 (blurb.md) ==================== */
export async function openBlurbEditorModal(p: ProjectOverview) {
  openModal(
    'Stage 6 出版配套简介 (blurb.md)',
    `<div class="empty-state">正在读取 blurb.md...</div>`,
    `<button id="btnBlurbLoadingClose" class="btn" type="button">关闭</button>`,
  );
  el('btnBlurbLoadingClose').addEventListener('click', closeModal);

  let pkg: BlurbPackage = { blurb200: '', blurb50: '', authorBio100: '', rawMarkdown: '', path: '', exists: false };
  try {
    const res = await app.callServerTool({
      name: 'read_blurb',
      arguments: { project_dir: p.projectDir },
    });
    const sc = res.structuredContent as { blurb?: BlurbPackage } | undefined;
    if (sc?.blurb) pkg = sc.blurb;
  } catch {
    // 保留空默认
  }

  openModal(
    'Stage 6 出版配套简介 (blurb.md)',
    `
      <div class="toast" style="margin-bottom:10px;">
        <span>保存至根目录 <code>blurb.md</code> 后，「生成/更新《交付说明.md》」会自动识别并引用。</span>
      </div>
      <div class="field">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <label>1. 内容简介（200 字版 · 推荐 150–250 字，讲清读者痛点+核心方法+预期改变）</label>
          <span id="cntB200" class="badge">0 字</span>
        </div>
        <textarea id="inpBlurb200" class="textarea-mini" style="min-height:92px;" placeholder="示例：面对信息过载与高频打断...">${escapeHtml(pkg.blurb200)}</textarea>
      </div>
      <div class="field">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <label>2. 内容简介（50 字版 · 一句话卖点，≤ 50 字）</label>
          <span id="cntB50" class="badge">0 字</span>
        </div>
        <textarea id="inpBlurb50" class="textarea-mini" style="min-height:54px;" placeholder="一句话交代给谁解决什么问题...">${escapeHtml(pkg.blurb50)}</textarea>
      </div>
      <div class="field">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <label>3. 作者简介（100 字内 · 专业背景+代表性经历/视角）</label>
          <span id="cntBio" class="badge">0 字</span>
        </div>
        <textarea id="inpBlurbBio" class="textarea-mini" style="min-height:66px;" placeholder="例如：长期从事知识管理与职场效能研究的独立作者...">${escapeHtml(pkg.authorBio100)}</textarea>
      </div>
    `,
    `
      <button id="btnBlurbAiDraft" class="btn" type="button">让 AI 基于大纲起草配套简介</button>
      <button id="btnBlurbCancel" class="btn" type="button">取消</button>
      <button id="btnBlurbSave" class="btn btn-primary" type="button">保存至 blurb.md</button>
    `,
  );

  const inp200 = el<HTMLTextAreaElement>('inpBlurb200');
  const inp50 = el<HTMLTextAreaElement>('inpBlurb50');
  const inpBio = el<HTMLTextAreaElement>('inpBlurbBio');

  const updateCounts = () => {
    const c200 = countNoSpaceChars(inp200.value);
    const c50 = countNoSpaceChars(inp50.value);
    const cBio = countNoSpaceChars(inpBio.value);
    const b200El = el('cntB200');
    const b50El = el('cntB50');
    const bioEl = el('cntBio');
    b200El.textContent = `${c200} / 250 字`;
    b200El.className = `badge ${c200 > 260 ? 'badge-warn' : c200 >= 120 ? 'badge-ok' : ''}`;
    b50El.textContent = `${c50} / 50 字`;
    b50El.className = `badge ${c50 > 55 ? 'badge-warn' : c50 > 0 ? 'badge-ok' : ''}`;
    bioEl.textContent = `${cBio} / 100 字`;
    bioEl.className = `badge ${cBio > 105 ? 'badge-warn' : cBio > 0 ? 'badge-ok' : ''}`;
  };
  updateCounts();
  inp200.addEventListener('input', updateCounts);
  inp50.addEventListener('input', updateCounts);
  inpBio.addEventListener('input', updateCounts);

  el('btnBlurbCancel').addEventListener('click', closeModal);
  el('btnBlurbAiDraft').addEventListener('click', () => {
    const prompt = `请读取项目 ${p.projectDir} 下的 topic-brief.md、outline.md 与 STATUS.md，按出版配套规范生成《blurb.md》，包含三个二级标题：「## 内容简介（200 字版）」（150–250 字）、「## 内容简介（50 字版）」（不超过 50 字）、「## 作者简介（100 字内）」（严格依据已知信息不虚构履历），并写入 ${p.projectDir}/blurb.md。`;
    closeModal();
    if (state.canMessage) {
      sendPromptToChat(prompt);
    } else {
      openModal(
        '配套简介 AI 起草指令',
        `<textarea id="blurbAiCopy" class="textarea-brief" readonly>${escapeHtml(prompt)}</textarea>`,
        `<button id="btnBlurbCopyOk" class="btn btn-primary" type="button">复制指令</button><button id="btnBlurbCopyClose" class="btn" type="button">关闭</button>`,
      );
      el('btnBlurbCopyClose').addEventListener('click', closeModal);
      el('btnBlurbCopyOk').addEventListener('click', async () => {
        await navigator.clipboard.writeText(prompt).catch(() => undefined);
        el('btnBlurbCopyOk').textContent = '已复制 ✓';
      });
    }
  });

  el('btnBlurbSave').addEventListener('click', async () => {
    const btn = el<HTMLButtonElement>('btnBlurbSave');
    btn.disabled = true;
    btn.textContent = '保存中...';
    try {
      const res = await app.callServerTool({
        name: 'save_blurb',
        arguments: {
          project_dir: p.projectDir,
          blurb200: inp200.value,
          blurb50: inp50.value,
          author_bio100: inpBio.value,
        },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
        state.project = sc.activeProject;
        actions.renderAll();
      }
      closeModal();
      showBanner('已保存配套简介至 blurb.md（生成《交付说明.md》时将自动引用）。');
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '保存至 blurb.md';
      showBanner(`保存 blurb.md 失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

/* ==================== Module D1: 大纲与草稿字数对齐对照表 ==================== */
export function openOutlineComparisonModal(p: ProjectOverview) {
  const oc = p.outlineComparison;
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');

  const closeAndReset = () => {
    dialog?.classList.remove('modal-wide');
    closeModal();
  };

  if (!oc || !oc.hasOutline || oc.items.length === 0) {
    openModal(
      '大纲 ↔ 草稿进度对照',
      `<div class="empty-state">未在项目根目录识别到含有分章规划的 <code>outline.md</code> / 大纲文件，或大纲中暂无标准章标题（如「第1章 ……」）。</div>`,
      `<button id="btnOcEmptyClose" class="btn" type="button">关闭</button>`,
    );
    el('btnOcEmptyClose').addEventListener('click', closeAndReset);
    return;
  }

  const rowsHtml = oc.items
    .map((it, idx) => {
      const statusBadge =
        it.status === 'missing'
          ? '<span class="badge badge-err">未写稿</span>'
          : it.status === 'under'
            ? `<span class="badge badge-warn">偏少 (${Math.round((it.diffRatio || 0) * 100)}%)</span>`
            : it.status === 'over'
              ? `<span class="badge badge-warn">超长 (${Math.round((it.diffRatio || 0) * 100)}%)</span>`
              : '<span class="badge badge-ok">达标</span>';
      return `
        <tr>
          <td><strong>${escapeHtml(it.chapterTitle)}</strong></td>
          <td>${it.targetChars ? `${it.targetChars.toLocaleString('zh-CN')} 字` : '<span style="color:var(--ink-muted)">未标定</span>'}</td>
          <td>${it.matchedFile ? `<code>${escapeHtml(it.matchedFile)}</code><div style="font-size:11px; color:var(--ink-muted);">${escapeHtml(it.matchedTitle || '')}</div>` : '<span style="color:var(--err);">未匹配到草稿</span>'}</td>
          <td>${it.actualChars > 0 ? `${it.actualChars.toLocaleString('zh-CN')} 字` : '0 字'}</td>
          <td>${statusBadge}</td>
          <td>
            ${
              it.status === 'missing'
                ? `<button class="btn" data-oc-write="${idx}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">让 AI 补写</button>`
                : ''
            }
          </td>
        </tr>
      `;
    })
    .join('');

  openModal(
    '大纲 ↔ 草稿进度与字数偏差对照',
    `
      <div class="subbar" style="margin-bottom:10px;">
        <div class="controls">
          <span class="badge">大纲规划 ${oc.totalPlanned} 章</span>
          <span class="badge badge-ok">已落地 ${oc.matchedCount} 章</span>
          <span class="badge ${oc.missingCount > 0 ? 'badge-err' : 'badge-ok'}">缺写 ${oc.missingCount} 章</span>
          <span class="badge ${oc.warningCount > 0 ? 'badge-warn' : 'badge-ok'}">字数偏差 >30%: ${oc.warningCount} 章</span>
        </div>
        <div class="controls">
          ${oc.missingCount > 0 ? `<button id="btnOcScaffoldMissing" class="btn btn-primary" type="button">一键生成缺失骨架 (${oc.missingCount})</button>` : ''}
          ${oc.outlinePath ? `<button id="btnOcOpenOutline" class="btn" type="button">打开大纲原文件</button>` : ''}
        </div>
      </div>
      <div class="table-wrap" style="max-height:55vh; overflow:auto;">
        <table class="reg-table">
          <thead>
            <tr><th>大纲规划章节</th><th>预设字数</th><th>匹配草稿</th><th>实际字数</th><th>状态</th><th>快捷操作</th></tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `,
    `<button id="btnOcClose" class="btn btn-primary" type="button">关闭</button>`,
  );

  el('btnOcClose').addEventListener('click', closeAndReset);
  document.getElementById('btnOcOpenOutline')?.addEventListener('click', () => {
    if (oc.outlinePath) openFileInAuxPane(oc.outlinePath);
  });
  document.getElementById('btnOcScaffoldMissing')?.addEventListener('click', async () => {
    const missingItems = oc.items
      .filter((it) => it.status === 'missing')
      .map((it) => ({ title: it.chapterTitle, targetChars: it.targetChars || 5000, createBrief: true }));
    if (missingItems.length === 0) return;
    const btn = el<HTMLButtonElement>('btnOcScaffoldMissing');
    btn.disabled = true;
    btn.textContent = '生成中...';
    try {
      const res = await app.callServerTool({
        name: 'create_chapter_scaffold',
        arguments: { project_dir: p.projectDir, items: missingItems },
      });
      const sc = res.structuredContent as { scaffold?: { createdFiles: string[] }; activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
        state.project = sc.activeProject;
        actions.renderAll();
      }
      closeAndReset();
      showBanner(`已按大纲生成 ${(sc?.scaffold?.createdFiles || []).length} 个缺失章节与简报骨架文件。`);
    } catch (err) {
      btn.disabled = false;
      showBanner(`生成缺失骨架失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
  document.querySelectorAll<HTMLButtonElement>('[data-oc-write]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.ocWrite);
      const item = oc.items[idx];
      if (!item) return;
      const prompt = `请对照项目 ${p.projectDir} 的大纲 outline.md 与写作简报（如有），完成缺失章节「${item.chapterTitle}」的写作（目标字数约 ${item.targetChars || 5000} 字），写入 drafts/ 对应章节文件。`;
      closeAndReset();
      if (state.canMessage) {
        sendPromptToChat(prompt);
      } else {
        openModal(
          `补写指令 · ${item.chapterTitle}`,
          `<textarea class="textarea-brief" readonly>${escapeHtml(prompt)}</textarea>`,
          `<button id="btnOcCopyPrompt" class="btn btn-primary" type="button">复制指令</button><button id="btnOcCopyClose" class="btn" type="button">关闭</button>`,
        );
        el('btnOcCopyClose').addEventListener('click', closeModal);
        el('btnOcCopyPrompt').addEventListener('click', async () => {
          await navigator.clipboard.writeText(prompt).catch(() => undefined);
          el('btnOcCopyPrompt').textContent = '已复制 ✓';
        });
      }
    });
  });
}
