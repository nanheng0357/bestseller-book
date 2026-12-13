import {
  actions,
  app,
  el,
  escapeHtml,
  openFileInAuxPane,
  resetClientStateToInitial,
  sendPromptToChat,
  showBanner,
  state,
} from './state.js';
import type { BookPart, ProjectOverview } from './types.js';

export function closeModal() {
  document.querySelector('.modal-dialog')?.classList.remove('modal-wide');
  el('modalBackdrop').classList.add('hidden');
  el('modalBody').innerHTML = '';
  el('modalFoot').innerHTML = '';
}

export function openModal(title: string, bodyHtml: string, footHtml: string) {
  el('modalTitle').textContent = title;
  el('modalBody').innerHTML = bodyHtml;
  el('modalFoot').innerHTML = footHtml;
  el('modalBackdrop').classList.remove('hidden');
}

function renderInlineMarkdownPreview(mdText: string): string {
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

export function guessNewBookBaseDir(): string {
  const samplePath = state.project?.projectDir || state.projects[0]?.path || '';
  if (samplePath) {
    const idx = Math.max(samplePath.lastIndexOf('\\'), samplePath.lastIndexOf('/'));
    if (idx > 0) return samplePath.slice(0, idx);
  }
  return 'd:\\玄学\\books';
}

export function toAsciiSlug(text: string): string {
  const ascii = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii.length >= 3) return ascii.slice(0, 32);
  return `book-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
}

export function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') {
      reject(new Error('扉页引导图暂不支持 SVG 格式，请改用 PNG、JPG 或 WEBP 图片。'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('图片文件大小不能超过 8 MB'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('读取本地图片失败'));
    reader.readAsDataURL(file);
  });
}

export function openNewBookWizard() {
  let wizardVer: 'v1' | 'v2' = state.version;
  let currentBaseDir = guessNewBookBaseDir();
  let folderName = `book-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
  let folderEdited = false;
  let browserOpen = false;
  let mkdirOpen = false;
  let dirState: { currentDir: string; parentDir: string | null; drives: string[]; subdirs: Array<{ name: string; path: string; isBook: boolean }> } | null = null;
  let flyleafEnabled = false;
  let flyleafBase64 = '';
  let flyleafFileName = '';

  const joinPath = (base: string, sub: string) => {
    const cleanBase = base.replace(/[\\/]+$/, '');
    const sep = cleanBase.includes('\\') || /^[A-Za-z]:/.test(cleanBase) ? '\\' : '/';
    if (!sub.trim()) return cleanBase || sep;
    return `${cleanBase}${sep}${sub.trim()}`;
  };

  openModal(
    '发起新书创作（版本选择门 + 立项）',
    `
      <div class="field">
        <label>1. 选择创作技能版本（版本选择门，选定后全程锁定）</label>
        <div class="ver-grid">
          <button id="wizVerV2" class="ver-card ${wizardVer === 'v2' ? 'selected' : ''}" type="button">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <strong>V2 四源融合版</strong>
              <span class="badge badge-copper">推荐</span>
            </div>
            <div style="font-size:11px; color:var(--ink-soft);">31 点全量去 AI 味、check.py 结构级检测、叙事结构单与终稿润色、严禁自加求助提示。</div>
          </button>
          <button id="wizVerV1" class="ver-card ${wizardVer === 'v1' ? 'selected' : ''}" type="button">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <strong>V1 经典版</strong>
              <span class="badge">2026-11-03</span>
            </div>
            <div style="font-size:11px; color:var(--ink-soft);">基础去 AI 味 20 组与传统 Stage 0–6 标准流水线。</div>
          </button>
        </div>
      </div>

      <div class="field">
        <label>2. 作者署名与创作核心设定</label>
        <input id="wizAuthor" class="input" type="text" placeholder="作者署名（选填，将用于封面落款、版权扉页与四端交付；留空则后续再填）" />
        <textarea id="wizBrief" class="textarea-brief" style="min-height:84px; margin-top:4px;" placeholder="创作需求与核心设定（用一段话描述选题方向、目标读者、想解决的问题或核心约束）：&#10;例如：我想写一本给 30–40 岁职场人的专注力与精力重建指南，解决“每天很忙却没产出”的焦虑；体量约 10–12 万字。"></textarea>
      </div>

      <div class="field">
        <label>3. 扉页引导图片与引导文案（选填；将同步至 HTML 开屏弹窗及 PDF / EPUB / DOCX 扉页）</label>
        <label class="check-inline">
          <input id="wizFlyleafEnable" type="checkbox" />
          启用扉页引导图片（如二维码、公众号/读者群引导卡片等）
        </label>
        <div id="wizFlyleafPanel" class="flyleaf-panel hidden">
          <div id="wizFlyleafThumb" class="flyleaf-thumb">未选择图片</div>
          <div class="flyleaf-fields">
            <div class="controls">
              <input id="wizFlyleafFile" type="file" accept=".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif" class="hidden" />
              <button id="wizFlyleafPickBtn" class="btn" type="button">上传二维码 / 引导图</button>
              <button id="wizFlyleafClearBtn" class="btn hidden" type="button">清除</button>
              <span id="wizFlyleafFileLabel" style="font-size:11px; color:var(--ink-soft);">支持 PNG / JPG / WEBP（WEBP 自动转 PNG）</span>
            </div>
            <input id="wizFlyleafPath" class="input" type="text" placeholder="或粘贴本地图片绝对路径（例如 d:\\assets\\qr.png）" />
            <textarea id="wizFlyleafCaption" class="textarea-mini" placeholder="引导图片下方引导文案（选填；留空则仅展示图片不显示文字，可用回车或 | 分行，例如：微信搜一搜 · 某某书房 | 扫码领取配套练习手册）"></textarea>
          </div>
        </div>
      </div>

      <div class="field">
        <label>4. 选择项目存放目录（选定基准文件夹 + 新建子文件夹名；提交时自动创建目录）</label>
        <div class="project-bar">
          <input id="wizBaseDir" class="input input-path" type="text" value="${escapeHtml(currentBaseDir)}" title="上级基准目录" />
          <input id="wizFolderName" class="input" type="text" value="${escapeHtml(folderName)}" style="width:170px;" placeholder="新书文件夹名(可留空)" />
          <button id="wizToggleBrowse" class="btn" type="button">浏览/新建目录</button>
        </div>
        <div style="font-size:11px; color:var(--ink-soft); margin-top:2px;">
          将初始化至：<code id="wizFullPreview">${escapeHtml(joinPath(currentBaseDir, folderName))}</code>
        </div>
        <div id="wizDirBrowser" class="dir-browser hidden"></div>
      </div>
    `,
    `
      <button id="wizCancel" class="btn" type="button">取消</button>
      ${
        state.canMessage
          ? `<button id="wizInitOnly" class="btn" type="button">仅创建项目</button>
             <button id="wizStartChat" class="btn btn-primary" type="button">创建并启动 Stage 0 立项</button>`
          : `<button id="wizInitOnly" class="btn btn-primary" type="button">创建新书项目并生成启动指令</button>`
      }
    `,
  );

  const syncVerCards = () => {
    el('wizVerV2').classList.toggle('selected', wizardVer === 'v2');
    el('wizVerV1').classList.toggle('selected', wizardVer === 'v1');
  };
  el('wizVerV2').addEventListener('click', () => { wizardVer = 'v2'; syncVerCards(); });
  el('wizVerV1').addEventListener('click', () => { wizardVer = 'v1'; syncVerCards(); });

  const syncFlyleafUi = () => {
    el('wizFlyleafPanel').classList.toggle('hidden', !flyleafEnabled);
    const thumb = el('wizFlyleafThumb');
    const clearBtn = el('wizFlyleafClearBtn');
    const pathVal = el<HTMLInputElement>('wizFlyleafPath').value.trim();
    if (flyleafBase64) {
      thumb.innerHTML = `<img src="${flyleafBase64}" alt="扉页引导图预览" />`;
      el('wizFlyleafFileLabel').textContent = `已选择：${flyleafFileName}`;
      clearBtn.classList.remove('hidden');
    } else if (pathVal) {
      thumb.textContent = '已填路径';
      el('wizFlyleafFileLabel').textContent = '将自动复制到 drafts/figs/';
      clearBtn.classList.remove('hidden');
    } else {
      thumb.textContent = '未选择图片';
      el('wizFlyleafFileLabel').textContent = '支持 PNG / JPG / WEBP（WEBP 自动转 PNG）';
      clearBtn.classList.add('hidden');
    }
  };

  el<HTMLInputElement>('wizFlyleafEnable').addEventListener('change', (e) => {
    flyleafEnabled = (e.target as HTMLInputElement).checked;
    syncFlyleafUi();
  });
  el('wizFlyleafPickBtn').addEventListener('click', () => el<HTMLInputElement>('wizFlyleafFile').click());
  el<HTMLInputElement>('wizFlyleafFile').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      flyleafBase64 = await readImageFileAsDataUrl(file);
      flyleafFileName = file.name;
      el<HTMLInputElement>('wizFlyleafPath').value = '';
      syncFlyleafUi();
    } catch (err) {
      showBanner(err instanceof Error ? err.message : String(err));
    }
  });
  el('wizFlyleafClearBtn').addEventListener('click', () => {
    flyleafBase64 = '';
    flyleafFileName = '';
    el<HTMLInputElement>('wizFlyleafFile').value = '';
    el<HTMLInputElement>('wizFlyleafPath').value = '';
    syncFlyleafUi();
  });
  el<HTMLInputElement>('wizFlyleafPath').addEventListener('input', () => {
    if (el<HTMLInputElement>('wizFlyleafPath').value.trim()) {
      flyleafBase64 = '';
      flyleafFileName = '';
    }
    syncFlyleafUi();
  });

  const syncPreview = () => {
    currentBaseDir = el<HTMLInputElement>('wizBaseDir').value.trim() || currentBaseDir;
    folderName = el<HTMLInputElement>('wizFolderName').value.trim();
    el('wizFullPreview').textContent = joinPath(currentBaseDir, folderName);
  };

  el<HTMLInputElement>('wizBaseDir').addEventListener('input', syncPreview);
  el<HTMLInputElement>('wizFolderName').addEventListener('input', () => {
    folderEdited = true;
    syncPreview();
  });
  el<HTMLTextAreaElement>('wizBrief').addEventListener('input', (e) => {
    if (!folderEdited) {
      const val = (e.target as HTMLTextAreaElement).value.trim();
      if (val) {
        const slug = toAsciiSlug(val);
        el<HTMLInputElement>('wizFolderName').value = slug;
        syncPreview();
      }
    }
  });

  const renderDirBrowser = () => {
    const box = el('wizDirBrowser');
    if (!browserOpen) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    if (!dirState) {
      box.innerHTML = `<div style="font-size:11px; color:var(--ink-soft);">正在读取本地目录...</div>`;
      return;
    }
    const ds = dirState;
    box.innerHTML = `
      <div class="subbar" style="margin-bottom:0;">
        <div class="controls">
          ${ds.drives.map((d) => `<button class="dir-chip" data-nav-dir="${escapeHtml(d)}" type="button">${escapeHtml(d)}</button>`).join('')}
          ${ds.parentDir ? `<button class="dir-chip" data-nav-dir="${escapeHtml(ds.parentDir)}" type="button">↑ 上一级</button>` : ''}
        </div>
        <div class="controls">
          <button id="wizMkdirToggle" class="btn" type="button" style="min-height:24px; padding:2px 8px;">+ 新建文件夹</button>
          <button id="wizUseCurDir" class="btn btn-primary" type="button" style="min-height:24px; padding:2px 8px;">选定当前目录</button>
        </div>
      </div>
      ${
        mkdirOpen
          ? `
        <div class="project-bar" style="margin-top:2px;">
          <input id="wizNewFolderInput" class="input" type="text" style="flex:1 1 160px;" placeholder="输入要在当前目录新建的文件夹名称" />
          <button id="wizMkdirSubmit" class="btn btn-primary" type="button" style="min-height:26px; padding:3px 9px;">创建并进入</button>
          <button id="wizMkdirCancel" class="btn" type="button" style="min-height:26px; padding:3px 9px;">取消</button>
        </div>
      `
          : ''
      }
      <div style="font-size:11px; color:var(--ink-soft); word-break:break-all;">当前：<code>${escapeHtml(ds.currentDir)}</code></div>
      <div class="dir-list">
        ${
          ds.subdirs.length > 0
            ? ds.subdirs
                .map(
                  (s) =>
                    `<button class="dir-chip" data-nav-dir="${escapeHtml(s.path)}" type="button" title="${s.isBook ? '已包含书籍项目' : '点击进入'}">
                      📁 ${escapeHtml(s.name)}${s.isBook ? ' · 书' : ''}
                    </button>`,
                )
                .join('')
            : `<span style="font-size:11px; color:var(--ink-soft);">该目录下暂无子文件夹</span>`
        }
      </div>
    `;

    box.querySelectorAll<HTMLButtonElement>('[data-nav-dir]').forEach((btn) => {
      btn.addEventListener('click', () => loadDirListing(btn.dataset.navDir || ''));
    });
    el('wizMkdirToggle').addEventListener('click', () => {
      mkdirOpen = !mkdirOpen;
      renderDirBrowser();
      if (mkdirOpen) {
        const inp = document.getElementById('wizNewFolderInput') as HTMLInputElement | null;
        if (inp) inp.focus();
      }
    });
    if (mkdirOpen) {
      el('wizMkdirCancel').addEventListener('click', () => {
        mkdirOpen = false;
        renderDirBrowser();
      });
      el('wizMkdirSubmit').addEventListener('click', async () => {
        const name = el<HTMLInputElement>('wizNewFolderInput').value.trim();
        if (!name) {
          showBanner('请输入要新建的文件夹名称。');
          return;
        }
        try {
          const res = await app.callServerTool({
            name: 'create_dir',
            arguments: { parent_dir: ds.currentDir, folder_name: name },
          });
          const sc = res.structuredContent as (typeof dirState & { createdDir?: string }) | undefined;
          if (sc) {
            dirState = {
              currentDir: sc.currentDir,
              parentDir: sc.parentDir,
              drives: sc.drives,
              subdirs: sc.subdirs,
            };
            mkdirOpen = false;
            el<HTMLInputElement>('wizBaseDir').value = sc.currentDir;
            syncPreview();
            renderDirBrowser();
            showBanner(`已新建并进入目录：${sc.currentDir}`);
          }
        } catch (err) {
          showBanner(`新建文件夹失败：${err instanceof Error ? err.message : String(err)}`);
        }
      });
    }
    el('wizUseCurDir').addEventListener('click', () => {
      el<HTMLInputElement>('wizBaseDir').value = ds.currentDir;
      syncPreview();
      browserOpen = false;
      renderDirBrowser();
    });
  };

  const loadDirListing = async (target?: string) => {
    try {
      const res = await app.callServerTool({
        name: 'browse_dirs',
        arguments: target ? { target_dir: target } : {},
      });
      const sc = res.structuredContent as typeof dirState | undefined;
      if (sc) {
        dirState = sc;
        el<HTMLInputElement>('wizBaseDir').value = sc.currentDir;
        syncPreview();
        renderDirBrowser();
      }
    } catch (err) {
      showBanner(`读取目录失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  el('wizToggleBrowse').addEventListener('click', () => {
    browserOpen = !browserOpen;
    renderDirBrowser();
    if (browserOpen) loadDirListing(el<HTMLInputElement>('wizBaseDir').value.trim());
  });

  el('wizCancel').addEventListener('click', closeModal);

  const submitWizard = async (sendChat: boolean) => {
    const author = el<HTMLInputElement>('wizAuthor').value.trim();
    const brief = el<HTMLTextAreaElement>('wizBrief').value.trim();
    const flyleafPath = flyleafEnabled ? el<HTMLInputElement>('wizFlyleafPath').value.trim() : '';
    const flyleafCaption = flyleafEnabled ? el<HTMLTextAreaElement>('wizFlyleafCaption').value.trim() : '';
    const targetDir = joinPath(
      el<HTMLInputElement>('wizBaseDir').value.trim(),
      el<HTMLInputElement>('wizFolderName').value.trim(),
    );

    if (!brief) {
      showBanner('请填写一段创作需求与核心设定。');
      return;
    }
    if (flyleafEnabled && !flyleafBase64 && !flyleafPath) {
      showBanner('已勾选启用扉页引导图片，请上传图片或填写图片路径（如暂不配置请取消勾选）。');
      return;
    }
    if (!targetDir) {
      showBanner('请指定有效的项目存放目录。');
      return;
    }

    const btnA = el<HTMLButtonElement>('wizInitOnly');
    const btnB = document.getElementById('wizStartChat') as HTMLButtonElement | null;
    btnA.disabled = true;
    if (btnB) btnB.disabled = true;

    try {
      const res = await app.callServerTool({
        name: 'init_book_project',
        arguments: {
          project_dir: targetDir,
          version: wizardVer,
          brief,
          author: author || undefined,
          flyleaf_image_path: flyleafPath || undefined,
          flyleaf_image_base64: flyleafEnabled && flyleafBase64 ? flyleafBase64 : undefined,
          flyleaf_image_name: flyleafEnabled && flyleafFileName ? flyleafFileName : undefined,
          flyleaf_caption: flyleafCaption || undefined,
        },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject) {
        state.version = wizardVer;
        state.project = sc.activeProject;
        state.registries = null;
        state.visuals = null;
        state.checkResult = null;
        state.selectedStageId = '0';
        if (!state.projects.some((p) => p.path === sc.activeProject!.projectDir)) {
          state.projects.unshift({
            path: sc.activeProject.projectDir,
            name: sc.activeProject.projectName,
            hasStatus: true,
            hasDrafts: false,
            hasBriefs: false,
            draftCount: 0,
            currentStage: 'Stage 0 选题立项',
          });
        }
      }

      const stage0Prompt = [
        `我已选定【${wizardVer.toUpperCase()}】版本并在创作工坊初始化了新书项目（跳过版本选择门，直接按 ${wizardVer.toUpperCase()} 执行 Stage 0 选题立项）：`,
        `- 项目目录：${targetDir}`,
        ...(author ? [`- 作者署名：${author}`] : []),
        ...(flyleafEnabled ? [`- 扉页引导：已配置引导图片${flyleafCaption ? `与引导文案（${flyleafCaption.replace(/\r?\n/g, ' | ')}）` : '（未配置引导文案）'}`] : []),
        `- 创作需求与核心设定：${brief}`,
        `请读取该目录下的 STATUS.md 与 topic-brief.md，完成 Stage 0 读者画像、选题三问自检、3–5 本同类书对标（豆瓣/京东差评区拆解）及题材红线判定，并更新 topic-brief.md 与 STATUS.md 供我确认。`,
      ].join('\n');

      actions.renderAll();

      if (sendChat && state.canMessage) {
        closeModal();
        await sendPromptToChat(stage0Prompt);
      } else if (!state.canMessage) {
        // 全局视图没有所属对话：展示创建结果与一键复制指令
        openModal(
          '新书项目骨架已就绪',
          `
            <div class="toast">
              <span>项目已创建于：<code>${escapeHtml(targetDir)}</code>（版本 ${wizardVer.toUpperCase()}）</span>
            </div>
            <div class="field">
              <label>当前为全局面板视图（无绑定对话），可复制下方指令粘贴到任意对话窗口直接开始 Stage 0：</label>
              <textarea id="wizCopyPrompt" class="textarea-brief" readonly>${escapeHtml(stage0Prompt)}</textarea>
            </div>
          `,
          `
            <button id="wizCopyBtn" class="btn btn-primary" type="button">复制启动指令</button>
            <button id="wizDoneClose" class="btn" type="button">完成</button>
          `,
        );
        el('wizCopyBtn').addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(stage0Prompt);
            el('wizCopyBtn').textContent = '已复制到剪贴板 ✓';
          } catch {
            el<HTMLTextAreaElement>('wizCopyPrompt').select();
            document.execCommand('copy');
            el('wizCopyBtn').textContent = '已复制 ✓';
          }
        });
        el('wizDoneClose').addEventListener('click', closeModal);
      } else {
        closeModal();
        showBanner(`已创建新书项目骨架（${targetDir}）`);
      }
    } catch (err) {
      showBanner(`创建新书项目失败：${err instanceof Error ? err.message : String(err)}`);
      btnA.disabled = false;
      if (btnB) btnB.disabled = false;
    }
  };

  el('wizInitOnly').addEventListener('click', () => submitWizard(false));
  const btnChat = document.getElementById('wizStartChat');
  if (btnChat) btnChat.addEventListener('click', () => submitWizard(true));
}

/* ==================== 悬浮 Tooltip 控制 ==================== */

export function getProjectPendingAlerts(p: ProjectOverview | null): Array<{ label: string; detail: string; tab: 'chapters' | 'check' | 'registries' | 'visuals' | 'deliver' }> {
  if (!p) return [];
  const alerts: Array<{ label: string; detail: string; tab: 'chapters' | 'check' | 'registries' | 'visuals' | 'deliver' }> = [];
  if (p.stats.todoChapters > 0) {
    alerts.push({
      label: `${p.stats.todoChapters} 章含 [待核实] 标记`,
      detail: '需核实事实来源并清理正文待核实标记',
      tab: 'chapters',
    });
  }
  if (p.wordlists.sources.pending > 0) {
    alerts.push({
      label: `${p.wordlists.sources.pending} 条来源待核实`,
      detail: 'sources.txt 中仍有待核实条目',
      tab: 'registries',
    });
  }
  if (p.wordlists.sources.unverifiable > 0) {
    alerts.push({
      label: `${p.wordlists.sources.unverifiable} 条无法核实来源`,
      detail: '需在正文降级表述或替换为可信来源',
      tab: 'registries',
    });
  }
  if ((p.wordlists.rosterSummary?.fictional ?? 0) > 0) {
    alerts.push({
      label: `${p.wordlists.rosterSummary!.fictional} 条虚构案例风险`,
      detail: '非虚构项目严禁虚构人物，请核查 roster.txt',
      tab: 'registries',
    });
  }
  if (state.checkResult && state.checkResult.errorCount > 0) {
    alerts.push({
      label: `${state.checkResult.errorCount} 个脚本审稿 ERROR`,
      detail: 'check.py 存在未清零阻塞项',
      tab: 'check',
    });
  }
  return alerts;
}

export function openAlertsModal() {
  const p = state.project;
  const alerts = getProjectPendingAlerts(p);
  if (!p || alerts.length === 0) {
    openModal(
      '待处理事项提醒',
      `<div class="empty-state" style="padding:18px;">当前项目状态健康，暂无高优先级待办或核实阻塞项 ✓</div>`,
      `<button id="btnAlertClose" class="btn btn-primary" type="button">知道了</button>`,
    );
    el('btnAlertClose').addEventListener('click', closeModal);
    return;
  }

  openModal(
    `待处理事项提醒 (${alerts.length})`,
    `
      <div class="chapter-list">
        ${alerts
          .map(
            (a, idx) => `
          <div class="chapter-row">
            <div class="chapter-main">
              <div class="chapter-title">${escapeHtml(a.label)}</div>
              <div class="chapter-sub">${escapeHtml(a.detail)}</div>
            </div>
            <button class="btn btn-primary" data-alert-go="${idx}" type="button">前往处理</button>
          </div>
        `,
          )
          .join('')}
      </div>
    `,
    `<button id="btnAlertClose" class="btn" type="button">关闭</button>`,
  );

  el('btnAlertClose').addEventListener('click', closeModal);
  el('modalBody').querySelectorAll<HTMLButtonElement>('[data-alert-go]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.alertGo);
      const item = alerts[idx];
      closeModal();
      if (item) actions.switchTab(item.tab);
    });
  });
}


export function openBookTargetsModal(p: ProjectOverview) {
  const bm = p.bookMeta || {};
  openModal(
    '全书字数目标与单章篇幅警戒线',
    `
      <div class="field">
        <label>全书目标总字数（选填，例如 100000）</label>
        <input id="tgtTotal" class="input" type="number" min="0" step="5000" value="${bm.targetTotalChars ?? ''}" placeholder="例如：100000" />
      </div>
      <div class="form-grid">
        <div class="field">
          <label>单章字数下限（同步 check.py --min-chapter）</label>
          <input id="tgtMinChap" class="input" type="number" min="0" step="500" value="${bm.minChapterChars ?? ''}" placeholder="例如：2500" />
        </div>
        <div class="field">
          <label>单章字数上限（同步 check.py --max-chapter）</label>
          <input id="tgtMaxChap" class="input" type="number" min="0" step="500" value="${bm.maxChapterChars ?? ''}" placeholder="例如：7000" />
        </div>
      </div>
    `,
    `
      <button id="btnTgtCancel" class="btn" type="button">取消</button>
      <button id="btnTgtSave" class="btn btn-primary" type="button">保存目标设定</button>
    `,
  );
  el('btnTgtCancel').addEventListener('click', closeModal);
  el('btnTgtSave').addEventListener('click', async () => {
    const total = Number(el<HTMLInputElement>('tgtTotal').value) || 0;
    const minC = Number(el<HTMLInputElement>('tgtMinChap').value) || 0;
    const maxC = Number(el<HTMLInputElement>('tgtMaxChap').value) || 0;
    if (minC > 0 && maxC > 0 && minC >= maxC) {
      showBanner('单章下限必须小于单章上限。');
      return;
    }
    try {
      const res = await app.callServerTool({
        name: 'save_book_targets',
        arguments: {
          project_dir: p.projectDir,
          target_total_chars: total,
          min_chapter_chars: minC,
          max_chapter_chars: maxC,
        },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
        state.project = sc.activeProject;
      }
      closeModal();
      actions.renderAll();
      showBanner('已保存全书字数与单章篇幅警戒线。');
    } catch (err) {
      showBanner(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

export function openPartsManagerModal(p: ProjectOverview) {
  let partsDraft: BookPart[] = (p.bookMeta?.parts ?? []).map((pt) => ({
    title: pt.title,
    chapters: [...pt.chapters],
  }));
  if (partsDraft.length === 0) {
    partsDraft = [{ title: '第一编 核心方法论', chapters: [] }];
  }

  const renderBody = () => {
    const assignedMap = new Map<string, number>();
    partsDraft.forEach((pt, idx) => {
      pt.chapters.forEach((cf) => assignedMap.set(cf, idx));
    });
    el('partsModalContent').innerHTML = `
      <div style="display:flex; flex-direction:column; gap:10px;">
        ${partsDraft
          .map(
            (pt, pIdx) => `
          <div class="subcard" style="padding:10px 12px;">
            <div class="subbar" style="margin-bottom:6px;">
              <input class="input" data-part-title="${pIdx}" type="text" value="${escapeHtml(pt.title)}" placeholder="输入分编标题，例如：第一编 认知重构" style="flex:1 1 200px;" />
              <button class="btn" data-part-del="${pIdx}" type="button" style="min-height:26px; padding:2px 8px;">删除本编</button>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              ${p.chapters
                .map((c) => {
                  const owner = assignedMap.get(c.file);
                  const checked = owner === pIdx;
                  const takenByOther = owner !== undefined && owner !== pIdx;
                  return `
                    <label class="check-inline" style="padding:4px 8px; border-radius:999px; background:${checked ? '#fde2d7' : '#f4ece1'}; opacity:${takenByOther ? '0.55' : '1'};">
                      <input type="checkbox" data-part-chk="${pIdx}" value="${escapeHtml(c.file)}" ${checked ? 'checked' : ''} />
                      <span>${escapeHtml(c.shortLabel ? `${c.shortLabel}.` : '')}${escapeHtml(c.title.slice(0, 12))}</span>
                    </label>
                  `;
                })
                .join('')}
            </div>
          </div>
        `,
          )
          .join('')}
      </div>
    `;
    el('partsModalContent')
      .querySelectorAll<HTMLInputElement>('[data-part-title]')
      .forEach((inp) => {
        inp.addEventListener('input', () => {
          partsDraft[Number(inp.dataset.partTitle)].title = inp.value;
        });
      });
    el('partsModalContent')
      .querySelectorAll<HTMLButtonElement>('[data-part-del]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          partsDraft.splice(Number(btn.dataset.partDel), 1);
          renderBody();
        });
      });
    el('partsModalContent')
      .querySelectorAll<HTMLInputElement>('[data-part-chk]')
      .forEach((chk) => {
        chk.addEventListener('change', () => {
          const pIdx = Number(chk.dataset.partChk);
          const cf = chk.value;
          partsDraft.forEach((pt) => {
            pt.chapters = pt.chapters.filter((x) => x !== cf);
          });
          if (chk.checked) {
            partsDraft[pIdx].chapters.push(cf);
          }
          renderBody();
        });
      });
  };

  openModal(
    '全书 @part 分编编排器（重生成 book_source.md 时自动保留）',
    `
      <div class="subbar" style="margin-bottom:0;">
        <span style="font-size:12px; color:var(--ink-soft);">为章节归属分编，构建 PDF 时自动按编首章插入 <code>@part</code> 标记。</span>
        <button id="btnAddNewPart" class="btn" type="button">+ 新增分编</button>
      </div>
      <div id="partsModalContent"></div>
    `,
    `
      <button id="btnPartsCancel" class="btn" type="button">取消</button>
      <button id="btnPartsSave" class="btn btn-primary" type="button">保存分编配置</button>
    `,
  );
  renderBody();
  el('btnAddNewPart').addEventListener('click', () => {
    partsDraft.push({ title: `第${partsDraft.length + 1}编 新分编`, chapters: [] });
    renderBody();
  });
  el('btnPartsCancel').addEventListener('click', closeModal);
  el('btnPartsSave').addEventListener('click', async () => {
    const clean = partsDraft.filter((pt) => pt.title.trim());
    try {
      const res = await app.callServerTool({
        name: 'save_book_parts',
        arguments: { project_dir: p.projectDir, parts: clean },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
        state.project = sc.activeProject;
      }
      closeModal();
      actions.renderAll();
      showBanner(`已保存 ${clean.length} 个分编配置至 book-meta.json`);
    } catch (err) {
      showBanner(`保存分编失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}


export function openResetStudioConfirm() {
  const curName = state.project?.projectName;
  openModal(
    '确认一键初始化工作台？',
    `
      <div class="toast" style="background:#fff4ef; color:#8f2d1b; box-shadow: inset 0 1px 2px rgba(255,255,255,0.8);">
        <span>此操作将清空工作台当前测试数据与状态缓存，使应用恢复到全新的未加载初始状态。</span>
      </div>
      <div class="subcard" style="padding:12px 14px; font-size:12px; line-height:1.7; color:var(--ink-soft);">
        <div><strong>即将清空：</strong></div>
        <div>• 当前已加载项目${curName ? `（《${escapeHtml(curName)}》）` : ''}与下拉项目历史列表</div>
        <div>• 所有工作台内存缓存（章节列表、审稿检查结果、登记簿状态、图库预览与交付构建日志）</div>
        <div>• 封面工作台与 Stage 6 交付中心表单中的临时参数</div>
        <div>• 本地工作台最近访问记录与临时报告缓存（<code>.studio-data/</code>）</div>
      </div>
      <div style="font-size:12px; color:#2b6645; background:#ebf6ee; padding:10px 13px; border-radius:14px; line-height:1.6;">
        <strong>数据安全保障：</strong>您的本地硬盘书籍原稿文件夹及导出成品文件<strong>不会被删除</strong>，后续随时可通过「重新扫描」或「加载目录」重新打开。
      </div>
    `,
    `
      <button id="btnResetCancel" class="btn" type="button">取消</button>
      <button id="btnResetConfirm" class="btn btn-danger-solid" type="button">确认初始化并清空</button>
    `,
  );

  el('btnResetCancel').addEventListener('click', closeModal);
  el('btnResetConfirm').addEventListener('click', async () => {
    const confirmBtn = el<HTMLButtonElement>('btnResetConfirm');
    const cancelBtn = el<HTMLButtonElement>('btnResetCancel');
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    confirmBtn.textContent = '正在初始化...';
    try {
      await app.callServerTool({
        name: 'reset_studio_state',
        arguments: {},
      });
      resetClientStateToInitial();
      closeModal();
      actions.renderAll();
      showBanner('工作台已一键初始化为全新初始状态（本地磁盘书籍原稿文件已保留）。');
    } catch (err) {
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      confirmBtn.textContent = '确认初始化并清空';
      showBanner(`初始化失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

