import { bindChartTooltips, buildDeliverablesSizeChartSvg, buildFlyleafPreviewCardHtml } from '../charts.js';
import { openInlineEditor, readImageFileAsDataUrl } from '../modals.js';
import { openBlurbEditorModal, openHtmlReaderModal } from '../p3modals.js';
import { openEpubInspectorModal, openPdfInspectorModal } from '../p5modals.js';
import { openPromoStudioModal } from '../p6modals.js';
import {
  openDeliveryPreflightModal,
  openDocxInspectorModal,
  startOneClickReleaseMacro,
} from '../p7modals.js';
import { openDerivativeAssetsModal, openEbookVerifyModal } from '../p8modals.js';
import {
  actions,
  app,
  el,
  escapeHtml,
  formatBytes,
  openFileInAuxPane,
  showBanner,
  state,
} from '../state.js';
import type { BuildResult, EnvStatus, ProjectOverview, ProjectRegistries, VisualTheme } from '../types.js';

export function syncDeliverFormFromRegistries(reg: ProjectRegistries) {
  const th = reg.defaults.visualTheme || state.project?.bookMeta?.visualTheme || 'copper';
  const presetMap: Record<VisualTheme, 'song' | 'business' | 'warm' | 'magazine'> = {
    copper: 'song',
    business: 'business',
    warm: 'warm',
    magazine: 'magazine',
  };
  state.deliverForm = {
    title: reg.defaults.title || '',
    subtitle: reg.defaults.subtitle || '',
    author: reg.defaults.author || '',
    filePrefix: reg.defaults.filePrefix || '',
    slug: reg.defaults.slug || '',
    htmlPreset: presetMap[th] || state.deliverForm.htmlPreset || 'song',
    pageSize: state.deliverForm.pageSize || 'a4',
    cover: reg.defaults.cover || '',
    flyleafImage: reg.defaults.flyleafImage || '',
    flyleafImageBase64: '',
    flyleafImageName: '',
    flyleafCaption: reg.defaults.flyleafCaption || '',
    stripCites: true,
    regenPdfMd: Boolean(reg.metaSync?.missingPartLead || reg.metaSync?.bookMetaNewer),
  };
}

export function renderDeliverTab() {
  const root = el('tab-deliver');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目。</div>`;
    return;
  }
  if (state.loadingRegistries && (!state.registries || state.registries.projectDir !== p.projectDir)) {
    root.innerHTML = `<div class="empty-state">正在扫描 Stage 6 交付物状态...</div>`;
    return;
  }
  if (!state.registries || state.registries.projectDir !== p.projectDir) {
    root.innerHTML = `<div class="empty-state">尚未加载交付配置。<button id="btnLoadDeliver" class="btn" type="button">立即加载</button></div>`;
    el('btnLoadDeliver').addEventListener('click', () => actions.fetchRegistries(true));
    return;
  }

  const reg = state.registries;
  const f = state.deliverForm;
  const busy = Boolean(state.buildingTarget);
  const br = state.buildResult;
  const env = state.envStatus || reg.envStatus || null;
  const notePath =
    reg.deliveryNotePath ||
    `${reg.projectDir.replace(/[\\/]+$/, '')}${reg.projectDir.includes('\\') ? '\\' : '/'}交付说明.md`;
  const needMetaSyncWarn = Boolean(reg.metaSync?.hasBookSource && (reg.metaSync.missingPartLead || reg.metaSync.bookMetaNewer));

  const envBarHtml = env
    ? `
    <div class="env-bar">
      <div class="env-pills">
        <strong style="font-size:12px;">运行环境自检：</strong>
        <span class="badge ${env.pythonOk ? 'badge-ok' : 'badge-err'}">${env.pythonOk ? `${escapeHtml(env.pythonCmd)} ${escapeHtml(env.pythonVersion)}` : 'Python 不可用'}</span>
        <span class="badge ${env.packages.docx ? 'badge-ok' : 'badge-warn'}">python-docx</span>
        <span class="badge ${env.packages.pil ? 'badge-ok' : 'badge-warn'}">Pillow</span>
        <span class="badge ${env.packages.reportlab ? 'badge-ok' : 'badge-warn'}">reportlab</span>
        <span class="badge ${env.packages.pypdf ? 'badge-ok' : 'badge-warn'}">pypdf</span>
        <span class="badge ${env.pdfSkillReady ? 'badge-ok' : 'badge-warn'}">book-pdf-style</span>
      </div>
      <div class="controls">
        ${!env.allReady && env.installHint ? `<code style="font-size:11px;">${escapeHtml(env.installHint)}</code>` : ''}
        <button id="btnRecheckEnv" class="btn" type="button" ${state.checkingEnv ? 'disabled' : ''} style="min-height:26px; padding:3px 9px; font-size:11px;">
          ${state.checkingEnv ? '检测中...' : '重新检测'}
        </button>
      </div>
    </div>
  `
    : '';

  root.innerHTML = `
    ${envBarHtml}
    <div class="subcard" style="margin-bottom:14px;">
      <div class="subbar">
        <strong>构建参数设置（输出至项目根目录）</strong>
        <div class="controls">
          <button id="btnEditBlurb" class="btn" type="button">配套简介 (blurb.md)</button>
          <button id="btnOpenPromoStudio" class="btn" type="button">宣发物料与金句卡</button>
          <button id="btnDerivativeAssets" class="btn" type="button">衍生资产库 (口播/卡片)</button>
          <button id="btnGenDeliveryNote" class="btn" type="button" ${busy || state.generatingNote ? 'disabled' : ''}>
            ${state.generatingNote ? '生成说明中...' : p.artifacts.hasDeliveryNote ? '更新《交付说明.md》' : '生成《交付说明.md》'}
          </button>
          ${p.artifacts.hasDeliveryNote ? `<button id="btnEditDeliveryNote" class="btn" type="button">编辑交付说明</button>` : ''}
          <button id="btnExportMergedMd" class="btn" type="button" ${busy ? 'disabled' : ''}>导出全文合稿 (.md)</button>
          <button id="btnExportSampleBundle" class="btn" type="button" ${busy ? 'disabled' : ''}>导出试读样章 (前2章)</button>
          <button id="btnExportZip" class="btn" type="button" ${busy ? 'disabled' : ''}>导出全书归档 (.zip)</button>
          <button id="btnResetDeliver" class="btn" type="button" ${busy ? 'disabled' : ''}>重置为项目默认值</button>
          <button id="btnPreflight" class="btn" type="button" ${busy ? 'disabled' : ''}>起飞前体检</button>
          <button id="btnBuildAll" class="btn" type="button" ${busy ? 'disabled' : ''}>
            ${state.buildingTarget === 'all' ? '正在构建全套...' : '一键构建全套交付物'}
          </button>
          <button id="btnReleaseMacro" class="btn btn-primary" type="button" ${busy ? 'disabled' : ''}>
            ${state.buildingTarget === 'macro' ? '发布流水线执行中...' : '一键终极发布'}
          </button>
        </div>
      </div>

      <div class="form-grid">
      <div class="field">
        <label>书名 (必填)</label>
        <input id="dfTitle" class="input" type="text" value="${escapeHtml(f.title)}" />
      </div>
      <div class="field">
        <label>副标题</label>
        <input id="dfSubtitle" class="input" type="text" value="${escapeHtml(f.subtitle)}" />
      </div>
      <div class="field">
        <label>作者署名</label>
        <input id="dfAuthor" class="input" type="text" value="${escapeHtml(f.author)}" />
      </div>
      <div class="field">
        <label>输出文件名前缀</label>
        <input id="dfPrefix" class="input" type="text" value="${escapeHtml(f.filePrefix)}" />
      </div>
      <div class="field">
        <label>HTML 纸色版式预设</label>
        <select id="dfHtmlPreset" class="select" style="max-width:none;">
          ${(['song', 'magazine', 'business', 'warm'] as const)
            .map((opt) => `<option value="${opt}" ${f.htmlPreset === opt ? 'selected' : ''}>${opt}</option>`)
            .join('')}
        </select>
      </div>
      <div class="field">
        <label>铜金 PDF 开本</label>
        <select id="dfPageSize" class="select" style="max-width:none;">
          ${(['a4', '16k', 'b5'] as const)
            .map((opt) => `<option value="${opt}" ${f.pageSize === opt ? 'selected' : ''}>${opt.toUpperCase()}</option>`)
            .join('')}
        </select>
      </div>
      <div class="field" style="grid-column: 1 / -1;">
        <label>封面图路径（可选；留空则使用极简铜金封面）</label>
        <div class="project-bar">
          ${
            reg.coverCandidates.length > 0
              ? `<select id="dfCoverPick" class="select" aria-label="选择候选封面图">
                  <option value="">-- 无封面 (极简铜金) --</option>
                  ${reg.coverCandidates
                    .map((cp) => {
                      const label = cp.split(/[\\/]/).slice(-2).join('/');
                      return `<option value="${escapeHtml(cp)}" ${f.cover === cp ? 'selected' : ''}>${escapeHtml(label)}</option>`;
                    })
                    .join('')}
                </select>`
              : ''
          }
          <input id="dfCover" class="input input-path" type="text" value="${escapeHtml(f.cover)}" placeholder="可选：输入或从左侧选择封面图路径" />
        </div>
      </div>
      <div class="field" style="grid-column: 1 / -1;">
        <label>全书视觉主题预设（联动 HTML 纸色、扉页与封面推荐流派）</label>
        <div class="style-chips" style="margin-bottom:0;">
          ${(
            [
              { id: 'copper', label: '铜金典藏 (song)' },
              { id: 'business', label: '现代商务 (business)' },
              { id: 'warm', label: '温润人文 (warm)' },
              { id: 'magazine', label: '杂志风尚 (magazine)' },
            ] as const
          )
            .map(
              (th) =>
                `<button class="style-chip ${(p.bookMeta?.visualTheme || reg.defaults.visualTheme || 'copper') === th.id ? 'active' : ''}" data-visual-theme="${th.id}" type="button">${th.label}</button>`,
            )
            .join('')}
        </div>
      </div>
      <div class="field" style="grid-column: 1 / -1;">
        <label>扉页二维码 / 引导图片（可选；右侧为版权扉页实时预览，同步至四端交付）</label>
        <div class="flyleaf-split">
          <div style="display:flex; flex-direction:column; gap:6px; min-width:0;">
            <div class="project-bar">
              ${
                (reg.flyleafCandidates?.length || 0) > 0
                  ? `<select id="dfFlyleafPick" class="select" aria-label="选择候选扉页引导图片">
                      <option value="">-- 不放置扉页引导图 --</option>
                      ${reg.flyleafCandidates!
                        .map((fp) => {
                          const label = fp.split(/[\\/]/).slice(-2).join('/');
                          return `<option value="${escapeHtml(fp)}" ${f.flyleafImage === fp ? 'selected' : ''}>${escapeHtml(label)}</option>`;
                        })
                        .join('')}
                    </select>`
                  : ''
              }
              <input id="dfFlyleafImage" class="input input-path" type="text" value="${escapeHtml(f.flyleafImage)}" placeholder="${f.flyleafImageBase64 ? `已上传：${escapeHtml(f.flyleafImageName)}（构建时自动保存）` : '可选：输入、选择或右侧上传本地二维码/引导图'}" />
              <input id="dfFlyleafFile" type="file" accept=".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif" class="hidden" />
              <button id="btnDfFlyleafUpload" class="btn" type="button">上传图片</button>
              ${f.flyleafImage || f.flyleafImageBase64 ? `<button id="btnDfFlyleafClear" class="btn" type="button">清除</button>` : ''}
            </div>
            <textarea id="dfFlyleafCaption" class="textarea-mini" placeholder="引导图片下方文案（选填；留空则仅显示图片不显示文字，支持换行或 | 分隔）">${escapeHtml(f.flyleafCaption)}</textarea>
          </div>
          <div id="dfFlyleafPreviewBox">
            ${(() => {
              const visMatch = f.flyleafImage
                ? state.visuals?.images.find((im) => im.path === f.flyleafImage || im.relToRoot === f.flyleafImage)
                : undefined;
              const previewImg =
                f.flyleafImageBase64 ||
                visMatch?.thumbUrl ||
                (f.flyleafImage && state.flyleafPreviewFor === f.flyleafImage ? state.flyleafPreviewUrl : '');
              return buildFlyleafPreviewCardHtml({
                title: f.title,
                subtitle: f.subtitle,
                author: f.author,
                imgSrc: previewImg,
                hasImgHint: Boolean(f.flyleafImage),
                caption: f.flyleafCaption,
                theme: p.bookMeta?.visualTheme || reg.defaults.visualTheme || 'copper',
              });
            })()}
          </div>
        </div>
      </div>
    </div>

    <div class="controls">
      <label class="check-inline">
        <input id="dfStripCites" type="checkbox" ${f.stripCites ? 'checked' : ''} />
        清除编辑引用标记（--strip-cites，终稿交付必选）
      </label>
      <label class="check-inline">
        <input id="dfRegenPdfMd" type="checkbox" ${f.regenPdfMd ? 'checked' : ''} />
        重生成 book_source.md（修改了分编/编导语或正文增删时必须勾选）
      </label>
    </div>
    ${
      needMetaSyncWarn
        ? `
      <div class="toast" style="margin-top:8px; margin-bottom:0; justify-content:space-between;">
        <span>检测到 <code>book-meta.json</code> 的分编或编导语较 <code>book_source.md</code> 更新，已自动为您勾选「重生成 book_source.md」以同步至 PDF。</span>
      </div>
    `
        : ''
    }
    </div>

    <div class="subcard" style="margin-bottom:14px;">
      <div class="subcard-title">
        <span>Stage 6 五件套与源文件体积分布</span>
        <span class="badge badge-ok">${reg.deliverables.filter((d) => d.exists).length} / ${reg.deliverables.length} 已生成</span>
      </div>
      ${buildDeliverablesSizeChartSvg(reg.deliverables)}
    </div>

    <div class="deliver-grid">
      ${reg.deliverables
        .map((d) => {
          const actionTarget = d.kind === 'pdf_md' ? null : d.kind;
          return `
          <div class="deliver-card">
            <div class="deliver-head">
              <strong>${escapeHtml(d.label)}</strong>
              <span class="badge ${d.exists ? 'badge-ok' : ''}">${d.exists ? formatBytes(d.sizeBytes) || '已存在' : '未生成'}</span>
            </div>
            <div class="deliver-meta">${d.exists && d.fileName ? escapeHtml(d.fileName) : '尚未在根目录检测到对应产物'}</div>
            <div class="controls" style="margin-top:auto;">
              ${
                actionTarget
                  ? `<button class="btn" data-build-target="${actionTarget}" type="button" ${busy ? 'disabled' : ''}>
                      ${state.buildingTarget === actionTarget ? '构建中...' : d.exists ? '重新生成' : '立即生成'}
                    </button>`
                  : ''
              }
              ${
                d.kind === 'docx' && d.exists && d.path
                  ? `<button class="btn btn-primary" data-verify-docx="${escapeHtml(d.path)}" data-verify-label="${escapeHtml(d.fileName || d.label)}" type="button">终稿质检</button>`
                  : ''
              }
              ${
                d.kind === 'html' && d.exists && d.path
                  ? `<button class="btn btn-primary" data-preview-html="${escapeHtml(d.path)}" data-preview-label="${escapeHtml(d.fileName || d.label)}" type="button">试读预览</button>
                     <button class="btn" data-verify-ebook="${escapeHtml(d.path)}" data-verify-elabel="${escapeHtml(d.fileName || d.label)}" type="button">质检</button>`
                  : ''
              }
              ${
                (d.kind === 'pdf' || d.kind === 'pdf_sample') && d.exists && d.path
                  ? `<button class="btn btn-primary" data-inspect-pdf="${escapeHtml(d.path)}" data-inspect-label="${escapeHtml(d.fileName || d.label)}" type="button">体检/预览</button>`
                  : ''
              }
              ${
                d.kind === 'epub' && d.exists && d.path
                  ? `<button class="btn btn-primary" data-inspect-epub="${escapeHtml(d.path)}" data-inspect-label="${escapeHtml(d.fileName || d.label)}" type="button">结构体检</button>
                     <button class="btn" data-verify-ebook="${escapeHtml(d.path)}" data-verify-elabel="${escapeHtml(d.fileName || d.label)}" type="button">质检</button>`
                  : ''
              }
              ${
                d.exists && d.path
                  ? `<button class="btn" data-open-deliver="${escapeHtml(d.path)}" type="button">打开</button>`
                  : ''
              }
            </div>
          </div>
        `;
        })
        .join('')}
    </div>

    ${
      br
        ? `
      <div style="margin-top: 8px;">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
          <strong>最近一次构建结果</strong>
          <span class="badge ${br.allOk ? 'badge-ok' : 'badge-err'}">${br.allOk ? '全部通过' : '存在失败步骤'}</span>
        </div>
        <div class="chapter-list">
          ${br.steps
            .map(
              (st) => `
            <div class="issue-row" style="flex-direction:column; gap:4px;">
              <div style="display:flex; width:100%; justify-content:space-between; align-items:center;">
                <strong>${escapeHtml(st.step)}</strong>
                <span class="badge ${st.ok ? 'badge-ok' : 'badge-err'}">${st.ok ? `成功 ${formatBytes(st.sizeBytes)}` : `失败 (退出码 ${st.exitCode})`}</span>
              </div>
              ${st.stdout || st.stderr ? `<pre class="pre-log" style="width:100%; margin:0;">${escapeHtml((st.stdout || '') + (st.stderr ? '\n[STDERR]\n' + st.stderr : ''))}</pre>` : ''}
            </div>
          `,
            )
            .join('')}
        </div>
      </div>
    `
        : ''
    }
  `;

  const refreshFlyleafPreview = () => {
    const box = document.getElementById('dfFlyleafPreviewBox');
    if (!box) return;
    const visMatch = state.deliverForm.flyleafImage
      ? state.visuals?.images.find(
          (im) => im.path === state.deliverForm.flyleafImage || im.relToRoot === state.deliverForm.flyleafImage,
        )
      : undefined;
    const imgSrc =
      state.deliverForm.flyleafImageBase64 ||
      visMatch?.thumbUrl ||
      (state.deliverForm.flyleafImage && state.flyleafPreviewFor === state.deliverForm.flyleafImage
        ? state.flyleafPreviewUrl
        : '');
    box.innerHTML = buildFlyleafPreviewCardHtml({
      title: state.deliverForm.title,
      subtitle: state.deliverForm.subtitle,
      author: state.deliverForm.author,
      imgSrc,
      hasImgHint: Boolean(state.deliverForm.flyleafImage),
      caption: state.deliverForm.flyleafCaption,
      theme: p.bookMeta?.visualTheme || reg.defaults.visualTheme || 'copper',
    });
  };

  if (
    f.flyleafImage &&
    !f.flyleafImageBase64 &&
    state.flyleafPreviewFor !== f.flyleafImage &&
    !state.visuals?.images.some((im) => im.path === f.flyleafImage || im.relToRoot === f.flyleafImage)
  ) {
    const targetImg = f.flyleafImage;
    state.flyleafPreviewFor = targetImg;
    state.flyleafPreviewUrl = '';
    app
      .callServerTool({
        name: 'get_image_preview',
        arguments: { project_dir: reg.projectDir, image_path: targetImg },
      })
      .then((res) => {
        const sc = res.structuredContent as { dataUrl?: string | null } | undefined;
        if (sc?.dataUrl && state.deliverForm.flyleafImage === targetImg) {
          state.flyleafPreviewUrl = sc.dataUrl;
          refreshFlyleafPreview();
        }
      })
      .catch(() => undefined);
  }

  root.querySelectorAll<HTMLButtonElement>('[data-visual-theme]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const th = btn.dataset.visualTheme as VisualTheme;
      const presetMap: Record<VisualTheme, 'song' | 'business' | 'warm' | 'magazine'> = {
        copper: 'song',
        business: 'business',
        warm: 'warm',
        magazine: 'magazine',
      };
      const coverPresetMap: Record<VisualTheme, 'oriental' | 'architectural' | 'humanist' | 'prism'> = {
        copper: 'oriental',
        business: 'architectural',
        warm: 'humanist',
        magazine: 'prism',
      };
      state.deliverForm.htmlPreset = presetMap[th];
      state.coverForm.stylePreset = coverPresetMap[th];
      if (state.project?.bookMeta) state.project.bookMeta.visualTheme = th;
      if (state.registries) state.registries.defaults.visualTheme = th;
      renderDeliverTab();
      try {
        await app.callServerTool({
          name: 'save_visual_theme',
          arguments: { project_dir: reg.projectDir, visual_theme: th },
        });
        showBanner(`已联动切换全书视觉主题为「${btn.textContent}」`);
      } catch (err) {
        showBanner(`保存主题失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  });

  el<HTMLInputElement>('dfTitle').addEventListener('input', (e) => {
    state.deliverForm.title = (e.target as HTMLInputElement).value;
    refreshFlyleafPreview();
  });
  el<HTMLInputElement>('dfSubtitle').addEventListener('input', (e) => {
    state.deliverForm.subtitle = (e.target as HTMLInputElement).value;
    refreshFlyleafPreview();
  });
  el<HTMLInputElement>('dfAuthor').addEventListener('input', (e) => {
    state.deliverForm.author = (e.target as HTMLInputElement).value;
    refreshFlyleafPreview();
  });
  el<HTMLInputElement>('dfPrefix').addEventListener('input', (e) => {
    state.deliverForm.filePrefix = (e.target as HTMLInputElement).value;
  });
  el<HTMLSelectElement>('dfHtmlPreset').addEventListener('change', (e) => {
    state.deliverForm.htmlPreset = (e.target as HTMLSelectElement).value as 'song' | 'magazine' | 'business' | 'warm';
  });
  el<HTMLSelectElement>('dfPageSize').addEventListener('change', (e) => {
    state.deliverForm.pageSize = (e.target as HTMLSelectElement).value as 'a4' | 'b5' | '16k';
  });

  const coverPick = document.getElementById('dfCoverPick') as HTMLSelectElement | null;
  if (coverPick) {
    coverPick.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      state.deliverForm.cover = val;
      el<HTMLInputElement>('dfCover').value = val;
    });
  }
  el<HTMLInputElement>('dfCover').addEventListener('input', (e) => {
    const val = (e.target as HTMLInputElement).value;
    state.deliverForm.cover = val;
    if (coverPick) {
      coverPick.value = reg.coverCandidates.includes(val) ? val : '';
    }
  });
  const flyleafPick = document.getElementById('dfFlyleafPick') as HTMLSelectElement | null;
  if (flyleafPick) {
    flyleafPick.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      state.deliverForm.flyleafImage = val;
      state.deliverForm.flyleafImageBase64 = '';
      state.deliverForm.flyleafImageName = '';
      el<HTMLInputElement>('dfFlyleafImage').value = val;
      state.flyleafPreviewFor = '';
      state.flyleafPreviewUrl = '';
      renderDeliverTab();
    });
  }
  el<HTMLInputElement>('dfFlyleafImage').addEventListener('input', (e) => {
    const val = (e.target as HTMLInputElement).value;
    state.deliverForm.flyleafImage = val;
    state.deliverForm.flyleafImageBase64 = '';
    state.deliverForm.flyleafImageName = '';
    if (flyleafPick) {
      flyleafPick.value = reg.flyleafCandidates?.includes(val) ? val : '';
    }
    refreshFlyleafPreview();
  });
  el('btnDfFlyleafUpload').addEventListener('click', () => el<HTMLInputElement>('dfFlyleafFile').click());
  el<HTMLInputElement>('dfFlyleafFile').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      state.deliverForm.flyleafImageBase64 = await readImageFileAsDataUrl(file);
      state.deliverForm.flyleafImageName = file.name;
      state.deliverForm.flyleafImage = '';
      renderDeliverTab();
      showBanner(`已选取扉页引导图 ${file.name}，点击构建后将自动写入 drafts/figs/`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : String(err));
    }
  });
  const clearFlyleafBtn = document.getElementById('btnDfFlyleafClear');
  if (clearFlyleafBtn) {
    clearFlyleafBtn.addEventListener('click', () => {
      state.deliverForm.flyleafImage = '';
      state.deliverForm.flyleafImageBase64 = '';
      state.deliverForm.flyleafImageName = '';
      renderDeliverTab();
    });
  }
  el<HTMLTextAreaElement>('dfFlyleafCaption').addEventListener('input', (e) => {
    state.deliverForm.flyleafCaption = (e.target as HTMLTextAreaElement).value;
    refreshFlyleafPreview();
  });
  el<HTMLInputElement>('dfStripCites').addEventListener('change', (e) => {
    state.deliverForm.stripCites = (e.target as HTMLInputElement).checked;
  });
  el<HTMLInputElement>('dfRegenPdfMd').addEventListener('change', (e) => {
    state.deliverForm.regenPdfMd = (e.target as HTMLInputElement).checked;
  });

  document.getElementById('btnRecheckEnv')?.addEventListener('click', async () => {
    state.checkingEnv = true;
    renderDeliverTab();
    try {
      const res = await app.callServerTool({ name: 'check_environment', arguments: { force: true } });
      const sc = res.structuredContent as { envStatus?: EnvStatus } | undefined;
      if (sc?.envStatus) {
        state.envStatus = sc.envStatus;
        if (state.registries) state.registries.envStatus = sc.envStatus;
      }
      showBanner(sc?.envStatus?.allReady ? '运行环境自检全部通过！' : '部分依赖尚未就绪，请按右侧提示安装。');
    } catch (err) {
      showBanner(`环境检测失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      state.checkingEnv = false;
      renderDeliverTab();
    }
  });

  document.getElementById('btnEditBlurb')?.addEventListener('click', () => {
    openBlurbEditorModal(p);
  });
  document.getElementById('btnOpenPromoStudio')?.addEventListener('click', () => {
    openPromoStudioModal(p);
  });
  document.getElementById('btnDerivativeAssets')?.addEventListener('click', () => {
    openDerivativeAssetsModal(p);
  });

  document.getElementById('btnExportMergedMd')?.addEventListener('click', async () => {
    const btn = document.getElementById('btnExportMergedMd') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '合稿导出中...';
    }
    try {
      const res = await app.callServerTool({
        name: 'export_merged_markdown',
        arguments: {
          project_dir: reg.projectDir,
          file_prefix: state.deliverForm.filePrefix.trim() || undefined,
          strip_cites: state.deliverForm.stripCites,
        },
      });
      const sc = res.structuredContent as { merged?: { fileName?: string; chapterCount?: number; charCount?: number; sizeBytes?: number } } | undefined;
      const m = sc?.merged;
      showBanner(`全文合稿已导出：${m?.fileName || '全文合稿.md'}（${m?.chapterCount || 0} 章，${(m?.charCount || 0).toLocaleString('zh-CN')} 字，${formatBytes(m?.sizeBytes)}）`);
    } catch (err) {
      showBanner(`合稿导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '导出全文合稿 (.md)';
      }
    }
  });

  document.getElementById('btnExportSampleBundle')?.addEventListener('click', async () => {
    if (!state.deliverForm.title.trim()) {
      showBanner('请先填写书名后再导出推广试读样章。');
      return;
    }
    const btn = document.getElementById('btnExportSampleBundle') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '样章生成中...';
    }
    try {
      const th =
        state.project?.bookMeta?.visualTheme ||
        state.registries?.defaults.visualTheme ||
        (state.deliverForm.htmlPreset === 'song' ? 'copper' : state.deliverForm.htmlPreset);
      const res = await app.callServerTool({
        name: 'export_sample_bundle',
        arguments: {
          project_dir: reg.projectDir,
          version: state.version,
          title: state.deliverForm.title.trim(),
          subtitle: state.deliverForm.subtitle.trim() || undefined,
          author: state.deliverForm.author.trim() || undefined,
          file_prefix: state.deliverForm.filePrefix.trim() || undefined,
          visual_theme: th,
          sample_chapters: 2,
          strip_cites: state.deliverForm.stripCites,
        },
      });
      const sc = res.structuredContent as { sampleBundle?: { outputs?: Array<{ fileName: string; ok: boolean }> } } | undefined;
      const names = (sc?.sampleBundle?.outputs || []).filter((o) => o.ok).map((o) => o.fileName).join(' + ');
      showBanner(`推广试读样章（前 2 章）已导出：${names || '完成'}`);
    } catch (err) {
      showBanner(`试读样章导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '导出试读样章 (前2章)';
      }
    }
  });

  document.getElementById('btnExportZip')?.addEventListener('click', async () => {
    const btn = document.getElementById('btnExportZip') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '打包归档中...';
    }
    try {
      const res = await app.callServerTool({
        name: 'export_project_archive',
        arguments: {
          project_dir: reg.projectDir,
          file_prefix: state.deliverForm.filePrefix.trim() || undefined,
        },
      });
      const sc = res.structuredContent as { archive?: { fileName?: string; fileCount?: number; sizeBytes?: number } } | undefined;
      const ar = sc?.archive;
      showBanner(`全书归档压缩包已生成：${ar?.fileName || 'archive.zip'}（共纳入 ${ar?.fileCount || 0} 个文件，${formatBytes(ar?.sizeBytes)}）`);
    } catch (err) {
      showBanner(`归档导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '导出全书归档 (.zip)';
      }
    }
  });

  document.getElementById('btnEditDeliveryNote')?.addEventListener('click', () => {
    openInlineEditor(notePath, '交付说明');
  });

  document.getElementById('btnGenDeliveryNote')?.addEventListener('click', async () => {
    if (state.generatingNote) return;
    state.generatingNote = true;
    renderDeliverTab();
    try {
      const res = await app.callServerTool({
        name: 'generate_delivery_note',
        arguments: {
          project_dir: reg.projectDir,
          title: state.deliverForm.title.trim() || undefined,
          author: state.deliverForm.author.trim() || undefined,
          slug: state.deliverForm.slug.trim() || undefined,
        },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === reg.projectDir) {
        state.project = sc.activeProject;
      }
      showBanner('已生成/更新根目录《交付说明.md》，可点击「编辑交付说明」查看或微调。');
    } catch (err) {
      showBanner(`生成交付说明失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      state.generatingNote = false;
      actions.renderAll();
    }
  });

  el('btnResetDeliver').addEventListener('click', () => {
    syncDeliverFormFromRegistries(reg);
    renderDeliverTab();
  });
  el('btnBuildAll').addEventListener('click', () => runDeliverableBuild('all'));
  document.getElementById('btnPreflight')?.addEventListener('click', () => {
    openDeliveryPreflightModal(reg.projectDir);
  });
  document.getElementById('btnReleaseMacro')?.addEventListener('click', () => {
    startOneClickReleaseMacro();
  });

  root.querySelectorAll<HTMLButtonElement>('[data-verify-docx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pth = btn.dataset.verifyDocx;
      const lbl = btn.dataset.verifyLabel || '终稿 DOCX';
      if (pth) openDocxInspectorModal(reg.projectDir, pth, lbl);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-build-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.buildTarget as 'docx' | 'epub' | 'html' | 'pdf_sample' | 'pdf';
      runDeliverableBuild(target);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-preview-html]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pth = btn.dataset.previewHtml;
      const lbl = btn.dataset.previewLabel || 'HTML 电子书';
      if (pth) openHtmlReaderModal(reg.projectDir, pth, lbl);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-inspect-pdf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pth = btn.dataset.inspectPdf;
      const lbl = btn.dataset.inspectLabel || 'PDF 交付物';
      if (pth) openPdfInspectorModal(reg.projectDir, pth, lbl);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-inspect-epub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pth = btn.dataset.inspectEpub;
      const lbl = btn.dataset.inspectLabel || 'EPUB 电子书';
      if (pth) openEpubInspectorModal(reg.projectDir, pth, lbl);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-verify-ebook]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pth = btn.dataset.verifyEbook;
      const lbl = btn.dataset.verifyElabel || '电子书';
      if (pth) openEbookVerifyModal(reg.projectDir, pth, lbl);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-open-deliver]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pth = btn.dataset.openDeliver;
      if (pth) openFileInAuxPane(pth);
    });
  });

  bindChartTooltips(root);
}

/* ==================== 调度与数据请求 ==================== */

export async function runDeliverableBuild(target: 'docx' | 'epub' | 'html' | 'pdf_sample' | 'pdf' | 'all') {
  if (!state.project || state.buildingTarget) return;
  if (!state.deliverForm.title.trim()) {
    showBanner('请先填写书名后再开始构建。');
    return;
  }
  state.buildingTarget = target;
  showBanner(null);
  renderDeliverTab();

  try {
    const res = await app.callServerTool({
      name: 'build_deliverable',
      arguments: {
        project_dir: state.project.projectDir,
        version: state.version,
        target,
        title: state.deliverForm.title.trim(),
        subtitle: state.deliverForm.subtitle.trim() || undefined,
        author: state.deliverForm.author.trim() || undefined,
        slug: state.deliverForm.slug.trim() || undefined,
        file_prefix: state.deliverForm.filePrefix.trim() || undefined,
        html_preset: state.deliverForm.htmlPreset,
        visual_theme:
          state.project?.bookMeta?.visualTheme ||
          state.registries?.defaults.visualTheme ||
          (state.deliverForm.htmlPreset === 'song' ? 'copper' : state.deliverForm.htmlPreset),
        page_size: state.deliverForm.pageSize,
        cover: state.deliverForm.cover.trim() || undefined,
        flyleaf_image: state.deliverForm.flyleafImage.trim() || undefined,
        flyleaf_image_base64: state.deliverForm.flyleafImageBase64 || undefined,
        flyleaf_image_name: state.deliverForm.flyleafImageName || undefined,
        flyleaf_caption: state.deliverForm.flyleafCaption.trim() || undefined,
        strip_cites: state.deliverForm.stripCites,
        regen_pdf_md: state.deliverForm.regenPdfMd,
      },
    });
    const sc = res.structuredContent as { buildResult?: BuildResult } | undefined;
    if (sc?.buildResult) {
      state.buildResult = sc.buildResult;
      state.deliverForm.flyleafImageBase64 = '';
      state.deliverForm.flyleafImageName = '';
      if (state.registries) {
        state.registries.deliverables = sc.buildResult.deliverables;
      }
      showBanner(
        sc.buildResult.allOk
          ? `交付物构建完成（${target}），所有步骤均已通过！`
          : `构建完成（${target}），部分步骤未通过，请查看下方日志。`,
      );
    }
  } catch (err) {
    showBanner(`构建失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.buildingTarget = null;
    actions.renderAll();
  }
}

