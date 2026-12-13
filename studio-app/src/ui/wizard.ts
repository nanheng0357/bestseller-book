import { closeModal, openModal } from './modals.js';
import { actions, app, el, escapeHtml, sendPromptToChat, showBanner, state } from './state.js';
import type { ProjectOverview } from './types.js';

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
