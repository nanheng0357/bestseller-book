import { closeModal, openInlineEditor, openModal } from './modals.js';
import { actions, app, el, escapeHtml, formatBytes, openFileInAuxPane, showBanner, state } from './state.js';
import type { ProjectOverview, ProjectRegistries, VisualAssetsData, VisualTheme } from './types.js';

export interface GateCheckItem {
  label: string;
  ok: boolean;
  hint?: string;
}

/* ==================== Module Q: Stage 0–6 门禁放行评估器 ==================== */
export function evaluateStageGate(stageId: string, p: ProjectOverview): { passed: number; total: number; items: GateCheckItem[] } {
  const items: GateCheckItem[] = [];
  const bm = p.bookMeta;

  if (stageId === '0') {
    items.push({ label: '选题立项书 (topic-brief.md) 已生成', ok: Boolean(p.artifacts.hasTopicBrief) });
    items.push({ label: '作者署名已在 book-meta.json 登记', ok: Boolean(bm?.author?.trim()) });
    items.push({ label: '已设定全书/单章目标篇幅区间', ok: Boolean(bm?.targetTotalChars || bm?.minChapterChars) });
  } else if (stageId === '1') {
    items.push({ label: '书名备选清单 (naming-candidates.md) 已创建', ok: Boolean(p.artifacts.hasTitleList) });
    items.push({ label: '正式书名已拍板写入项目元数据', ok: Boolean(bm?.title?.trim()) });
  } else if (stageId === '2') {
    items.push({ label: '全书目录大纲 (outline.md) 已创建', ok: Boolean(p.artifacts.hasOutline) });
    const oc = p.outlineComparison;
    items.push({
      label: oc?.hasOutline ? `大纲章节落地无缺口 (${oc.matchedCount}/${oc.totalPlanned})` : '大纲章节分章规划待解析',
      ok: Boolean(oc?.hasOutline && oc.missingCount === 0),
    });
    items.push({ label: '已配置理论框架 (framework.md) 或 @part 分编', ok: Boolean(p.artifacts.hasFramework || (bm?.parts?.length || 0) > 0) });
  } else if (stageId === '3') {
    items.push({ label: '写作规范卡 (style-card.md) 已确立', ok: Boolean(p.artifacts.hasStyleCard) });
    items.push({ label: '已写出至少 1 篇样章供定调', ok: p.stats.chapterCount >= 1 });
  } else if (stageId === '3.5') {
    items.push({ label: '已生成分章写作简报 (briefs/)', ok: p.stats.briefCount > 0 });
    const covered = p.stats.briefCoveredChapters ?? p.chapters.filter((c) => Boolean(c.briefPath)).length;
    items.push({
      label: `草稿简报覆盖率 (${covered}/${p.stats.chapterCount})`,
      ok: p.stats.chapterCount > 0 && covered >= p.stats.chapterCount,
    });
  } else if (stageId === '4') {
    items.push({ label: '正文章节持续推进 (≥ 2 篇)', ok: p.stats.chapterCount >= 2 });
    items.push({ label: `全文 [待核实] 残留已清零 (剩余 ${p.stats.todoChapters} 章)`, ok: p.stats.todoChapters === 0 });
    const target = bm?.targetTotalChars || 0;
    items.push({
      label: target > 0 ? `总字数达到目标 ${Math.round((p.stats.totalChars / target) * 100)}%` : '总字数已累计 (> 3000 字)',
      ok: target > 0 ? p.stats.totalChars >= target * 0.85 : p.stats.totalChars >= 3000,
    });
  } else if (stageId === '5') {
    const s = p.wordlists.sources;
    items.push({ label: `sources.txt 待核实清零 (待核实 ${s.pending} 条)`, ok: s.total === 0 || s.pending === 0 });
    const rcDone = Object.values(bm?.reviewChecklist || {}).filter(Boolean).length;
    items.push({ label: `十二项人工审稿清单完成度 (${rcDone}/12)`, ok: rcDone >= 10 });
    items.push({
      label: state.checkResult ? `最近脚本审稿通过 (ERROR: ${state.checkResult.errorCount})` : '已运行 check.py 通过校验（建议立即执行）',
      ok: Boolean(state.checkResult?.passed),
    });
  } else if (stageId === '6') {
    const dCount = ['hasDocx', 'hasEpub', 'hasHtmlEbook', 'hasPdf'].filter((k) => Boolean(p.artifacts[k])).length;
    items.push({ label: `四端成品文件就绪 (${dCount}/4: DOCX/EPUB/HTML/PDF)`, ok: dCount === 4 });
    items.push({ label: '《交付说明.md》已生成更新', ok: Boolean(p.artifacts.hasDeliveryNote) });
    items.push({ label: '审稿与配套简介材料完整', ok: Boolean(p.artifacts.hasReviewReport || p.artifacts.hasClaims) });
  }

  return {
    passed: items.filter((i) => i.ok).length,
    total: items.length,
    items,
  };
}

/* ==================== Module P: 孤立废图清理弹窗 ==================== */
export function openCleanUnusedImagesModal(p: ProjectOverview, v: VisualAssetsData) {
  const coverNorm = (v.coverMeta.cover || '').toLowerCase();
  const flyNorm = (p.bookMeta?.flyleafImage || '').toLowerCase();

  const unused = v.images.filter((im) => {
    const isFig = im.location === 'figs';
    const notUsedInCh = im.usedInChapters.length === 0;
    const isCover = coverNorm && (im.path.toLowerCase() === coverNorm || coverNorm.endsWith(im.name.toLowerCase()));
    const isFly = flyNorm && (im.path.toLowerCase() === flyNorm || flyNorm.endsWith(im.name.toLowerCase()));
    return isFig && notUsedInCh && !isCover && !isFly;
  });

  if (unused.length === 0) {
    showBanner('当前 drafts/figs/ 目录十分洁净，没有未被引用且非封面/扉页的孤立图片。');
    return;
  }

  const selected = new Set(unused.map((u) => u.path));

  openModal(
    '清理未引用孤立图片 (drafts/figs/)',
    `
      <div class="toast" style="margin-bottom:10px;">
        <span>以下 ${unused.length} 张图片未在任何章节正文引用，也不是当前选定的封面或扉页图。勾选后将从磁盘永久删除释放空间。</span>
      </div>
      <div class="diff-list" style="max-height:46vh;">
        ${unused
          .map(
            (u) => `
          <label class="diff-row" style="cursor:pointer; align-items:center;">
            <input type="checkbox" data-clean-img="${escapeHtml(u.path)}" checked />
            <div style="flex:1; min-width:0;">
              <strong>${escapeHtml(u.name)}</strong>
              <span style="font-size:11px; color:var(--ink-muted); margin-left:8px;">${u.width ?? '?'}×${u.height ?? '?'} · ${formatBytes(u.sizeBytes)}</span>
            </div>
          </label>
        `,
          )
          .join('')}
      </div>
    `,
    `
      <button id="btnCleanCancel" class="btn" type="button">取消</button>
      <button id="btnCleanConfirm" class="btn btn-danger-solid" type="button">确认删除所选图片</button>
    `,
  );

  el('btnCleanCancel').addEventListener('click', closeModal);
  document.querySelectorAll<HTMLInputElement>('[data-clean-img]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const pth = chk.dataset.cleanImg!;
      if (chk.checked) selected.add(pth);
      else selected.delete(pth);
    });
  });
  el('btnCleanConfirm').addEventListener('click', async () => {
    if (selected.size === 0) return;
    const btn = el<HTMLButtonElement>('btnCleanConfirm');
    btn.disabled = true;
    btn.textContent = '清理中...';
    try {
      const res = await app.callServerTool({
        name: 'clean_unused_images',
        arguments: { project_dir: p.projectDir, file_paths: Array.from(selected) },
      });
      const sc = res.structuredContent as { cleanResult?: { deletedCount: number; freedBytes: number } } | undefined;
      closeModal();
      showBanner(`已清理 ${sc?.cleanResult?.deletedCount ?? 0} 张孤立图片，释放 ${formatBytes(sc?.cleanResult?.freedBytes)}。`);
      actions.fetchVisualAssets(true);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '确认删除所选图片';
      showBanner(`清理失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

/* ==================== Module R1: 词表批量粘贴导入 ==================== */
export function openBatchImportWordlistModal(
  projectDir: string,
  kind: 'sources' | 'roster' | 'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon',
) {
  const hints: Record<typeof kind, { title: string; placeholder: string }> = {
    terms: {
      title: 'terms.txt 术语表（每行：标准词=别名1,别名2）',
      placeholder: '专注力=专注能力,注意力集中度\n心流=Flow状态\nDeepWork',
    },
    banned: {
      title: 'banned.txt 禁用词表（每行一词，支持 re: 开头正则）',
      placeholder: '内卷狂魔\nre:百分百(?:成功|治愈)',
    },
    required: {
      title: 'required.txt 必备内容表（每行：触发词 | 必备项1,必备项2）',
      placeholder: '药物 | 遵医嘱,副作用\nre:投资.*建议 | 风险提示',
    },
    ai_flavor: {
      title: 'ai_flavor.txt AI 味禁用表达表（每行一词，支持 re: 开头正则）',
      placeholder: '总的来说\n综上所述\nre:值得注意的是[，,]',
    },
    jargon: {
      title: 'jargon.txt 行业黑话表（每行一词，支持 re: 开头正则）',
      placeholder: '赋能\n抓手\n底层逻辑\nre:颗粒度.*',
    },
    sources: {
      title: 'sources.txt 来源表（每行：编号 | 事实陈述 | 来源 | 状态）',
      placeholder: 'S005 | 注意力残留实验结论 | Leroy 2009 | 已核实\nS006 | 工作切换损耗占比 | 某期刊 | 待核实',
    },
    roster: {
      title: 'roster.txt 人物/案例表（每行：名称 | 首次章节 | 脱敏状态 | 备注）',
      placeholder: '卡尔·纽波特 | 第1章 | 公开案例 | 乔治城大学教授\n受访者A | 第3章 | 已脱敏 | 匿名研发主管',
    },
  };

  openModal(
    `批量粘贴导入 · ${hints[kind].title}`,
    `
      <div class="toast" style="margin-bottom:8px;">
        <span>粘贴多行记录，系统会自动校验语法（含 Python <code>re:</code> 正则预检）并去重追加，不影响原有记录。</span>
      </div>
      <div class="field">
        <label>粘贴区（# 开头或空行自动忽略）</label>
        <textarea id="batchWlArea" class="textarea" style="min-height:220px;" placeholder="${escapeHtml(hints[kind].placeholder)}"></textarea>
      </div>
    `,
    `
      <button id="btnBatchWlCancel" class="btn" type="button">取消</button>
      <button id="btnBatchWlSubmit" class="btn btn-primary" type="button">校验并导入</button>
    `,
  );

  el('btnBatchWlCancel').addEventListener('click', closeModal);
  el('btnBatchWlSubmit').addEventListener('click', async () => {
    const raw = el<HTMLTextAreaElement>('batchWlArea').value;
    if (!raw.trim()) {
      showBanner('请先粘贴要导入的词条内容。');
      return;
    }
    const btn = el<HTMLButtonElement>('btnBatchWlSubmit');
    btn.disabled = true;
    btn.textContent = '导入中...';
    try {
      const res = await app.callServerTool({
        name: 'batch_import_wordlist',
        arguments: { project_dir: projectDir, kind, raw_text: raw },
      });
      const sc = res.structuredContent as {
        importResult?: { addedCount: number; skippedDuplicates: number; errors: string[] };
        registries?: ProjectRegistries;
        activeProject?: ProjectOverview;
      } | undefined;
      if (sc?.registries) state.registries = sc.registries;
      if (sc?.activeProject && state.project?.projectDir === projectDir) state.project = sc.activeProject;
      closeModal();
      actions.renderAll();
      const ir = sc?.importResult;
      const errNote = ir?.errors?.length ? `；拦截无效行：${ir.errors.slice(0, 2).join('，')}` : '';
      showBanner(`批量导入完成：新增 ${ir?.addedCount ?? 0} 条，去重跳过 ${ir?.skippedDuplicates ?? 0} 条${errNote}`);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '校验并导入';
      showBanner(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

/* ==================== Module R2: 跨项目配置与词表资产复用 ==================== */
export function openCloneConfigModal(p: ProjectOverview) {
  const otherProjects = state.projects.filter((pr) => pr.path !== p.projectDir);

  openModal(
    '从已有书籍项目复用词表与版式配置',
    `
      <div class="toast" style="margin-bottom:10px;">
        <span>从系列前作或其它成熟项目中合并导入词表（自动按行去重，不覆盖当前已有规则），也可同步主题与字数设定。</span>
      </div>
      <div class="field">
        <label>选择源项目目录（或手动填写路径）</label>
        ${
          otherProjects.length > 0
            ? `<select id="cloneSrcSelect" class="select" style="max-width:none; margin-bottom:6px;">
                <option value="">-- 从已扫描项目选择 --</option>
                ${otherProjects.map((pr) => `<option value="${escapeHtml(pr.path)}">${escapeHtml(pr.name)} (${escapeHtml(pr.path)})</option>`).join('')}
              </select>`
            : ''
        }
        <input id="cloneSrcPath" class="input" type="text" placeholder="输入源书籍项目完整路径..." />
      </div>
      <div class="field" style="margin-top:10px;">
        <label>勾选要合并导入的校验词表与配置：</label>
        <div class="controls" style="margin-top:4px;">
          <label class="check-inline"><input type="checkbox" data-clone-wl="terms" checked /> terms.txt</label>
          <label class="check-inline"><input type="checkbox" data-clone-wl="banned" checked /> banned.txt</label>
          <label class="check-inline"><input type="checkbox" data-clone-wl="required" checked /> required.txt</label>
          <label class="check-inline"><input type="checkbox" data-clone-wl="ai_flavor" /> ai_flavor.txt</label>
          <label class="check-inline"><input type="checkbox" data-clone-wl="jargon" /> jargon.txt</label>
        </div>
        <div class="controls" style="margin-top:8px;">
          <label class="check-inline"><input id="cloneMetaChk" type="checkbox" checked /> 同步视觉主题 (visualTheme) 与全书/单章篇幅目标区间</label>
        </div>
      </div>
    `,
    `
      <button id="btnCloneCancel" class="btn" type="button">取消</button>
      <button id="btnCloneSubmit" class="btn btn-primary" type="button">立即复用合并</button>
    `,
  );

  const srcSel = document.getElementById('cloneSrcSelect') as HTMLSelectElement | null;
  const srcInp = el<HTMLInputElement>('cloneSrcPath');
  if (srcSel) {
    srcSel.addEventListener('change', () => {
      if (srcSel.value) srcInp.value = srcSel.value;
    });
  }

  el('btnCloneCancel').addEventListener('click', closeModal);
  el('btnCloneSubmit').addEventListener('click', async () => {
    const srcDir = srcInp.value.trim();
    if (!srcDir) {
      showBanner('请选择或输入源书籍项目目录路径。');
      return;
    }
    const wordlists = Array.from(document.querySelectorAll<HTMLInputElement>('[data-clone-wl]:checked')).map((c) => c.dataset.cloneWl!);
    const includeMeta = el<HTMLInputElement>('cloneMetaChk').checked;
    const btn = el<HTMLButtonElement>('btnCloneSubmit');
    btn.disabled = true;
    btn.textContent = '合并中...';
    try {
      const res = await app.callServerTool({
        name: 'clone_project_config',
        arguments: {
          target_project_dir: p.projectDir,
          source_project_dir: srcDir,
          include_wordlists: wordlists,
          include_meta: includeMeta,
        },
      });
      const sc = res.structuredContent as {
        cloneResult?: { copiedFiles: string[]; syncedMeta: boolean };
        registries?: ProjectRegistries;
        activeProject?: ProjectOverview;
      } | undefined;
      if (sc?.registries) state.registries = sc.registries;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) state.project = sc.activeProject;
      closeModal();
      actions.renderAll();
      showBanner(`配置复用完成：${sc?.cloneResult?.copiedFiles.join('、') || '无新增词条'}${sc?.cloneResult?.syncedMeta ? '（已同步主题与字数区间）' : ''}`);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '立即复用合并';
      showBanner(`复用失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

/* ==================== Module S: 宣发物料套件与金句卡片生成器 ==================== */
export function openPromoStudioModal(p: ProjectOverview) {
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  let curTheme: VisualTheme = p.bookMeta?.visualTheme || 'copper';

  openModal(
    'Stage 6 新书宣发物料与出版风金句卡片工坊',
    `
      <div class="subcard" style="padding:10px 14px; margin-bottom:12px;">
        <div class="subbar" style="margin-bottom:0;">
          <div>
            <strong style="font-size:13px;">1. 新书全套宣发物料骨架 (exports/promo/promo-kit.md)</strong>
            <div style="font-size:11.5px; color:var(--ink-muted);">自动结合 blurb.md、章节目录与书名生成腰封槽位、详情页简介、朋友圈官宣及 60 秒口播开场白</div>
          </div>
          <div class="controls">
            <button id="btnGenPromoKit" class="btn btn-primary" type="button">一键生成 promo-kit.md</button>
          </div>
        </div>
      </div>

      <div class="editor-split" style="grid-template-columns: 1.2fr 0.8fr; min-height:360px;">
        <div style="display:flex; flex-direction:column; gap:8px;">
          <strong style="font-size:13px;">2. 本地出版风 3:4 PNG 金句分享卡片生成器</strong>
          <div class="field">
            <label>金句正文（建议 25–90 字，支持换行）</label>
            <textarea id="qcTextInp" class="textarea-mini" style="min-height:110px;" placeholder="例如：真正的效率不是把日程表塞满，而是敢于为最重要的那一件事保留不被打扰的留白。"></textarea>
          </div>
          <div class="field">
            <label>作者 / 章节署名附注</label>
            <input id="qcAuthorInp" class="input" type="text" value="${escapeHtml(p.bookMeta?.author || '')}" placeholder="例如：林知行 · 第一章" />
          </div>
          <div class="field">
            <label>卡片视觉主题</label>
            <div class="style-chips" style="margin-bottom:0;">
              ${(['copper', 'business', 'warm', 'magazine'] as const)
                .map((th) => `<button class="style-chip ${curTheme === th ? 'active' : ''}" data-qc-theme="${th}" type="button">${th}</button>`)
                .join('')}
            </div>
          </div>
          <div class="controls">
            <label class="check-inline"><input id="qcQrChk" type="checkbox" ${p.bookMeta?.flyleafImage ? 'checked' : ''} /> 右下角嵌入扉页二维码</label>
            <button id="btnRenderQuoteCard" class="btn btn-primary" type="button">生成高清 PNG 金句卡片</button>
          </div>
        </div>

        <div id="qcPreviewBox" class="subcard" style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding:12px; text-align:center;">
          <div style="font-size:12px; color:var(--ink-muted);">输入金句后点击生成，即可在此实时预览并导出到 <code>exports/promo/</code>。</div>
        </div>
      </div>
    `,
    `<button id="btnPromoClose" class="btn" type="button">关闭</button>`,
  );

  el('btnPromoClose').addEventListener('click', closeModal);

  document.querySelectorAll<HTMLButtonElement>('[data-qc-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      curTheme = btn.dataset.qcTheme as VisualTheme;
      document.querySelectorAll<HTMLButtonElement>('[data-qc-theme]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  el('btnGenPromoKit').addEventListener('click', async () => {
    const btn = el<HTMLButtonElement>('btnGenPromoKit');
    btn.disabled = true;
    btn.textContent = '生成中...';
    try {
      const res = await app.callServerTool({
        name: 'generate_promo_kit',
        arguments: { project_dir: p.projectDir },
      });
      const sc = res.structuredContent as { promoKit?: { path: string; fileName: string } } | undefined;
      btn.disabled = false;
      btn.textContent = '已生成，点击打开编辑';
      btn.onclick = () => {
        if (sc?.promoKit?.path) openInlineEditor(sc.promoKit.path, '新书宣发物料套件');
      };
      showBanner(`宣发物料套件已生成：${sc?.promoKit?.fileName || 'promo-kit.md'}`);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '一键生成 promo-kit.md';
      showBanner(`生成宣发物料失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });

  el('btnRenderQuoteCard').addEventListener('click', async () => {
    const qTxt = el<HTMLTextAreaElement>('qcTextInp').value.trim();
    if (!qTxt) {
      showBanner('请输入要渲染的金句文本。');
      return;
    }
    const btn = el<HTMLButtonElement>('btnRenderQuoteCard');
    btn.disabled = true;
    btn.textContent = '渲染中...';
    try {
      const res = await app.callServerTool({
        name: 'render_quote_card',
        arguments: {
          project_dir: p.projectDir,
          quote_text: qTxt,
          author_note: el<HTMLInputElement>('qcAuthorInp').value.trim() || undefined,
          visual_theme: curTheme,
          include_flyleaf_qr: el<HTMLInputElement>('qcQrChk').checked,
        },
      });
      const sc = res.structuredContent as { quoteCard?: { fileName: string; path: string; dataUrl: string; sizeBytes: number } } | undefined;
      const qc = sc?.quoteCard;
      if (qc) {
        el('qcPreviewBox').innerHTML = `
          <img src="${qc.dataUrl}" alt="Quote Card" style="max-height:280px; border-radius:12px; box-shadow:0 8px 18px rgba(0,0,0,0.12);" />
          <div style="font-size:11px; color:var(--ink-soft); margin-top:6px;">${escapeHtml(qc.fileName)} · ${formatBytes(qc.sizeBytes)}</div>
          <button id="btnQcOpenFile" class="btn" type="button" style="margin-top:6px; min-height:26px; padding:2px 10px; font-size:11px;">侧边栏查看原图</button>
        `;
        el('btnQcOpenFile').addEventListener('click', () => openFileInAuxPane(qc.path));
      }
      showBanner(`金句分享卡片已导出至 ${qc?.fileName || 'exports/promo/'}`);
    } catch (err) {
      showBanner(`渲染金句卡片失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '生成高清 PNG 金句卡片';
    }
  });
}
