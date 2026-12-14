import { closeModal, openModal } from './modals.js';
import { actions, app, el, escapeHtml, openFileInAuxPane, showBanner, state } from './state.js';

export function renderInlineMarkdownPreview(mdText: string): string {
  const esc = escapeHtml;
  const fmtInline = (s: string) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/【(S(?:-new-\d+|\d+))】/g, '<span class="pv-cite">【$1】</span>');

  const lines = mdText.split(/\r?\n/);
  const out: string[] = [];
  let quoteBuf: string[] = [];
  let warnBuf: string[] = [];
  let tblBuf: string[][] = [];

  const flushQuote = () => {
    if (quoteBuf.length > 0) {
      out.push(`<blockquote class="pv-quote">${quoteBuf.map((l) => `<div>${fmtInline(l)}</div>`).join('')}</blockquote>`);
      quoteBuf = [];
    }
  };
  const flushWarn = () => {
    if (warnBuf.length > 0) {
      out.push(`<div class="pv-warn"><strong style="color:var(--pv-warn-tag);">【警示】</strong>${warnBuf.map((l) => `<div>${fmtInline(l)}</div>`).join('')}</div>`);
      warnBuf = [];
    }
  };
  const flushTbl = () => {
    if (tblBuf.length > 0) {
      const rows = tblBuf.filter((r) => !r.every((c) => /^[-:\s]+$/.test(c)));
      if (rows.length > 0) {
        const thead = `<thead><tr>${rows[0].map((c) => `<th>${fmtInline(c)}</th>`).join('')}</tr></thead>`;
        const tbody = rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${fmtInline(c)}</td>`).join('')}</tr>`).join('');
        out.push(`<table>${thead}<tbody>${tbody}</tbody></table>`);
      }
      tblBuf = [];
    }
  };

  for (const raw of lines) {
    const t = raw.trim();
    if (t.startsWith('!>')) {
      flushQuote();
      flushTbl();
      warnBuf.push(t.slice(2).trim());
      continue;
    }
    if (t.startsWith('>')) {
      flushWarn();
      flushTbl();
      quoteBuf.push(t.slice(1).trim());
      continue;
    }
    if (/^\|.*\|$/.test(t)) {
      flushQuote();
      flushWarn();
      tblBuf.push(t.slice(1, -1).split('|').map((c) => c.trim()));
      continue;
    }
    flushQuote();
    flushWarn();
    flushTbl();
    if (!t) continue;
    if (t.startsWith('# ')) out.push(`<h1>${fmtInline(t.slice(2))}</h1>`);
    else if (t.startsWith('## ')) out.push(`<h2>${fmtInline(t.slice(3))}</h2>`);
    else if (t.startsWith('### ')) out.push(`<h3>${fmtInline(t.slice(4))}</h3>`);
    else {
      const fig = t.match(/^!\[(.*?)\]\((.*?)\)$/);
      if (fig) {
        out.push(`<div class="pv-fig">🖼️ 插图：${esc(fig[1] || fig[2])} (<code>${esc(fig[2])}</code>)</div>`);
      } else {
        out.push(`<p>${fmtInline(t)}</p>`);
      }
    }
  }
  flushQuote();
  flushWarn();
  flushTbl();
  return out.join('');
}

export async function openInlineEditor(
  filePath: string,
  displayTitle: string,
  lineHint?: { lineNo?: number; note?: string },
) {
  if (!state.project) return;
  const proj = state.project;
  try {
    const res = await app.callServerTool({
      name: 'read_project_file',
      arguments: { project_dir: proj.projectDir, file_path: filePath },
    });
    const sc = res.structuredContent as { filePath: string; relPath: string; exists: boolean; content: string } | undefined;
    if (!sc) return;

    const dialog = document.querySelector('.modal-dialog');
    dialog?.classList.add('modal-wide');
    const cleanClose = () => {
      dialog?.classList.remove('modal-wide');
      closeModal();
    };

    const initialContent = sc.content;
    const isDraftFile = sc.relPath.replace(/\\/g, '/').startsWith('drafts/');
    const curTheme = proj.bookMeta?.visualTheme || 'copper';
    const themeVarsMap: Record<string, string> = {
      copper: '--pv-accent:#A77638;--pv-line:#C6A67D;--pv-quote:#F9F6F1;--pv-warn:#FCF8F0;--pv-warn-tag:#9C3227;--pv-tbl:#F3ECE2;',
      business: '--pv-accent:#2F5D8A;--pv-line:#6F93B8;--pv-quote:#F2F6FA;--pv-warn:#F8F4F4;--pv-warn-tag:#9E3434;--pv-tbl:#E5ECF4;',
      warm: '--pv-accent:#A4713A;--pv-line:#CFA574;--pv-quote:#FAF5EC;--pv-warn:#FDF6EE;--pv-warn-tag:#B0563A;--pv-tbl:#F4EBDD;',
      magazine: '--pv-accent:#8A5A2B;--pv-line:#B03A2E;--pv-quote:#F9F4EE;--pv-warn:#FCF2F0;--pv-warn-tag:#B03A2E;--pv-tbl:#F2E9DF;',
    };

    let splitPreview = true;

    const calcMetrics = (txt: string) => {
      const chars = txt.replace(/\s+/g, '').length;
      const mins = Math.max(1, Math.round(chars / 450));
      return `${chars.toLocaleString('zh-CN')} 字 · 约 ${mins} 分钟阅读`;
    };

    openModal(
      `${displayTitle} · ${sc.relPath}`,
      `
        <div class="editor-toolbar">
          <div class="controls" style="gap:5px;">
            <button class="editor-tool-btn" data-ed-ins="h2" type="button">## 小节</button>
            <button class="editor-tool-btn" data-ed-ins="quote" type="button">&gt; 示例块</button>
            <button class="editor-tool-btn" data-ed-ins="warn" type="button">!&gt; 警示块</button>
            <button class="editor-tool-btn" data-ed-ins="table" type="button">| 表格</button>
            <button class="editor-tool-btn" data-ed-ins="fig" type="button">![配图]</button>
            <button class="editor-tool-btn" data-ed-ins="cite" type="button">【Sxxx】</button>
            <div class="editor-snippet-wrap">
              <button id="btnEditorSnippetMenu" class="editor-tool-btn" type="button">出版块快插 ▾</button>
              <div id="editorSnippetMenu" class="editor-snippet-menu hidden">
                <button type="button" data-ed-tpl="insight">📌 核心洞见金句框</button>
                <button type="button" data-ed-tpl="case">📖 真实人物/案例框</button>
                <button type="button" data-ed-tpl="pitfall">⚠️ 常见误区警示框</button>
                <button type="button" data-ed-tpl="compare">📊 三列对比评估表</button>
                <button type="button" data-ed-tpl="checklist">✅ 本章行动清单节</button>
                <button type="button" data-ed-tpl="skeleton">🧩 三段式标准章骨架</button>
              </div>
            </div>
          </div>
          <div class="controls" style="gap:6px;">
            <span id="editorCharCount" class="badge">${calcMetrics(sc.content)}</span>
            <button id="btnToggleSplitPreview" class="editor-tool-btn" type="button">切为纯编辑</button>
          </div>
        </div>
        ${
          lineHint?.note || lineHint?.lineNo
            ? `<div class="editor-hint-bar">
                ${lineHint.lineNo ? `<strong>已定位到第 ${lineHint.lineNo} 行</strong>：` : ''}
                ${escapeHtml(lineHint.note || '')}
              </div>`
            : ''
        }
        <div id="editorSplitBox" class="editor-split">
          <textarea id="inlineEditorArea" class="textarea" spellcheck="false">${escapeHtml(sc.content)}</textarea>
          <div id="inlineEditorPreview" class="editor-preview" style="${themeVarsMap[curTheme] || themeVarsMap.copper}">${renderInlineMarkdownPreview(sc.content)}</div>
        </div>
      `,
      `
        ${isDraftFile ? `<button id="btnEditorSnapshot" class="btn" type="button">存为单章快照</button>` : ''}
        <button id="btnEditorAux" class="btn" type="button">在侧边栏打开</button>
        <button id="btnEditorCancel" class="btn" type="button">取消</button>
        <button id="btnEditorSave" class="btn btn-primary" type="button">保存修改 (Ctrl+S)</button>
      `,
    );

    const area = el<HTMLTextAreaElement>('inlineEditorArea');
    const preview = el('inlineEditorPreview');
    const splitBox = el('editorSplitBox');
    const toggleBtn = el('btnToggleSplitPreview');

    const syncStatsAndPreview = () => {
      el('editorCharCount').textContent = calcMetrics(area.value);
      if (splitPreview) {
        preview.innerHTML = renderInlineMarkdownPreview(area.value);
      }
    };

    toggleBtn.addEventListener('click', () => {
      splitPreview = !splitPreview;
      splitBox.classList.toggle('single', !splitPreview);
      preview.classList.toggle('hidden', !splitPreview);
      toggleBtn.textContent = splitPreview ? '切为纯编辑' : '开启分栏预览';
      if (splitPreview) syncStatsAndPreview();
    });

    document.querySelectorAll<HTMLButtonElement>('[data-ed-ins]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.edIns;
        const snippets: Record<string, string> = {
          h2: '\n\n## 新小节标题\n\n',
          quote: '\n\n> 示例：在此输入真实案例或场景细节。\n\n',
          warn: '\n\n!> 警示：在此输入风险边界或易错误区提示。\n\n',
          table: '\n\n| 维度 | 说明 | 动作 |\n|---|---|---|\n| 示例 | 内容 | 行动 |\n\n',
          fig: '\n\n![插图说明文字](figs/diagram.png)\n\n',
          cite: '【S001】',
        };
        const ins = snippets[kind || ''] || '';
        const s = area.selectionStart ?? area.value.length;
        const e = area.selectionEnd ?? area.value.length;
        area.value = area.value.slice(0, s) + ins + area.value.slice(e);
        area.focus();
        area.setSelectionRange(s + ins.length, s + ins.length);
        syncStatsAndPreview();
      });
    });

    const snipBtn = document.getElementById('btnEditorSnippetMenu');
    const snipMenu = document.getElementById('editorSnippetMenu');
    if (snipBtn && snipMenu) {
      snipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        snipMenu.classList.toggle('hidden');
      });
      el('modalBody').addEventListener('click', (e) => {
        if (!snipMenu.classList.contains('hidden') && !snipMenu.contains(e.target as Node) && e.target !== snipBtn) {
          snipMenu.classList.add('hidden');
        }
      });
      snipMenu.querySelectorAll<HTMLButtonElement>('[data-ed-tpl]').forEach((itemBtn) => {
        itemBtn.addEventListener('click', () => {
          const tplMap: Record<string, string> = {
            insight: '\n\n> **核心洞见**：真正决定产出上限的，从来不是忙了多少小时，而是连续不受打扰的认知深度。\n\n',
            case: '\n\n> **案例（真实出处）**：此处填入具名或经脱敏核实的真实案例，包含时间、背景、动作与可验证结果。【S001】\n\n',
            pitfall: '\n\n!> **常见误区与适用边界**：请勿将本方法直接套用于急性生理疲惫或临床睡眠障碍；若有健康风险，请优先遵医嘱。\n\n',
            compare: '\n\n| 常见误区 | 背后代价 | 替代可执行动作 |\n|---|---|---|\n| 碎片化高频切换 | 注意力残余损耗 | 设定 90 分钟单任务保护区 |\n| 无边界过度加班 | 精力透支与效率坍塌 | 建立日落关机收尾仪式 |\n\n',
            checklist: '\n\n## 本章行动清单\n\n1. 在日历上划出明天的第一个 60 分钟深度区块。\n2. 关闭非紧急社交软件推送。\n3. 今晚睡前写下明天唯一必须推进的核心任务。\n\n',
            skeleton: '\n\n## 一、反直觉的现象与代价\n\n在此用生活化场景切入痛点。\n\n## 二、背后的底层机制\n\n在此拆解研究证据与因果机制。\n\n## 三、普通人明天就能用的三步动作\n\n1. 第一步：\n2. 第二步：\n3. 第三步：\n\n',
          };
          const ins = tplMap[itemBtn.dataset.edTpl || ''] || '';
          const s = area.selectionStart ?? area.value.length;
          const e = area.selectionEnd ?? area.value.length;
          area.value = area.value.slice(0, s) + ins + area.value.slice(e);
          area.focus();
          area.setSelectionRange(s + ins.length, s + ins.length);
          snipMenu.classList.add('hidden');
          syncStatsAndPreview();
        });
      });
    }

    if (lineHint?.lineNo && lineHint.lineNo > 0) {
      const lines = area.value.split('\n');
      const targetIdx = Math.min(lines.length - 1, lineHint.lineNo - 1);
      let start = 0;
      for (let i = 0; i < targetIdx; i++) {
        start += lines[i].length + 1;
      }
      const end = start + (lines[targetIdx]?.length ?? 0);
      setTimeout(() => {
        area.focus();
        area.setSelectionRange(start, end);
        const totalLines = Math.max(1, lines.length);
        const targetScroll = (targetIdx / totalLines) * area.scrollHeight - area.clientHeight * 0.35;
        area.scrollTop = Math.max(0, targetScroll);
      }, 30);
    }

    area.addEventListener('input', syncStatsAndPreview);

    const doSave = async () => {
      const btn = el<HTMLButtonElement>('btnEditorSave');
      btn.disabled = true;
      btn.textContent = '保存中...';
      try {
        await app.callServerTool({
          name: 'save_project_file',
          arguments: {
            project_dir: proj.projectDir,
            file_path: sc.filePath,
            content: area.value,
          },
        });
        cleanClose();
        showBanner(`已保存 ${sc.relPath}`);
        await actions.loadProject(proj.projectDir);
      } catch (err) {
        showBanner(`保存失败：${err instanceof Error ? err.message : String(err)}`);
        btn.disabled = false;
        btn.textContent = '保存修改 (Ctrl+S)';
      }
    };

    area.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void doSave();
      }
    });

    document.getElementById('btnEditorSnapshot')?.addEventListener('click', async () => {
      const base = sc.filePath.split(/[\\/]/).pop() || '';
      try {
        await app.callServerTool({
          name: 'save_draft_snapshot',
          arguments: {
            project_dir: proj.projectDir,
            target_file: base,
            note: `编辑前存档 (${base})`,
          },
        });
        showBanner(`已为 ${base} 创建保护快照。`);
      } catch (err) {
        showBanner(`快照失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });

    el('btnEditorCancel').addEventListener('click', () => {
      if (area.value !== initialContent && !window.confirm('当前内容有未保存修改，确定放弃修改并关闭吗？')) {
        return;
      }
      cleanClose();
    });
    el('btnEditorAux').addEventListener('click', () => openFileInAuxPane(sc.filePath));
    el('btnEditorSave').addEventListener('click', () => void doSave());
  } catch (err) {
    showBanner(`读取文件失败：${err instanceof Error ? err.message : String(err)}`);
  }
}
