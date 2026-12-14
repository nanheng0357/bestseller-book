import { closeModal, openModal, readImageFileAsDataUrl } from '../modals.js';
import { openCleanUnusedImagesModal } from '../p6modals.js';
import {
  actions,
  app,
  el,
  escapeHtml,
  formatBytes,
  openFileInAuxPane,
  reqTokens,
  sendPromptToChat,
  showBanner,
  state,
} from '../state.js';
import type { ChapterSectionInfo, VisualAssetsData, VisualImageItem, VisualTheme } from '../types.js';

export const SVG_DIAGRAM_PATTERNS: Array<{ id: string; label: string; desc: string }> = [
  { id: 'contrast', label: '正反剪刀差 / 双栏对照', desc: '左右双栏对照框（如失效旧路径 vs 思想主权新路径），清晰突出冲突反差与底线结论' },
  { id: 'relay', label: '接力拆解链路 / 多步闸门', desc: '横向 3–4 步接力节点流程图，区分机器算力发散层与人类决策收口闸门' },
  { id: 'matrix', label: '二维象限 / 能力边界矩阵', desc: '带坐标轴的四象限划分或边界内外矩阵，标清可委托区与人类高风险禁区' },
  { id: 'loop', label: '认知复利回路 / 反馈闭环', desc: '圆形或圆角矩形闭环流转图，呈现输入→压缩→反问→私有资产复利循环' },
  { id: 'curve', label: '趋势曲线 / 临界拐点图', desc: '简洁干净的双曲线对比坐标图，直观展示随时间或自动化提升出现的反超拐点' },
  { id: 'pyramid', label: '认知层级 / 过滤漏斗图', desc: '自下而上的金字塔层级或三层过滤漏斗，标清每层动作与筛选口径' },
];

const THEME_PALETTES: Record<VisualTheme, string> = {
  copper: '铜金 #A77638 + 炭墨 #1F2326 + 暖象牙卡片 #FAF7F2 + 警戒赭红 #B84A39',
  business: '深海青蓝 #2F5D8A + 炭黑 #1D252C + 极简灰蓝 #F4F7FA + 琥珀高亮 #C47D2C',
  warm: '暖陶琥珀 #B66335 + 深褐墨 #2F241D + 暖米卡片 #FCF7F0 + 鼠尾草绿 #5E876F',
  magazine: '编辑酒红 #992B36 + 纯墨 #1A1A1A + 浅石卡片 #F7F5F2 + 柔灰线框 #DDD6CE',
};

async function dispatchDesignPrompt(modalTitle: string, prompt: string) {
  if (state.canMessage) {
    await sendPromptToChat(prompt);
    return;
  }
  openModal(
    modalTitle,
    `
      <div class="toast"><span>当前为全局面板视图，可复制下方设计指令粘贴到对话窗口直接执行：</span></div>
      <textarea id="designPromptCopyArea" class="textarea-brief" style="min-height:240px;" readonly>${escapeHtml(prompt)}</textarea>
    `,
    `
      <button id="btnCopyDesignPrompt" class="btn btn-primary" type="button">复制设计指令</button>
      <button id="btnCloseDesignPrompt" class="btn" type="button">关闭</button>
    `,
  );
  el('btnCloseDesignPrompt').addEventListener('click', closeModal);
  el('btnCopyDesignPrompt').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      el('btnCopyDesignPrompt').textContent = '已复制到剪贴板 ✓';
    } catch {
      el<HTMLTextAreaElement>('designPromptCopyArea').select();
      document.execCommand('copy');
      el('btnCopyDesignPrompt').textContent = '已复制 ✓';
    }
  });
}

export function syncCoverFormFromVisuals(v: VisualAssetsData) {
  const autoCover =
    v.coverMeta.cover ||
    v.images.find((i) => /cover_full|完整封面/i.test(i.name))?.path ||
    '';
  state.coverForm = {
    cover: autoCover,
    coverAccent: state.coverForm.coverAccent || '',
    sellingPoints: state.coverForm.sellingPoints || '',
    coverStyle: state.coverForm.coverStyle || '',
    coverFeedback: state.coverForm.coverFeedback || '',
  };
  if (autoCover && !state.deliverForm.cover) {
    state.deliverForm.cover = autoCover;
  }
}

export async function fetchVisualAssets(forceReset = false) {
  if (!state.project) return;
  const targetDir = state.project.projectDir;
  const token = ++reqTokens.visuals;
  state.loadingVisuals = true;
  if (state.activeTab === 'visuals') renderVisualsTab();
  try {
    const res = await app.callServerTool({
      name: 'get_visual_assets',
      arguments: { project_dir: targetDir },
    });
    if (token !== reqTokens.visuals || state.project?.projectDir !== targetDir) return;
    const sc = res.structuredContent as { visuals?: VisualAssetsData } | undefined;
    if (sc?.visuals) {
      const changed = state.visuals?.projectDir !== sc.visuals.projectDir;
      state.visuals = sc.visuals;
      if (forceReset || changed || !state.coverForm.cover) {
        syncCoverFormFromVisuals(sc.visuals);
      }
    }
  } catch (err) {
    if (token === reqTokens.visuals) {
      showBanner(`加载视觉资产失败：${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    if (token === reqTokens.visuals) {
      state.loadingVisuals = false;
      actions.renderAll();
    }
  }
}

export async function openImagePreviewModal(img: VisualImageItem) {
  if (!state.project) return;
  const isSvg = img.name.toLowerCase().endsWith('.svg');
  openModal(
    `图片预览 · ${img.name}`,
    `<div class="empty-state">正在生成高清预览...</div>`,
    `${isSvg ? `<button id="btnRenderSvgFromPreview" class="btn btn-primary" type="button">渲染为 Retina 2x PNG</button>` : ''}<button id="btnImgClose" class="btn" type="button">关闭</button>`,
  );
  el('btnImgClose').addEventListener('click', closeModal);
  document.getElementById('btnRenderSvgFromPreview')?.addEventListener('click', async () => {
    const btn = el<HTMLButtonElement>('btnRenderSvgFromPreview');
    btn.disabled = true;
    btn.textContent = '渲染 PNG 中...';
    try {
      const rRes = await app.callServerTool({
        name: 'render_svg_figure',
        arguments: {
          project_dir: state.project!.projectDir,
          svg_path: img.path,
          output_name: img.name.replace(/\.svg$/i, ''),
          width: 1600,
          height: 1200,
          dpr: 2,
          force_white_bg: true,
        },
      });
      const rSc = rRes.structuredContent as { svgRender?: { relToDrafts?: string; width?: number; height?: number } } | undefined;
      closeModal();
      showBanner(`已将 ${img.name} 渲染为出版级 PNG：${rSc?.svgRender?.relToDrafts || '完成'} (${rSc?.svgRender?.width || 1600}×${rSc?.svgRender?.height || 1200})`);
      await fetchVisualAssets(true);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '渲染为 Retina 2x PNG';
      showBanner(`SVG 渲染失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });

  try {
    const res = await app.callServerTool({
      name: 'get_image_preview',
      arguments: { project_dir: state.project.projectDir, image_path: img.path },
    });
    const sc = res.structuredContent as { dataUrl?: string | null; width?: number; height?: number; sizeBytes?: number; error?: string } | undefined;
    const chapters = state.project.chapters;
    const stem = img.name.replace(/\.[^.]+$/, '');
    const pairedSvg = state.visuals?.images.find((x) => x.name.toLowerCase() === `${stem.toLowerCase()}.svg`);
    const hasSvgSource = isSvg || Boolean(pairedSvg);
    const activeTheme = (state.project.bookMeta?.visualTheme || 'copper') as VisualTheme;
    const themePalette = THEME_PALETTES[activeTheme] || THEME_PALETTES.copper;

    const bodyHtml = `
      <div style="background:#f5f3ef; border:1px solid var(--border-warm); border-radius:8px; padding:10px; text-align:center;">
        ${
          sc?.dataUrl
            ? `<img src="${sc.dataUrl}" alt="${escapeHtml(img.name)}" style="max-width:100%; max-height:42vh; object-fit:contain; border-radius:4px;" />`
            : `<div class="empty-state">${escapeHtml(sc?.error || '预览生成失败')}</div>`
        }
      </div>
      <div class="chips" style="margin-top:0;">
        <span class="badge">${img.width ?? sc?.width ?? '?'} × ${img.height ?? sc?.height ?? '?'}</span>
        <span class="badge">${formatBytes(img.sizeBytes)}</span>
        <span class="badge">${escapeHtml(img.relToDrafts)}</span>
        <span class="badge ${hasSvgSource ? 'badge-ok' : 'badge-copper'}">
          ${hasSvgSource ? '已关联 .svg 矢量源稿' : '位图 / 非文字插画资产'}
        </span>
        <span class="badge ${img.usedInChapters.length > 0 ? 'badge-ok' : 'badge-warn'}">
          ${img.usedInChapters.length > 0 ? `已插入 ${img.usedInChapters.length} 章` : '未在正文引用'}
        </span>
      </div>
      <div class="subcard redraw-panel" style="margin-top:4px;">
        <div class="subcard-title" style="margin-bottom:8px;">
          <span>单张插图微调重绘 / 换方案重生成</span>
          <span class="badge">${escapeHtml(activeTheme)} 色板</span>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label>重绘引擎与方式</label>
          <select id="imgRedrawEngine" class="select" style="max-width:none;">
            <option value="auto" selected>智能匹配（${hasSvgSource ? '修订同名 .svg 源码并重新渲染 2x PNG' : '由 Nano Banana 3 参考原图微调或重绘非文字图案'}）</option>
            <option value="svg">强制使用引擎 A：编写/修订 SVG 矢量图并渲染 2x PNG（适合逻辑/标签图）</option>
            <option value="nano">强制使用引擎 B：Nano Banana 3 艺术隐喻插画 / 非文字性各类图案重绘</option>
          </select>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label for="imgRedrawFeedback">微调意见（如字体大小、元素删改、图案隐喻切换、留白配色调整等）</label>
          <textarea id="imgRedrawFeedback" class="textarea-brief" style="min-height:60px;" placeholder="例如：把右侧两个节点改简洁一点、去掉底部多余注释；或改用 Nano Banana 3 画一组极简几何沙漏非文字概念图案..."></textarea>
        </div>
        <div class="controls" style="justify-content:flex-end;">
          <button id="btnImgFreshRedraw" class="btn" type="button">不满意 · 换构图重绘</button>
          <button id="btnImgRefineRedraw" class="btn btn-primary" type="button">按意见微调重绘</button>
        </div>
      </div>
      ${
        chapters.length > 0
          ? `
        <div class="subcard" style="margin-top:4px;">
          <div class="subcard-title"><span>按节精准插入章节文稿</span></div>
          <div class="form-grid" style="margin-bottom:8px;">
            <div class="field">
              <label>目标章节</label>
              <select id="insTargetChap" class="select" style="max-width:none;">
                ${chapters.map((c) => `<option value="${escapeHtml(c.path)}">${escapeHtml(c.title)} (${escapeHtml(c.file)})</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>插入位置模式</label>
              <select id="insMode" class="select" style="max-width:none;">
                <option value="after_first_para">紧跟在选定小节首段之后（推荐）</option>
                <option value="after_heading">紧跟在选定 ## 小节标题下方</option>
                <option value="end">追加到章节最末尾</option>
              </select>
            </div>
            <div class="field">
              <label>定位到小节标题 (## / ###)</label>
              <select id="insTargetSec" class="select" style="max-width:none;">
                <option value="">正在解析章节小节...</option>
              </select>
            </div>
            <div class="field">
              <label>图注说明 (alt 文本)</label>
              <input id="insCaption" class="input" type="text" value="${escapeHtml(img.name.replace(/\.[^.]+$/, ''))}" />
            </div>
          </div>
          <div class="fig-md-preview" id="insMdPreview" style="margin-bottom:8px;">![${escapeHtml(img.name.replace(/\.[^.]+$/, ''))}](${escapeHtml(img.relToDrafts)})</div>
          <div class="controls" style="justify-content:flex-end;">
            <button id="btnDoInsertFig" class="btn btn-primary" type="button">按所选位置写入章节</button>
          </div>
        </div>
      `
          : ''
      }
    `;
    el('modalBody').innerHTML = bodyHtml;

    const chapSel = document.getElementById('insTargetChap') as HTMLSelectElement | null;
    const modeSel = document.getElementById('insMode') as HTMLSelectElement | null;
    const secSel = document.getElementById('insTargetSec') as HTMLSelectElement | null;
    const capInp = document.getElementById('insCaption') as HTMLInputElement | null;
    const mdPrev = document.getElementById('insMdPreview');

    const loadSections = async (chapterPath: string) => {
      if (!secSel || !state.project) return;
      secSel.innerHTML = `<option value="">加载小节中...</option>`;
      try {
        const sRes = await app.callServerTool({
          name: 'get_chapter_sections',
          arguments: { project_dir: state.project.projectDir, chapter_path: chapterPath },
        });
        const sSc = sRes.structuredContent as { sections?: ChapterSectionInfo[] } | undefined;
        const secs = sSc?.sections ?? [];
        if (secs.length === 0) {
          secSel.innerHTML = `<option value="">（该章暂无 ## 小节标题，将回退至章末）</option>`;
        } else {
          secSel.innerHTML = secs
            .map(
              (s) =>
                `<option value="${s.lineNo}">${escapeHtml(s.heading)}${s.preview ? ` — ${escapeHtml(s.preview.slice(0, 20))}...` : ''}</option>`,
            )
            .join('');
        }
      } catch {
        secSel.innerHTML = `<option value="">（读取小节失败，可切换章末追加）</option>`;
      }
    };

    if (chapSel && secSel) {
      loadSections(chapSel.value);
      chapSel.addEventListener('change', () => loadSections(chapSel.value));
    }
    if (modeSel && secSel) {
      const syncDisabled = () => {
        secSel.disabled = modeSel.value === 'end';
      };
      syncDisabled();
      modeSel.addEventListener('change', syncDisabled);
    }
    if (capInp && mdPrev) {
      capInp.addEventListener('input', () => {
        const clean = capInp.value.replace(/[\[\]\r\n]/g, ' ').trim() || '图注';
        mdPrev.textContent = `![${clean}](${img.relToDrafts})`;
      });
    }

    const btnInsert = document.getElementById('btnDoInsertFig');
    const buildRedrawPrompt = (mode: 'refine' | 'fresh', feedback: string) => {
      const selEng = (document.getElementById('imgRedrawEngine') as HTMLSelectElement | null)?.value || 'auto';
      const resolvedEng = selEng === 'auto' ? (hasSvgSource ? 'svg' : 'nano') : selEng;
      const chapRefsText = img.usedInChapters.length > 0 ? img.usedInChapters.join('、') : '暂未插入章节（请结合文件名与邻近章节上下文）';
      const svgTarget = pairedSvg?.path || img.path.replace(/\.(png|jpe?g|webp)$/i, '.svg');
      const pngNameStem = stem;

      if (resolvedEng === 'svg') {
        return [
          `请对书籍项目 ${state.project!.projectDir} 的单张插图「${img.path}」执行${mode === 'refine' ? '【按意见微调重绘】' : '【不满意换方案重绘】'}（引擎 A · SVG 矢量 Retina 2x）：`,
          `- 关联章节：${chapRefsText}`,
          hasSvgSource ? `- 现有 SVG 源码路径：${pairedSvg?.path || img.path}` : `- 目标 SVG 源码路径：${svgTarget}`,
          `- 全书统一风格：viewBox="0 0 1600 1200"，纯白融纸 #FFFFFF（无边框/灰底），配色「${themePalette}」`,
          mode === 'refine'
            ? `- 【用户微调意见】：${feedback}`
            : `- 【重绘要求】：请先阅读关联章节上下文，推翻当前构图，重新设计一版更抓人、信息密度更清爽的高定 SVG 信息图方案。`,
          `- 执行动作：读取并更新 SVG 源码后，调用 \`render_svg_figure\`（\`output_name="${pngNameStem}"\`, \`width=1600\`, \`height=1200\`, \`dpr=2\`, \`force_white_bg=true\`）覆盖更新 \`${img.relToDrafts}\`，随后调用 \`read_file\` 目视核验零错字与无重叠。`,
        ].join('\n');
      }

      return [
        `请调用 image-generator（Nano Banana 3）对书籍项目 ${state.project!.projectDir} 的单张插图「${img.path}」执行${mode === 'refine' ? '【基于原图微调重绘】' : '【不满意换方案重绘】'}（引擎 B · 艺术隐喻插画 / 非文字性图案）：`,
        `- 关联章节：${chapRefsText}`,
        `- 视觉规格：4:3 横版、纯白背景 #FFFFFF（无缝融入纸面，无灰边无纸卡片阴影框）、全书配色「${themePalette}」`,
        `- 内容定位：专用于艺术隐喻画面或各类非文字性概念图案/符号图形绘制，画面尽量无汉字（最多 0–2 个点睛字母/数字），避免文字粘连。`,
        mode === 'refine'
          ? `- 【用户微调意见】：请在参考现有图片「${img.path}」的基础上，按以下意见精准微调并覆盖保存至「${img.path}」：\n  ${feedback}`
          : `- 【重绘要求】：请先阅读关联章节正文，彻底更换一个新的非文字概念图案/场景隐喻构图并覆盖保存至「${img.path}」。`,
        `- 生成后请立即调用 \`read_file\` 读图核验无灰边与瑕疵。`,
      ].join('\n');
    };

    document.getElementById('btnImgRefineRedraw')?.addEventListener('click', async () => {
      const fb = (document.getElementById('imgRedrawFeedback') as HTMLTextAreaElement | null)?.value.trim() || '';
      if (!fb) {
        showBanner('请先填写单张插图微调修改意见；若想直接重画一版请点击「不满意 · 换构图重绘」。');
        document.getElementById('imgRedrawFeedback')?.focus();
        return;
      }
      closeModal();
      await dispatchDesignPrompt(`单张微调重绘 · ${img.name}`, buildRedrawPrompt('refine', fb));
    });

    document.getElementById('btnImgFreshRedraw')?.addEventListener('click', async () => {
      const fb = (document.getElementById('imgRedrawFeedback') as HTMLTextAreaElement | null)?.value.trim() || '';
      closeModal();
      await dispatchDesignPrompt(`换构图重绘 · ${img.name}`, buildRedrawPrompt('fresh', fb));
    });
    if (btnInsert) {
      btnInsert.addEventListener('click', async () => {
        const chapPath = el<HTMLSelectElement>('insTargetChap').value;
        const caption = el<HTMLInputElement>('insCaption').value.trim();
        const mode = (modeSel?.value || 'end') as 'end' | 'after_heading' | 'after_first_para';
        const secVal = secSel?.value ? Number(secSel.value) : undefined;
        const effectiveMode = mode !== 'end' && secVal ? mode : 'end';
        if (!caption) {
          showBanner('请填写图注说明。');
          return;
        }
        try {
          const insRes = await app.callServerTool({
            name: 'insert_figure_to_chapter',
            arguments: {
              project_dir: state.project!.projectDir,
              chapter_path: chapPath,
              image_rel_path: img.relToDrafts,
              caption,
              insert_mode: effectiveMode,
              section_line_no: effectiveMode !== 'end' ? secVal : undefined,
            },
          });
          const insSc = insRes.structuredContent as { positionLabel?: string } | undefined;
          closeModal();
          showBanner(`已将图片 ${img.name} 插入所选章节（${insSc?.positionLabel || '完成'}）。`);
          await fetchVisualAssets();
        } catch (err) {
          showBanner(`插入失败：${err instanceof Error ? err.message : String(err)}`);
        }
      });
    }
  } catch (err) {
    el('modalBody').innerHTML = `<div class="empty-state">加载预览失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

export function renderCoverMockupHtml(v: VisualAssetsData): string {
  const cf = state.coverForm;
  const title = (v.coverMeta.title || state.project?.projectName || '未命名书稿').replace(/^[《「]|[》」]$/g, '');
  const sub = v.coverMeta.subtitle || '';
  const author = v.coverMeta.author || '作者署名';

  const selectedFullImg = v.images.find(
    (img) => img.path === cf.cover || img.relToRoot === cf.cover || img.relToDrafts === cf.cover,
  );

  // 已选定 Nano Banana 3 成品封面：3:4 全幅真实展示成品图
  if (selectedFullImg) {
    return `
      <div class="cover-mockup" title="${escapeHtml(selectedFullImg.name)}">
        ${
          selectedFullImg.thumbUrl
            ? `<img class="cover-art-layer" src="${selectedFullImg.thumbUrl}" alt="${escapeHtml(selectedFullImg.name)}" />`
            : `<div class="empty-state" style="padding:20px;">暂无法预览 ${escapeHtml(selectedFullImg.name)}</div>`
        }
      </div>
    `;
  }

  // 未生成成品封面时：展示居中留白精装版式占位卡（不截断文字，不模拟旧版竖排）
  const sellingText = cf.sellingPoints
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' · ');

  return `
    <div class="cover-mockup">
      <div class="cover-placeholder">
        <div class="cover-ph-kicker">BOOK DESIGN BRIEF</div>
        <div class="cover-ph-center">
          <div class="cover-ph-title">${escapeHtml(title)}</div>
          ${sub ? `<div class="cover-ph-sub">${escapeHtml(sub)}</div>` : ''}
          <div class="cover-ph-rule"></div>
          ${sellingText ? `<div class="cover-ph-sp">${escapeHtml(sellingText)}</div>` : ''}
        </div>
        <div class="cover-ph-foot">
          <div class="cover-ph-author">${escapeHtml(author)} · 著</div>
          <div class="cover-ph-badge">待 Nano Banana 3 生成</div>
        </div>
      </div>
    </div>
  `;
}

export function openChapterFigPromptModal(chapterFile: string, chapterTitle: string) {
  if (!state.project) return;
  const stem = chapterFile.replace(/\.(md|txt)$/i, '');
  const chapNumMatch = chapterFile.match(/第?\s*(\d+)/) || chapterTitle.match(/第?\s*(\d+)/);
  const figTag = chapNumMatch ? `FIG. ${chapNumMatch[1].padStart(2, '0')}` : 'FIG.';
  const defaultOut = `drafts/figs/${stem}-diagram.png`;
  const activeTheme = (state.project.bookMeta?.visualTheme || 'copper') as VisualTheme;
  const themePalette = THEME_PALETTES[activeTheme] || THEME_PALETTES.copper;

  openModal(
    `AI 智能章节配图 · ${chapterFile}`,
    `
      <div class="form-grid" style="margin-bottom:8px;">
        <div class="field">
          <label>目标章节</label>
          <input class="input" type="text" value="${escapeHtml(chapterTitle)} (${escapeHtml(chapterFile)})" readonly />
        </div>
        <div class="field">
          <label>配图引擎（默认先读本章正文自动选择最佳引擎）</label>
          <select id="figEngineSel" class="select" style="max-width:none;">
            <option value="auto" selected>智能自动匹配（AI 通读本章正文，自动选择 SVG 信息图或 Nano Banana 3 非文字图案）</option>
            <option value="svg">引擎 A：SVG 矢量信息图 + Chrome 2x 渲染（适合流程图/对比/矩阵/趋势图，零错字）</option>
            <option value="nano">引擎 B：Nano Banana 3 艺术隐喻插画 / 非文字性各类图案绘制（纯意象/抽象图形/符号）</option>
          </select>
        </div>
        <div class="field" id="figArchetypeBox" style="grid-column:1 / -1;">
          <label>视觉表现形式 / 图谱结构原型（选填 · 默认交由 AI 根据章节内容自动策划）</label>
          <select id="figArchetypeSel" class="select" style="max-width:none;">
            <option value="auto" selected>由 AI 通读本章内容自动决定最佳视觉形式与构图（推荐）</option>
            ${SVG_DIAGRAM_PATTERNS.map((pt) => `<option value="${pt.id}">${escapeHtml(pt.label)} — ${escapeHtml(pt.desc)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label>图谱核心观点 / 希望强调的关键元素（选填 · 留空由 AI 自动提炼）</label>
        <input id="figConceptWords" class="input" type="text" placeholder="选填，例如：发散归机器，收口归自己；或留空由 AI 读完本章自主决定" />
      </div>
      <div class="field">
        <label>补充构图要求 / 非文字图案意象提示（选填 · 自动绑定全书「${escapeHtml(activeTheme)}」色板）</label>
        <input id="figSceneDesc" class="input" type="text" placeholder="选填，例如：偏向极简非文字概念图案 / 突出关键数据对比 / 插入第二节开头" />
      </div>
      <div class="field">
        <label>保存路径（SVG 引擎自动保存 .svg + 1600×1200 .png）</label>
        <input id="figTargetPath" class="input input-path" type="text" value="${escapeHtml(defaultOut)}" />
      </div>
    `,
    `
      <button id="figPromptCancel" class="btn" type="button">取消</button>
      <button id="figPromptSend" class="btn btn-primary" type="button">发送 AI 自动规划并生成</button>
    `,
  );
  const engSel = el<HTMLSelectElement>('figEngineSel');
  const archBox = el('figArchetypeBox');
  engSel.addEventListener('change', () => {
    archBox.style.display = engSel.value === 'nano' ? 'none' : '';
  });

  el('figPromptCancel').addEventListener('click', closeModal);
  el('figPromptSend').addEventListener('click', async () => {
    const engine = engSel.value as 'auto' | 'svg' | 'nano';
    const archId = el<HTMLSelectElement>('figArchetypeSel').value;
    const archObj = archId === 'auto' ? null : SVG_DIAGRAM_PATTERNS.find((x) => x.id === archId) || null;
    const words = el<HTMLInputElement>('figConceptWords').value.trim();
    const desc = el<HTMLInputElement>('figSceneDesc').value.trim();
    const outPath = el<HTMLInputElement>('figTargetPath').value.trim() || defaultOut;
    const cleanOutRel = outPath.replace(/^drafts\//i, '').replace(/\\/g, '/');
    const outNameStem = cleanOutRel.split('/').pop() || `${stem}-diagram`;

    let prompt: string;
    if (engine === 'auto') {
      prompt = [
        `请先完整阅读书籍项目 ${state.project!.projectDir} 的章节「${chapterTitle}」（${chapterFile}），结合该章核心内容与叙述节奏，自主规划并生成最契合本章的出版级插图：`,
        `- 第一步（内容判断与引擎分流）：`,
        `  • 若本章最需表达逻辑框架、流程链路、正反对比、象限矩阵或数据趋势 → 采用【引擎 A：编写规范 SVG 源码 + 调用 \`render_svg_figure\`（\`output_name="${outNameStem}"\`, \`width=1600\`, \`height=1200\`, \`dpr=2\`, \`force_white_bg=true\`）】；`,
        `  • 若本章更适合氛围隐喻、抽象视觉象征或非文字性概念图案（无需密集汉字） → 采用【引擎 B：调用 \`image-generator\`（Nano Banana 3）绘制 4:3 纯白底 #FFFFFF 无文字/极简图案，保存至 ${state.project!.projectDir}/${outPath.replace(/\\/g, '/')}】；`,
        `- 视觉统一约束：全书配色「${themePalette}」，纯白融纸背景 #FFFFFF（无灰底、无外框）；${archObj ? `参考结构原型「${archObj.label}」` : '构图形式完全按本章内容需要自由选择'}`,
        words ? `- 用户强调观点/元素：${words}` : '',
        desc ? `- 补充构图说明：${desc}` : '',
        `- 验收与插回：生成后先调用 \`read_file\` 目视核验清晰无误，再确定本章最合理的段落锚点，独立成行插入 \`![${words || chapterTitle}](${cleanOutRel})\`。`,
      ]
        .filter(Boolean)
        .join('\n');
    } else if (engine === 'svg') {
      prompt = [
        `请以出版级信息图设计师视角，采用【引擎 A：SVG 矢量信息图 + Chrome Retina 2x 渲染】为项目 ${state.project!.projectDir} 的章节「${chapterTitle}」（${chapterFile}）设计并产出插图：`,
        archObj ? `- 图谱结构原型：${archObj.label}（${archObj.desc}）` : '- 图谱结构：请先读完本章正文后，自主提炼最贴合的核心论点并挑选最合适的信息图架构。',
        `- 画布与视觉秩序（严格统一全书风格）：SVG \`viewBox="0 0 1600 1200"\`（4:3 横版），纯白融纸背景 \`#FFFFFF\`（无外部黑框、无灰色背景），全书配色「${themePalette}」`,
        `- 版面层级：左上眉标 \`${figTag}\` + 右上章节短签；顶部主观点大标题（26–30px 粗体）；主体留白 ≥30% 的精密矢量图形区；底部 12–14px 灰字数据来源注释`,
        words ? `- 核心观点与节点词（文字简练零错字、禁止长段挤在框内）：${words}` : '',
        desc ? `- 补充视觉与数据要求：${desc}` : '',
        `- 执行动作：先读取该章正文确认最精准事实与插图段落，然后生成高质量 SVG 源码并调用 MCP 工具 \`render_svg_figure\`（参数 \`output_name="${outNameStem}"\`, \`width=1600\`, \`height=1200\`, \`dpr=2\`, \`force_white_bg=true\`）保存 \`${cleanOutRel}\` 与 \`.svg\` 源码；随后用 \`read_file\` 读图检查无裁切无重叠后，在章节对应段落下方写入 \`![${words || chapterTitle}](${cleanOutRel})\`。`,
      ]
        .filter(Boolean)
        .join('\n');
    } else {
      prompt = [
        `请按 typesetting.md 规范调用 image-generator（Nano Banana 3）为项目 ${state.project!.projectDir} 的章节「${chapterTitle}」（${chapterFile}）绘制一张艺术隐喻插画 / 非文字性概念图案：`,
        `- 适用定位：专用于无需密集汉字的场景隐喻画面、抽象概念图形、视觉符号图腾及各类非文字性图案绘制（画面严禁大段汉字）。`,
        `- 保存路径：${state.project!.projectDir}/${outPath.replace(/\\/g, '/')}`,
        `- 构图与配色：4:3 横版、纯白背景 #FFFFFF（无缝融入纸面，无边框无阴影纸卡片效果），配色参考 ${themePalette}`,
        words ? `- 核心意象词/图案主题：${words}` : '- 请先读取该章正文内容，提炼最具代表性的单核心意象或抽象概念图案进行纯视觉表达',
        desc ? `- 视觉元素与构图要求：${desc}` : '',
        `- 生成后请先用 read_file 读图目视核验无杂乱文字与灰框，再以 ![${words || chapterTitle}](${cleanOutRel}) 插入对应章节合适位置。`,
      ]
        .filter(Boolean)
        .join('\n');
    }
    closeModal();
    await dispatchDesignPrompt(`单章配图指令 · ${chapterFile}`, prompt);
  });
}

export function renderVisualsTab() {
  const root = el('tab-visuals');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目。</div>`;
    return;
  }
  if (state.loadingVisuals && (!state.visuals || state.visuals.projectDir !== p.projectDir)) {
    root.innerHTML = `<div class="empty-state">正在扫描 drafts/figs/ 与封面配置...</div>`;
    return;
  }
  if (!state.visuals || state.visuals.projectDir !== p.projectDir) {
    root.innerHTML = `<div class="empty-state">尚未加载视觉资产。<button id="btnLoadVisuals" class="btn" type="button">立即扫描</button></div>`;
    el('btnLoadVisuals').addEventListener('click', () => fetchVisualAssets(true));
    return;
  }

  const v = state.visuals;
  const cf = state.coverForm;
  const coveredCount = v.chapterCoverage.filter((c) => c.refs.length > 0).length;
  const selectedFullImg = v.images.find(
    (img) => img.path === cf.cover || img.relToRoot === cf.cover || img.relToDrafts === cf.cover,
  );
  const hasSelectedCover = Boolean(selectedFullImg);

  root.innerHTML = `
    <div class="subcard" style="margin-bottom:12px;">
      <div class="subcard-title">
        <span>Nano Banana 3 出版级自由装帧封面工作台</span>
        <div class="controls">
          <input id="visUploadCoverFile" type="file" accept=".png,.jpg,.jpeg,.webp,.gif" class="hidden" />
          <input id="visUploadFigFile" type="file" accept=".png,.jpg,.jpeg,.webp,.gif" class="hidden" />
          <button id="btnUploadCoverImg" class="btn" type="button">上传本地封面</button>
          <button id="btnUploadFigImg" class="btn" type="button">上传章节插图</button>
          <button id="btnPlanAllFigs" class="btn" type="button">AI 规划全书配图</button>
          <button id="btnComposeOverview" class="btn" type="button">生成总览对比图</button>
          <button id="btnOptimizeImages" class="btn" type="button">图片瘦身压缩</button>
          <button id="btnCleanUnusedImgs" class="btn" type="button">清理废图</button>
          <button id="btnRefreshVisuals" class="btn" type="button">刷新图库</button>
          <button id="btnGenCoverFull" class="btn btn-primary" type="button">${hasSelectedCover ? '不满意 · 换版重生成封面' : 'AI 自动设计并生成封面'}</button>
        </div>
      </div>

      <div class="cover-studio">
        <div id="coverMockupBox">${renderCoverMockupHtml(v)}</div>
        <div>
          <div class="form-grid" style="margin-bottom:10px;">
            <div class="field">
              <label>成品封面图 (cover，PDF/EPUB/DOCX 四端直通)</label>
              <select id="visCoverFull" class="select" style="max-width:none;">
                <option value="">-- 尚未选定（点击右上角由 AI 自动策划生成） --</option>
                ${v.images
                  .map((img) => {
                    const sel = cf.cover === img.path || cf.cover === img.relToRoot || cf.cover === img.relToDrafts;
                    return `<option value="${escapeHtml(img.path)}" ${sel ? 'selected' : ''}>${escapeHtml(img.name)} (${img.width ?? '?'}×${img.height ?? '?'})</option>`;
                  })
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label>主标题点睛关键词（选填 · 设计师色彩聚焦词）</label>
              <input id="visCoverAccent" class="input" type="text" value="${escapeHtml(cf.coverAccent)}" placeholder="选填，例如：思想 / 伪忙碌" />
            </div>
            <div class="field" style="grid-column:1 / -1;">
              <label>封面核心卖点文案（选填 · 最多 2 句，以 | 分隔；留空由 AI 从立项书提炼）</label>
              <input id="visSellingPoints" class="input" type="text" value="${escapeHtml(cf.sellingPoints)}" placeholder="选填，例如：告别假装努力的高耗能日常 | 找回深度专注与可持续精力" />
            </div>
            <div class="field" style="grid-column:1 / -1;">
              <label>装帧灵感 / 风格偏好（选填 · 留空完全由 AI 根据书稿内容、题材气质自主设计，不限流派）</label>
              <input id="visCoverStyle" class="input" type="text" value="${escapeHtml(cf.coverStyle)}" placeholder="留空即由 AI 自动策划装帧方案；若有偏好可填写如：偏温润纸本感 / 偏冷峻科技光影 / 保留大面积象牙留白..." />
            </div>
          </div>
          <div class="controls">
            <button id="btnSaveCoverMeta" class="btn" type="button">
              保存封面配置
            </button>
            <button id="btnSyncCoverToDeliver" class="btn btn-primary" type="button">同步至 Stage 6 交付中心</button>
          </div>
          <div class="cover-feedback-box">
            <label for="visCoverFeedback" style="font-size:12px; font-weight:700; color:var(--ink);">
              封面微调意见（对照左侧预览填写调整需求，提交后由 AI 参照当前封面微调重绘）
            </label>
            <textarea id="visCoverFeedback" class="textarea-brief" style="min-height:58px;" placeholder="例如：主标题字号再加大 20%、铜金点睛更明显、整体背景改柔和浅米白、去掉多余线条装饰...">${escapeHtml(cf.coverFeedback)}</textarea>
            <div class="stage-feedback-actions">
              <span style="font-size:11px; color:var(--ink-soft);">${selectedFullImg ? `当前参照封面：${escapeHtml(selectedFullImg.name)}（重绘后将自动同步预览）` : '生成封面后可在此填写局部调整意见快速迭代。'}</span>
              <button id="btnRefineCover" class="btn btn-primary" type="button" ${selectedFullImg ? '' : 'disabled'}>按意见微调重绘封面</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="two-col">
      <div class="subcard">
        <div class="subcard-title">
          <span>章节插图覆盖矩阵</span>
          <span class="badge ${coveredCount === v.chapterCoverage.length && coveredCount > 0 ? 'badge-ok' : 'badge-copper'}">${coveredCount} / ${v.chapterCoverage.length} 章已配图</span>
        </div>
        ${
          v.missingRefs.length > 0
            ? `<div class="toast" style="margin-bottom:8px;">发现 ${v.missingRefs.length} 处正文引用图片不存在：${v.missingRefs.map((m) => `${escapeHtml(m.chapter)}→${escapeHtml(m.src)}`).join('，')}</div>`
            : ''
        }
        <div class="chapter-list" style="max-height:300px; overflow-y:auto;">
          ${v.chapterCoverage
            .map(
              (c, idx) => `
            <div class="chapter-row" style="padding:7px 9px;">
              <div class="chapter-main">
                <div class="chapter-title" style="font-size:12px;">${escapeHtml(c.title)}</div>
                <div class="chapter-sub">
                  ${c.refs.length > 0 ? c.refs.map((r) => `${r.exists ? '✓' : '✗'} ${escapeHtml(r.src)}`).join(' · ') : '尚未插入插图'}
                </div>
              </div>
              <button class="btn" data-gen-chap-fig="${idx}" type="button" style="min-height:26px; padding:3px 8px;">AI 配图</button>
            </div>
          `,
            )
            .join('')}
        </div>
      </div>

      <div class="subcard">
        <div class="subcard-title">
          <span>图库资产画廊（点击缩略图放大或插入章节）</span>
          <span class="badge">${v.images.length} 张</span>
        </div>
        ${
          v.images.length > 0
            ? `
          <div class="fig-gallery">
            ${v.images
              .map(
                (img, idx) => `
              <div class="fig-card">
                <div class="fig-thumb-box" data-preview-img="${idx}">
                  ${img.thumbUrl ? `<img src="${img.thumbUrl}" alt="${escapeHtml(img.name)}" />` : `<span class="badge">${escapeHtml(img.name.split('.').pop() || 'IMG')}</span>`}
                </div>
                <div class="fig-body">
                  <div class="fig-name" title="${escapeHtml(img.name)}">${escapeHtml(img.name)}</div>
                  <div style="color:var(--ink-soft);">${img.width ?? '?'}×${img.height ?? '?'} · ${formatBytes(img.sizeBytes)}</div>
                  <div style="margin-top:auto; display:flex; justify-content:space-between; align-items:center;">
                    <span class="badge ${img.usedInChapters.length > 0 ? 'badge-ok' : ''}">
                      ${img.usedInChapters.length > 0 ? `已引用 ${img.usedInChapters.length} 处` : '未引用'}
                    </span>
                    <button class="btn" data-preview-img="${idx}" type="button" style="min-height:24px; padding:2px 7px;">预览/插入</button>
                  </div>
                </div>
              </div>
            `,
              )
              .join('')}
          </div>
        `
            : `<div class="empty-state">drafts/figs/ 目录下暂无图片，点击左侧“AI 配图”或上方“Nano Banana 3 生成完整封面”即可生成。</div>`
        }
      </div>
    </div>
  `;

  el('btnRefreshVisuals').addEventListener('click', () => fetchVisualAssets());
  el('btnUploadCoverImg').addEventListener('click', () => el<HTMLInputElement>('visUploadCoverFile').click());
  el('btnUploadFigImg').addEventListener('click', () => el<HTMLInputElement>('visUploadFigFile').click());

  const handleImgUpload = async (file: File | undefined, kind: 'cover' | 'fig') => {
    if (!file) return;
    try {
      const b64 = await readImageFileAsDataUrl(file);
      const res = await app.callServerTool({
        name: 'upload_visual_image',
        arguments: {
          project_dir: v.projectDir,
          image_base64: b64,
          file_name: file.name,
          kind,
        },
      });
      const sc = res.structuredContent as { uploadResult?: { path: string; relToDrafts: string } } | undefined;
      if (kind === 'cover' && sc?.uploadResult?.path) {
        state.coverForm.cover = sc.uploadResult.path;
        state.deliverForm.cover = sc.uploadResult.path;
      }
      showBanner(`已上传${kind === 'cover' ? '封面图并绑定' : '章节插图'}：${sc?.uploadResult?.relToDrafts || file.name}`);
      await fetchVisualAssets(true);
    } catch (err) {
      showBanner(`上传图片失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };
  el<HTMLInputElement>('visUploadCoverFile').addEventListener('change', (e) => {
    void handleImgUpload((e.target as HTMLInputElement).files?.[0], 'cover');
  });
  el<HTMLInputElement>('visUploadFigFile').addEventListener('change', (e) => {
    void handleImgUpload((e.target as HTMLInputElement).files?.[0], 'fig');
  });

  el('btnOptimizeImages').addEventListener('click', async () => {
    const btn = el<HTMLButtonElement>('btnOptimizeImages');
    btn.disabled = true;
    btn.textContent = '压缩优化中...';
    try {
      const res = await app.callServerTool({
        name: 'optimize_project_images',
        arguments: { project_dir: v.projectDir },
      });
      const sc = res.structuredContent as { optimizeResult?: { optimizedCount: number; savedBytes: number } } | undefined;
      const opt = sc?.optimizeResult;
      showBanner(
        opt && opt.optimizedCount > 0
          ? `图片瘦身完成：优化 ${opt.optimizedCount} 张图片，共节省 ${formatBytes(opt.savedBytes)}！`
          : '全部图片均已在最佳体积范围内，无需额外压缩。',
      );
      await fetchVisualAssets();
    } catch (err) {
      showBanner(`图片优化失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '图片瘦身压缩';
    }
  });

  el('btnCleanUnusedImgs').addEventListener('click', () => openCleanUnusedImagesModal(p, v));
  document.getElementById('btnPlanAllFigs')?.addEventListener('click', async () => {
    const activeTheme = (p.bookMeta?.visualTheme || 'copper') as VisualTheme;
    const palette = THEME_PALETTES[activeTheme] || THEME_PALETTES.copper;
    const uncovered = v.chapterCoverage.map((c) => `- ${c.file}（${c.title}）${c.refs.length > 0 ? `[已有 ${c.refs.length} 张]` : '[待配图]'}`).join('\n');
    const prompt = [
      `请以一线出版物视觉总监视角，先通读《${v.coverMeta.title}》（${v.projectDir}）各章正文内容，为全书自主统筹规划双引擎章节配图方案：`,
      `- 智能分流原则（按每章正文内容自动决策，不死板套模板）：`,
      `  1. **引擎 A（SVG 矢量信息图 + \`render_svg_figure\` Retina 2x 渲染）**：逻辑框架、双栏对比、流程步骤、象限矩阵与趋势坐标图等需要精确汉字标签的信息图；`,
      `  2. **引擎 B（Nano Banana 3 \`image-generator\`）**：纯隐喻场景画面、抽象概念图形、视觉符号图腾及各类非文字性图案绘制（无密集汉字，纯白融纸 \`#FFFFFF\`）；`,
      `- 全书统一视觉规范：主题色板「${activeTheme}」（${palette}），统一 4:3（\`1600×1200\`）纯白 \`#FFFFFF\` 无边框融纸背景。`,
      `- 当前章节清单：\n${uncovered}`,
      `- 执行步骤：1) 先按各章内容输出《全书双引擎配图规划表》（含引擎选择、视觉构思与段落锚点）供我确认；2) 确认后逐章生成（SVG 调用 \`render_svg_figure\`，非文字图案/艺术隐喻调用 \`image-generator\`）；3) 调用 \`compose_figures_overview\` 合成 \`overview_figs.png\` 并用 \`read_file\` 验收全书视觉统一性后插回正文。`,
    ].join('\n');
    await dispatchDesignPrompt('全书智能混合配图规划指令', prompt);
  });

  document.getElementById('btnComposeOverview')?.addEventListener('click', async () => {
    const btn = el<HTMLButtonElement>('btnComposeOverview');
    btn.disabled = true;
    btn.textContent = '合成总览中...';
    try {
      const res = await app.callServerTool({
        name: 'compose_figures_overview',
        arguments: { project_dir: v.projectDir },
      });
      const sc = res.structuredContent as {
        overview?: { outPath: string; relPath: string; count: number; width: number; height: number; sizeBytes: number; dataUrl: string };
      } | undefined;
      const ov = sc?.overview;
      if (!ov) throw new Error('未返回总览图数据');
      openModal(
        `全书章节插图总览 (${ov.count} 张 · ${ov.width}×${ov.height})`,
        `
          <div style="text-align:center; background:#FAF7F2; border:1px solid var(--border-warm); border-radius:10px; padding:10px;">
            <img src="${ov.dataUrl}" alt="全书配图总览" style="max-width:100%; max-height:62vh; object-fit:contain; border-radius:6px;" />
          </div>
          <div class="chips" style="margin-top:8px;">
            <span class="badge badge-ok">文件：${escapeHtml(ov.relPath)}</span>
            <span class="badge">${formatBytes(ov.sizeBytes)}</span>
          </div>
        `,
        `
          <button id="btnOvOpen" class="btn" type="button">侧边栏打开原图</button>
          <button id="btnOvClose" class="btn btn-primary" type="button">关闭</button>
        `,
      );
      document.getElementById('btnOvOpen')?.addEventListener('click', () => openFileInAuxPane(ov.outPath));
      el('btnOvClose').addEventListener('click', closeModal);
      await fetchVisualAssets();
    } catch (err) {
      showBanner(`生成配图总览失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '生成总览对比图';
    }
  });
  const buildCoverPrompt = (mode: 'create' | 'regenerate' | 'refine', feedbackText = '') => {
    const bookTitle = (v.coverMeta.title || state.project?.projectName || '本书').replace(/^[《「]|[》」]$/g, '');
    const subTitle = v.coverMeta.subtitle || '';
    const authorName = v.coverMeta.author || '';
    const spList = state.coverForm.sellingPoints
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2);
    const accent = state.coverForm.coverAccent.trim();
    const customStyle = state.coverForm.coverStyle.trim();
    const currentCoverPath = selectedFullImg?.path || cf.cover;
    const headerVerb =
      mode === 'refine'
        ? `参照现有封面图「${currentCoverPath}」按以下修改意见微调重绘`
        : mode === 'regenerate'
          ? `推翻现有封面「${currentCoverPath}」的构图与视觉隐喻，重新自由设计一版差异化方案并生成`
          : '先通读项目下的《选题立项书》《目录大纲》《项目状态》，自主确定最契合本书内容气质、题材定位与目标读者心智的装帧风格后，直接设计并生成';

    return [
      `请以【一线出版物首席书籍装帧设计师（Art Director）】的专业视角，按 references/typesetting.md 的出版级精装封面标准，${headerVerb}一张包含完整中文文字排版的 3:4 竖版精装成品封面（调用 image-generator / Nano Banana 3）：`,
      `- 保存路径：${v.projectDir}/drafts/figs/cover_full.png`,
      mode === 'refine' ? `- 【用户封面微调意见（重点执行）】：${feedbackText}` : '',
      `- 一、自由装帧定调（不套用僵化模板）：`,
      customStyle
        ? `  • 结合用户偏好方向「${customStyle}」与本书实际题材，自主设计色彩企划（≤3 色：1 主色 + 1 辅色 + 1 点睛色）、特种纸质感与 1 个精准克制的核心视觉隐喻。`
        : `  • 不限定具体流派，完全根据本书主题、读者群与书名气质自主决定配色、版式节奏（非对称三分/大图小文/居中碑铭等）、纸本材质肌理与 1 个精准视觉隐喻。`,
      `- 二、构图、留白与出血底线（3:4 竖版）：`,
      `  • 全封面保留 ≥ 40% 干净呼吸留白区，禁止元素满屏堆砌或廉价海报感；`,
      `  • 四周严格预留 ≥ 8%–10% 出血安全边距，文字与核心意象不贴边、不被裁切。`,
      `- 三、四级字体层级秩序（严格确保每个汉字笔画完整、零错字、零粘连）：`,
      `  • L1 主标题（占视觉权重 60%）：「${bookTitle}」${accent ? `——核心词「${accent}」可用点睛箔色突出` : ''}`,
      subTitle ? `  • L2 副标题（占权重 20%）：「${subTitle}」——字号约主标题的 35%–45%，舒朗承托` : '',
      spList.length > 0 ? `  • L3 核心卖点/腰封（占权重 12%）：「${spList.join(' / ')}」` : `  • L3 核心卖点（可选，占权重 12%）：若适合可在腰封/细线旁提炼 1–2 句精炼卖点`,
      authorName ? `  • L4 作者署名（占权重 8%）：「${authorName} · 著」` : '',
      `- 四、质量核验与自动绑定：`,
      `  • 生成后立即用 read_file 读图逐字核查全部汉字，若有错字或拥挤立即微调重出；确认定稿后调用 \`update_cover_metadata\`（或写入 book_source.md）完成封面绑定。`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  el('btnGenCoverFull').addEventListener('click', () => {
    const mode = hasSelectedCover ? 'regenerate' : 'create';
    void dispatchDesignPrompt(
      hasSelectedCover ? '换版重生成出版级封面指令' : 'AI 自动设计出版级封面指令',
      buildCoverPrompt(mode),
    );
  });

  document.getElementById('btnRefineCover')?.addEventListener('click', () => {
    const fb = el<HTMLTextAreaElement>('visCoverFeedback').value.trim();
    if (!fb) {
      showBanner('请先在下方填写封面微调意见；若想彻底换一版新构图，可点击右上角「不满意 · 换版重生成封面」。');
      el<HTMLTextAreaElement>('visCoverFeedback').focus();
      return;
    }
    void dispatchDesignPrompt('按意见微调重绘封面指令', buildCoverPrompt('refine', fb));
  });

  const refreshMockup = () => {
    el('coverMockupBox').innerHTML = renderCoverMockupHtml(v);
  };

  el<HTMLInputElement>('visCoverAccent').addEventListener('input', (e) => {
    state.coverForm.coverAccent = (e.target as HTMLInputElement).value;
  });
  el<HTMLSelectElement>('visCoverFull').addEventListener('change', (e) => {
    state.coverForm.cover = (e.target as HTMLSelectElement).value;
    refreshMockup();
  });
  el<HTMLInputElement>('visSellingPoints').addEventListener('input', (e) => {
    state.coverForm.sellingPoints = (e.target as HTMLInputElement).value;
    refreshMockup();
  });
  el<HTMLInputElement>('visCoverStyle').addEventListener('input', (e) => {
    state.coverForm.coverStyle = (e.target as HTMLInputElement).value;
  });
  el<HTMLTextAreaElement>('visCoverFeedback').addEventListener('input', (e) => {
    state.coverForm.coverFeedback = (e.target as HTMLTextAreaElement).value;
  });

  el('btnSaveCoverMeta').addEventListener('click', async () => {
    try {
      await app.callServerTool({
        name: 'update_cover_metadata',
        arguments: {
          project_dir: v.projectDir,
          cover: state.coverForm.cover || undefined,
        },
      });
      if (state.coverForm.cover) {
        state.deliverForm.cover = state.coverForm.cover;
      }
      showBanner('成品封面已保存绑定至项目配置（book-meta.json / book_source.md）。');
      await fetchVisualAssets();
    } catch (err) {
      showBanner(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });

  el('btnSyncCoverToDeliver').addEventListener('click', () => {
    if (state.coverForm.cover) {
      state.deliverForm.cover = state.coverForm.cover;
    }
    state.activeTab = 'deliver';
    actions.renderAll();
    if (!state.registries || state.registries.projectDir !== v.projectDir) {
      actions.fetchRegistries(true);
    }
    showBanner('封面配置已同步至 Stage 6 交付中心。');
  });

  root.querySelectorAll<HTMLElement>('[data-preview-img]').forEach((node) => {
    node.addEventListener('click', () => {
      const idx = Number(node.getAttribute('data-preview-img'));
      const img = v.images[idx];
      if (img) openImagePreviewModal(img);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-gen-chap-fig]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.genChapFig);
      const chap = v.chapterCoverage[idx];
      if (chap) openChapterFigPromptModal(chap.file, chap.title);
    });
  });
}

/* ==================== Tab 6: Stage 6 交付中心 ==================== */
