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

export const COVER_DESIGN_PRESETS: Array<{
  id: 'oriental' | 'architectural' | 'humanist' | 'prism';
  label: string;
  desc: string;
}> = [
  {
    id: 'architectural',
    label: '现代建筑秩序',
    desc: '深邃炭墨 #1F2326 主底 + 暖象牙白留白分割 + 烫哑铜金 #A77638 极简几何光影轴线，克制高级的一线非虚构出版装帧',
  },
  {
    id: 'oriental',
    label: '东方宋韵留白',
    desc: '温润象牙宣纸特种纸肌理 + ≥45% 呼吸留白 + 端正高定雕版宋体 + 朱砂印章与烫哑铜金点睛，雅致东方书卷质感',
  },
  {
    id: 'humanist',
    label: '温润人文纸本',
    desc: '暖米白棉质艺术纸触感 + 单一克制静物隐喻 + 舒朗中文字距 + 浅米腰封细线结构，亲和而有书店陈列格调',
  },
  {
    id: 'prism',
    label: '认知科学棱镜',
    desc: '深海藏青/石墨质感底色 + 单一铜金光学棱镜折射线稿隐喻 + 底部象牙白腰封栏，理性锐利的硬核方法论风格',
  },
];

export function syncCoverFormFromVisuals(v: VisualAssetsData) {
  const autoCover =
    v.coverMeta.cover ||
    v.images.find((i) => /cover_full|完整封面/i.test(i.name))?.path ||
    '';
  state.coverForm = {
    cover: autoCover,
    coverAccent: state.coverForm.coverAccent || '',
    sellingPoints: state.coverForm.sellingPoints || '',
    stylePreset: state.coverForm.stylePreset || 'architectural',
    coverStyle: state.coverForm.coverStyle || COVER_DESIGN_PRESETS[0].desc,
  };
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
    const bodyHtml = `
      <div style="background:#f5f3ef; border:1px solid var(--border-warm); border-radius:8px; padding:10px; text-align:center;">
        ${
          sc?.dataUrl
            ? `<img src="${sc.dataUrl}" alt="${escapeHtml(img.name)}" style="max-width:100%; max-height:46vh; object-fit:contain; border-radius:4px;" />`
            : `<div class="empty-state">${escapeHtml(sc?.error || '预览生成失败')}</div>`
        }
      </div>
      <div class="chips" style="margin-top:0;">
        <span class="badge">${img.width ?? sc?.width ?? '?'} × ${img.height ?? sc?.height ?? '?'}</span>
        <span class="badge">${formatBytes(img.sizeBytes)}</span>
        <span class="badge">${escapeHtml(img.relToDrafts)}</span>
        <span class="badge ${img.usedInChapters.length > 0 ? 'badge-ok' : 'badge-warn'}">
          ${img.usedInChapters.length > 0 ? `已插入 ${img.usedInChapters.length} 章` : '未在正文引用'}
        </span>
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
    `出版级双引擎配图设计器 · ${chapterFile}`,
    `
      <div class="form-grid" style="margin-bottom:8px;">
        <div class="field">
          <label>目标章节</label>
          <input class="input" type="text" value="${escapeHtml(chapterTitle)} (${escapeHtml(chapterFile)})" readonly />
        </div>
        <div class="field">
          <label>配图生成引擎（非虚构推荐默认 SVG 矢量引擎）</label>
          <select id="figEngineSel" class="select" style="max-width:none;">
            <option value="svg" selected>引擎 A：SVG 矢量信息图 + Chrome 2x 渲染（零错字/样式统一，主力）</option>
            <option value="nano">引擎 B：Nano Banana 3 艺术插画（纯隐喻意象/无密集字画面）</option>
          </select>
        </div>
        <div class="field" id="figArchetypeBox" style="grid-column:1 / -1;">
          <label>出版图谱结构原型（决定信息排版骨架）</label>
          <select id="figArchetypeSel" class="select" style="max-width:none;">
            ${SVG_DIAGRAM_PATTERNS.map((pt) => `<option value="${pt.id}">${escapeHtml(pt.label)} — ${escapeHtml(pt.desc)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label>图谱核心观点 / 关键标签词（1 句主结论 + 3–6 个极简节点词）</label>
        <input id="figConceptWords" class="input" type="text" placeholder="例如：发散归机器，收口归自己 | 事实收拢 → 冲突对撞 → 骨架定型 → 签字交付" />
      </div>
      <div class="field">
        <label>数据锚点与补充构图要求（可选，将自动绑定全书「${escapeHtml(activeTheme)}」色板）</label>
        <input id="figSceneDesc" class="input" type="text" placeholder="例如：突出 40% vs -19% 剪刀差，底部加一行文献出处注脚，#FFFFFF 纯白无框融纸" />
      </div>
      <div class="field">
        <label>保存路径（自动保留 .svg 源码 + 1600×1200 高清 .png）</label>
        <input id="figTargetPath" class="input input-path" type="text" value="${escapeHtml(defaultOut)}" />
      </div>
    `,
    `
      <button id="figPromptCancel" class="btn" type="button">取消</button>
      <button id="figPromptSend" class="btn btn-primary" type="button" ${state.canMessage ? '' : 'disabled'}>发送生图指令到对话</button>
    `,
  );
  const engSel = el<HTMLSelectElement>('figEngineSel');
  const archBox = el('figArchetypeBox');
  engSel.addEventListener('change', () => {
    archBox.style.display = engSel.value === 'svg' ? '' : 'none';
  });

  el('figPromptCancel').addEventListener('click', closeModal);
  el('figPromptSend').addEventListener('click', async () => {
    const engine = engSel.value as 'svg' | 'nano';
    const archId = el<HTMLSelectElement>('figArchetypeSel').value;
    const archObj = SVG_DIAGRAM_PATTERNS.find((x) => x.id === archId) || SVG_DIAGRAM_PATTERNS[0];
    const words = el<HTMLInputElement>('figConceptWords').value.trim();
    const desc = el<HTMLInputElement>('figSceneDesc').value.trim();
    const outPath = el<HTMLInputElement>('figTargetPath').value.trim() || defaultOut;
    if (!words && !desc) {
      showBanner('请填写核心观点或构图要求。');
      return;
    }
    const cleanOutRel = outPath.replace(/^drafts\//i, '').replace(/\\/g, '/');
    const outNameStem = cleanOutRel.split('/').pop() || `${stem}-diagram`;
    const prompt =
      engine === 'svg'
        ? [
            `请以出版级信息图设计师视角，采用【引擎 A：SVG 矢量信息图 + Chrome Retina 2x 渲染】为项目 ${state.project!.projectDir} 的章节「${chapterTitle}」（${chapterFile}）设计并产出插图：`,
            `- 图谱结构原型：${archObj.label}（${archObj.desc}）`,
            `- 画布与视觉秩序（严格统一全书风格）：SVG \`viewBox="0 0 1600 1200"\`（4:3 横版），纯白融纸背景 \`#FFFFFF\`（无外部黑框、无灰色背景），全书配色「${themePalette}」`,
            `- 版面层级：左上眉标 \`${figTag}\` + 右上章节短签；顶部主观点大标题（26–30px 粗体）；主体留白 ≥30% 的精密矢量图形区；底部 12–14px 灰字数据来源注释`,
            words ? `- 核心观点与节点词（文字简练零错字、禁止长段挤在框内）：${words}` : '',
            desc ? `- 补充视觉与数据要求：${desc}` : '',
            `- 执行动作：先读取该章正文确认最精准事实与插图段落，然后生成高质量 SVG 源码并调用 MCP 工具 \`render_svg_figure\`（参数 \`output_name="${outNameStem}"\`, \`width=1600\`, \`height=1200\`, \`dpr=2\`, \`force_white_bg=true\`）保存 \`${cleanOutRel}\` 与 \`.svg\` 源码；随后用 \`read_file\` 读图检查无裁切无重叠后，在章节对应段落下方写入 \`![${words || chapterTitle}](${cleanOutRel})\`。`,
          ]
            .filter(Boolean)
            .join('\n')
        : [
            `请按 typesetting.md 的 AI 配图规范调用 image-generator（Nano Banana 3）为项目 ${state.project!.projectDir} 的章节「${chapterTitle}」（${chapterFile}）生成一张艺术隐喻插画：`,
            `- 保存路径：${state.project!.projectDir}/${outPath.replace(/\\/g, '/')}`,
            `- 构图与配色：4:3 横版、纯白背景 #FFFFFF（无缝融入纸面，无边框无阴影纸卡片效果），配色参考 ${themePalette}`,
            words ? `- 核心意象词（画面严禁大段汉字，最多 0–4 个极简点睛字）：${words}` : '- 画面尽量无文字或仅 1–2 个干净大字以防错字',
            desc ? `- 视觉元素：${desc}` : '',
            `- 生成后请先用 read_file 读图目视核验无错字与灰框，再以 ![${words || chapterTitle}](${cleanOutRel}) 插入对应章节合适位置。`,
          ]
            .filter(Boolean)
            .join('\n');
    closeModal();
    await sendPromptToChat(prompt);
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

  root.innerHTML = `
    <div class="subcard" style="margin-bottom:12px;">
      <div class="subcard-title">
        <span>Nano Banana 3 出版级精装成品封面工作台</span>
        <div class="controls">
          <input id="visUploadCoverFile" type="file" accept=".png,.jpg,.jpeg,.webp,.gif" class="hidden" />
          <input id="visUploadFigFile" type="file" accept=".png,.jpg,.jpeg,.webp,.gif" class="hidden" />
          <button id="btnUploadCoverImg" class="btn" type="button">上传本地封面</button>
          <button id="btnUploadFigImg" class="btn" type="button">上传章节插图</button>
          <button id="btnPlanAllFigs" class="btn" type="button" ${state.canMessage ? '' : 'disabled'}>AI 规划全书配图</button>
          <button id="btnComposeOverview" class="btn" type="button">生成总览对比图</button>
          <button id="btnOptimizeImages" class="btn" type="button">图片瘦身压缩</button>
          <button id="btnCleanUnusedImgs" class="btn" type="button">清理废图</button>
          <button id="btnRefreshVisuals" class="btn" type="button">刷新图库</button>
          <button id="btnGenCoverFull" class="btn btn-primary" type="button">Nano Banana 3 生成完整封面</button>
        </div>
      </div>

      <div class="cover-studio">
        <div id="coverMockupBox">${renderCoverMockupHtml(v)}</div>
        <div>
          <div class="form-grid" style="margin-bottom:10px;">
            <div class="field">
              <label>成品封面图 (cover，PDF/EPUB/DOCX 四端直通)</label>
              <select id="visCoverFull" class="select" style="max-width:none;">
                <option value="">-- 尚未选定（点击右上角生成成品封面） --</option>
                ${v.images
                  .map((img) => {
                    const sel = cf.cover === img.path || cf.cover === img.relToRoot || cf.cover === img.relToDrafts;
                    return `<option value="${escapeHtml(img.path)}" ${sel ? 'selected' : ''}>${escapeHtml(img.name)} (${img.width ?? '?'}×${img.height ?? '?'})</option>`;
                  })
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label>主标题点睛关键词（设计师烫金/色彩聚焦词）</label>
              <input id="visCoverAccent" class="input" type="text" value="${escapeHtml(cf.coverAccent)}" placeholder="例如：伪忙碌 / 能学会" />
            </div>
            <div class="field" style="grid-column:1 / -1;">
              <label>封面核心卖点文案（最多 2 句精炼金句，以 | 分隔）</label>
              <input id="visSellingPoints" class="input" type="text" value="${escapeHtml(cf.sellingPoints)}" placeholder="例如：告别假装努力的高耗能日常 | 找回深度专注与可持续精力" />
            </div>
            <div class="field" style="grid-column:1 / -1;">
              <label>装帧艺术流派预设（书籍装帧设计师视角 · 一键切换构图与材质企划）</label>
              <div class="style-chips">
                ${COVER_DESIGN_PRESETS.map(
                  (preset) =>
                    `<button class="style-chip ${cf.stylePreset === preset.id ? 'active' : ''}" data-style-preset="${preset.id}" type="button">${escapeHtml(preset.label)}</button>`,
                ).join('')}
              </div>
              <input id="visCoverStyle" class="input" type="text" value="${escapeHtml(cf.coverStyle)}" placeholder="可自定义装帧主色调、纸张物理质感、留白构图与唯一视觉隐喻..." />
            </div>
          </div>
          <div class="controls">
            <button id="btnSaveCoverMeta" class="btn" type="button" ${v.coverMeta.hasBookSource ? '' : 'disabled'}>
              保存封面至 book_source.md
            </button>
            <button id="btnSyncCoverToDeliver" class="btn btn-primary" type="button">同步至 Stage 6 交付中心</button>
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
      `请以一线出版物视觉总监视角，为《${v.coverMeta.title}》（${v.projectDir}）统筹规划全书章节配图方案，严格遵循“逻辑信息图走 SVG 矢量 Retina 2x（\`render_svg_figure\`），封面与纯艺术意象走 Nano Banana 3”双引擎标准：`,
      `- 统一视觉语言：全书主题「${activeTheme}」（${palette}），统一 \`1600×1200\` 4:3 纯白融纸 \`#FFFFFF\`，统一 \`FIG. XX\` 眉标、观点标题与文献注脚`,
      `- 当前章节清单：\n${uncovered}`,
      `- 执行步骤：1) 先输出各章配图清单（图型、引擎选择、核心节点词与插入锚点）供我确认；2) 确认后按清单批量生成 SVG 源码并调用 \`render_svg_figure\` 输出高清 PNG；3) 调用 \`compose_figures_overview\` 合成 \`overview_figs.png\` 并用 \`read_file\` 验收风格一致性，然后写入各章。`,
    ].join('\n');
    await sendPromptToChat(prompt);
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
  el('btnGenCoverFull').addEventListener('click', () => {
    const bookTitle = (v.coverMeta.title || state.project?.projectName || '本书').replace(/^[《「]|[》」]$/g, '');
    const subTitle = v.coverMeta.subtitle || '';
    const authorName = v.coverMeta.author || '';
    const spList = state.coverForm.sellingPoints
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2);
    const accent = state.coverForm.coverAccent.trim();
    const activePreset = COVER_DESIGN_PRESETS.find((x) => x.id === state.coverForm.stylePreset) || COVER_DESIGN_PRESETS[0];
    const styleDesc = state.coverForm.coverStyle.trim() || activePreset.desc;

    const coverPrompt = [
      `请以【一线出版物首席书籍装帧设计师（Art Director）】的专业视角，按 references/typesetting.md 的出版级精装封面标准，调用 image-generator（Nano Banana 3）为《${bookTitle}》（${v.projectDir}）直接设计并生成一张包含完整中文文字排版的 3:4 竖版精装成品封面：`,
      `- 保存路径：${v.projectDir}/drafts/figs/cover_full.png`,
      `- 一、版面构图与留白铁律（3:4 竖版）：`,
      `  • 全封面必须保留 40% 以上的干净呼吸留白区（如非对称三分构图、大图小文或居中碑铭式），严禁满屏堆砌；`,
      `  • 四周严格预留 ≥ 8%–10% 出血安全边距，任何文字与核心图形绝不贴边、不被裁切。`,
      `- 二、四级字体层级与主次秩序（严格确保每个汉字端正清晰、零错字、零粘连）：`,
      `  • L1 主标题（占视觉权重 60%，唯一主焦点）：「${bookTitle}」${accent ? `——其中核心词「${accent}」用烫哑铜金 #A77638 或朱砂高亮突出，其余字用端正厚重的高定宋体/现代黑体，禁用扭曲花哨艺术字` : '——使用端正厚重的高定雕版宋体或现代高定黑体，可对核心字词以烫哑铜金做视觉锚点'}`,
      subTitle ? `  • L2 副标题（占权重 20%）：「${subTitle}」——字号约为主标题的 35%–45%，字距舒朗，安静承托主标题` : '',
      spList.length > 0 ? `  • L3 核心卖点/腰封（占权重 12%）：「${spList.join(' / ')}」——置于极细铜金分隔线旁或下方象牙宣纸质感腰封内，克制简洁` : '',
      authorName ? `  • L4 作者署名与眉标（占权重 8%）：「${authorName} · 著」——小号克制置于版面下方或角落，可配极简英文书系细眉标` : `  • L4 作者署名区（占权重 8%）：若需署名为空请保持版面底部的干净收尾或仅留极简书系细眉标`,
      `- 三、色彩克制、纸本材质与单一隐喻：`,
      `  • 装帧流派与色彩企划（≤ 3 色，1 主色 + 1 辅色 + 1 金属点睛色）：${styleDesc}`,
      `  • 物理书本真实感：呈现特种艺术纸纤维、压凹或微弱烫哑金质感；仅用 1 个克制精准的核心意象隐喻（严禁无关人物、卡通头像、杂乱图标、廉价网图海报感或高饱和彩虹渐变）。`,
      `- 四、出版级质量核验门禁：`,
      `  • 生成后请立即使用 read_file 读图逐字核查：确认主标题、副标题、卖点与署名每一个汉字笔画完整无错字、无乱码、留白充分、层级主次分明；若存在任何错字或构图拥挤，请立即微调 Prompt 重新生成直到达到实体书店陈列水准，并设为本项目 cover。`,
    ]
      .filter(Boolean)
      .join('\n');

    if (state.canMessage) {
      sendPromptToChat(coverPrompt);
    } else {
      openModal(
        'Nano Banana 3 出版级装帧设计指令',
        `
          <div class="toast"><span>当前为全局面板视图，可复制下方装帧设计指令粘贴到对话窗口直接生成：</span></div>
          <textarea id="coverPromptCopyArea" class="textarea-brief" style="min-height:240px;" readonly>${escapeHtml(coverPrompt)}</textarea>
        `,
        `
          <button id="btnCopyCoverPrompt" class="btn btn-primary" type="button">复制装帧设计指令</button>
          <button id="btnCloseCoverPrompt" class="btn" type="button">关闭</button>
        `,
      );
      el('btnCloseCoverPrompt').addEventListener('click', closeModal);
      el('btnCopyCoverPrompt').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(coverPrompt);
          el('btnCopyCoverPrompt').textContent = '已复制到剪贴板 ✓';
        } catch {
          el<HTMLTextAreaElement>('coverPromptCopyArea').select();
          document.execCommand('copy');
          el('btnCopyCoverPrompt').textContent = '已复制 ✓';
        }
      });
    }
  });

  const refreshMockup = () => {
    el('coverMockupBox').innerHTML = renderCoverMockupHtml(v);
  };

  root.querySelectorAll<HTMLButtonElement>('[data-style-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.stylePreset as 'oriental' | 'architectural' | 'humanist' | 'prism';
      const found = COVER_DESIGN_PRESETS.find((x) => x.id === pid);
      if (found) {
        state.coverForm.stylePreset = pid;
        state.coverForm.coverStyle = found.desc;
        renderVisualsTab();
      }
    });
  });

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

  el('btnSaveCoverMeta').addEventListener('click', async () => {
    try {
      await app.callServerTool({
        name: 'update_cover_metadata',
        arguments: {
          project_dir: v.projectDir,
          cover: state.coverForm.cover || undefined,
        },
      });
      showBanner('成品封面已保存至 book_source.md。');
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
