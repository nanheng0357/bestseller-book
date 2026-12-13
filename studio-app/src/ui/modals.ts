import {
  actions,
  app,
  el,
  escapeHtml,
  resetClientStateToInitial,
  showBanner,
  state,
} from './state.js';
import type { BookPart, ProjectOverview } from './types.js';

export { openInlineEditor } from './editor.js';
export { guessNewBookBaseDir, openNewBookWizard, readImageFileAsDataUrl, toAsciiSlug } from './wizard.js';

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
      await app.callServerTool({ name: 'reset_studio_state', arguments: {} });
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
