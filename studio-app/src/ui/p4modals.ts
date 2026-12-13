import { closeModal, openInlineEditor, openModal } from './modals.js';
import { actions, app, el, escapeHtml, formatBytes, openFileInAuxPane, sendPromptToChat, showBanner, state } from './state.js';
import type { ClaimEntry, ProjectAuditResult, ProjectOverview, TextSearchMatch } from './types.js';

export const REVIEW_CHECKLIST_ITEMS: Array<{ id: string; title: string; desc: string }> = [
  { id: '0_script', title: '0. 脚本硬门槛清零', desc: 'check.py 运行退出码为 0，无禁用词、断号、[待核实] 或未登记引用' },
  { id: '1_cold_read', title: '1. 冷读删改与钩子核验', desc: '每章开头 300 字内有钩子，删去冗余重复论述，紧扣大纲主旨' },
  { id: '2_fact_check', title: '2. 事实与来源登记闭环', desc: 'sources.txt 待核实已收口，高风险题材 100% 复核原始出处' },
  { id: '3_terminology', title: '3. 术语与口径统一', desc: '对照 terms.txt 全文术语一致，数字/单位/日期表达统一' },
  { id: '4_structure', title: '4. 章节体例结构统一', desc: '开场案例→核心方法→小结体例一致，章节编号 1–N 连续' },
  { id: '5_punctuation', title: '5. 全角标点与引号顿号', desc: '全文全角标点规范，连续双引号并列处已规范补顿号' },
  { id: '6_wordcount', title: '6. 篇幅区间与标题对齐', desc: '单章字数落于目标区间，目录标题与正文逐字一致' },
  { id: '7_roster', title: '7. 人物/案例唯一性与真实性', desc: '无未经授权的虚构人物或伪造场景，脱敏案例口径一致' },
  { id: '8_language', title: '8. 非必要英文转中文', desc: '有通用中文译法的英文表达已转中文（白名单专有名词除外）' },
  { id: '9_quotes', title: '9. 古文/法条/数据出处复核', desc: '引文篇名与数据时间口径准确，长引文合规改述' },
  { id: '10_consistency', title: '10. 全书论点一致性通读', desc: '已核对 claims.txt 各章核心论点，数据与主张前后不打架' },
  { id: '11_deai', title: '11. 分级去 AI 味终稿润色', desc: '无“不仅…更…”“总而言之”等套话与机械排比句式' },
];

/* ==================== Module G1: Stage 5 十二项人工审稿清单 ==================== */
export function openReviewChecklistModal(p: ProjectOverview) {
  const saved = { ...(p.bookMeta?.reviewChecklist || {}) };
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  const closeAndReset = () => {
    dialog?.classList.remove('modal-wide');
    closeModal();
  };

  function autoHintBadge(id: string): string {
    if (id === '0_script' && state.checkResult) {
      return state.checkResult.passed
        ? '<span class="badge badge-ok">脚本已通过</span>'
        : `<span class="badge badge-err">ERROR ${state.checkResult.errorCount}</span>`;
    }
    if (id === '2_fact_check') {
      const s = p.wordlists.sources;
      if (s.total === 0) return '<span class="badge">暂无来源条目</span>';
      return s.pending === 0
        ? `<span class="badge badge-ok">${s.verified}/${s.total} 已闭环</span>`
        : `<span class="badge badge-warn">尚余 ${s.pending} 条待核实</span>`;
    }
    if (id === '7_roster') {
      const r = p.wordlists.rosterSummary;
      if (r && r.fictional > 0) return `<span class="badge badge-err">含 ${r.fictional} 条虚构预警</span>`;
      return '<span class="badge badge-ok">无虚构预警</span>';
    }
    if (id === '10_consistency') {
      return p.artifacts.hasClaims ? '<span class="badge badge-ok">已建 claims.txt</span>' : '<span class="badge">建议生成 claims.txt</span>';
    }
    return '';
  }

  function renderChecklist() {
    const doneCount = REVIEW_CHECKLIST_ITEMS.filter((it) => Boolean(saved[it.id])).length;
    openModal(
      'Stage 5 人工审稿门禁清单 (12 项)',
      `
        <div class="subbar" style="margin-bottom:10px;">
          <div class="controls">
            <span class="badge ${doneCount === 12 ? 'badge-ok' : 'badge-copper'}">完成进度：${doneCount} / 12 项</span>
            <span style="font-size:11.5px; color:var(--ink-muted);">勾选结果将持久保存至项目 <code>book-meta.json</code></span>
          </div>
          <div class="controls">
            <button id="btnRcCheckAll" class="btn" type="button" style="min-height:26px; padding:2px 8px; font-size:11px;">全选</button>
            <button id="btnRcClearAll" class="btn" type="button" style="min-height:26px; padding:2px 8px; font-size:11px;">清空</button>
          </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px; max-height:52vh; overflow:auto; padding-right:4px;">
          ${REVIEW_CHECKLIST_ITEMS.map(
            (it) => `
            <label class="diff-row" style="cursor:pointer; align-items:center;">
              <input type="checkbox" data-rc-id="${it.id}" ${saved[it.id] ? 'checked' : ''} style="flex-shrink:0;" />
              <div style="flex:1; min-width:0;">
                <div style="display:flex; justify-content:space-between; gap:8px; align-items:center; flex-wrap:wrap;">
                  <strong>${escapeHtml(it.title)}</strong>
                  ${autoHintBadge(it.id)}
                </div>
                <div style="font-size:11.5px; color:var(--ink-soft); margin-top:2px;">${escapeHtml(it.desc)}</div>
              </div>
            </label>
          `,
          ).join('')}
        </div>
      `,
      `
        <button id="btnRcClose" class="btn" type="button">关闭</button>
        <button id="btnRcSave" class="btn btn-primary" type="button">保存审稿清单进度</button>
      `,
    );

    el('btnRcClose').addEventListener('click', closeAndReset);
    el('btnRcCheckAll').addEventListener('click', () => {
      REVIEW_CHECKLIST_ITEMS.forEach((it) => { saved[it.id] = true; });
      renderChecklist();
    });
    el('btnRcClearAll').addEventListener('click', () => {
      REVIEW_CHECKLIST_ITEMS.forEach((it) => { saved[it.id] = false; });
      renderChecklist();
    });
    document.querySelectorAll<HTMLInputElement>('[data-rc-id]').forEach((chk) => {
      chk.addEventListener('change', () => {
        saved[chk.dataset.rcId!] = chk.checked;
      });
    });
    el('btnRcSave').addEventListener('click', async () => {
      const btn = el<HTMLButtonElement>('btnRcSave');
      btn.disabled = true;
      btn.textContent = '保存中...';
      try {
        const res = await app.callServerTool({
          name: 'save_review_checklist',
          arguments: { project_dir: p.projectDir, checklist: saved },
        });
        const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
        if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
          state.project = sc.activeProject;
          actions.renderAll();
        }
        closeAndReset();
        showBanner('已保存 Stage 5 十二项审稿清单进度。');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '保存审稿清单进度';
        showBanner(`保存失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }
  renderChecklist();
}

/* ==================== Module G2: 核心论点 (claims.txt) 与审稿/试读报告 ==================== */
export async function openClaimsAndReportsModal(p: ProjectOverview) {
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  const closeAndReset = () => {
    dialog?.classList.remove('modal-wide');
    closeModal();
  };

  openModal('核心论点 (claims.txt) 与审稿/试读报告', '<div class="empty-state">正在读取...</div>', '<button id="btnCrLoadClose" class="btn" type="button">关闭</button>');
  el('btnCrLoadClose').addEventListener('click', closeAndReset);

  let entries: ClaimEntry[] = [];
  let revRep = { exists: false, fileName: 'review-report.md', path: `${p.projectDir}/review-report.md` };
  let readRep = { exists: false, fileName: 'reader-report.md', path: `${p.projectDir}/reader-report.md` };
  try {
    const res = await app.callServerTool({ name: 'read_claims_and_reports', arguments: { project_dir: p.projectDir } });
    const sc = res.structuredContent as {
      claims?: ClaimEntry[];
      reviewReport?: typeof revRep;
      readerReport?: typeof readRep;
    } | undefined;
    entries = (sc?.claims || []).map((c) => ({ ...c }));
    if (sc?.reviewReport) revRep = sc.reviewReport;
    if (sc?.readerReport) readRep = sc.readerReport;
  } catch {
    // 忽略读取异常
  }

  function renderModal() {
    openModal(
      '全书论点一致性 (claims.txt) 与报告中心',
      `
        <div class="subbar" style="margin-bottom:10px;">
          <div class="controls">
            <span class="badge ${revRep.exists ? 'badge-ok' : ''}">审稿报告：${revRep.exists ? revRep.fileName : '未生成'}</span>
            <span class="badge ${readRep.exists ? 'badge-ok' : ''}">试读报告：${readRep.exists ? readRep.fileName : '未生成'}</span>
          </div>
          <div class="controls">
            ${revRep.exists ? `<button id="btnCrOpenRev" class="btn" type="button">打开审稿报告</button>` : ''}
            ${readRep.exists ? `<button id="btnCrOpenRead" class="btn" type="button">打开试读报告</button>` : ''}
            <button id="btnCrAiScan" class="btn" type="button">让 AI 通读一致性并出报告</button>
          </div>
        </div>
        <div class="subbar" style="margin-bottom:8px;">
          <strong style="font-size:12.5px;">各章核心论点清单（claims.txt · 共 ${entries.length} 条）</strong>
          <button id="btnCrAddRow" class="btn" type="button" style="min-height:26px; padding:2px 10px; font-size:11px;">+ 添加一条论点</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px; max-height:42vh; overflow:auto; padding-right:4px;">
          ${
            entries.length === 0
              ? '<div class="empty-state">暂无核心论点条目，可点击右上角「+ 添加一条论点」或「让 AI 通读一致性」。</div>'
              : entries
                  .map(
                    (c, idx) => `
                  <div style="display:flex; gap:8px; align-items:center;">
                    <input class="input" data-cl-chap="${idx}" type="text" value="${escapeHtml(c.chapter)}" placeholder="第1章" style="width:120px; flex-shrink:0;" />
                    <input class="input" data-cl-txt="${idx}" type="text" value="${escapeHtml(c.claim)}" placeholder="一句话核心论点..." style="flex:1;" />
                    <button class="btn" data-cl-del="${idx}" type="button" style="min-height:30px; padding:4px 8px;">×</button>
                  </div>
                `,
                  )
                  .join('')
          }
        </div>
      `,
      `
        <button id="btnCrCancel" class="btn" type="button">取消</button>
        <button id="btnCrSave" class="btn btn-primary" type="button">保存 claims.txt</button>
      `,
    );

    el('btnCrCancel').addEventListener('click', closeAndReset);
    document.getElementById('btnCrOpenRev')?.addEventListener('click', () => openFileInAuxPane(revRep.path));
    document.getElementById('btnCrOpenRead')?.addEventListener('click', () => openFileInAuxPane(readRep.path));
    el('btnCrAddRow').addEventListener('click', () => {
      entries.push({ chapter: `第${entries.length + 1}章`, claim: '', lineNo: 0 });
      renderModal();
    });
    document.querySelectorAll<HTMLInputElement>('[data-cl-chap]').forEach((inp) => {
      inp.addEventListener('input', () => { entries[Number(inp.dataset.clChap)].chapter = inp.value; });
    });
    document.querySelectorAll<HTMLInputElement>('[data-cl-txt]').forEach((inp) => {
      inp.addEventListener('input', () => { entries[Number(inp.dataset.clTxt)].claim = inp.value; });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-cl-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        entries.splice(Number(btn.dataset.clDel), 1);
        renderModal();
      });
    });
    el('btnCrAiScan').addEventListener('click', () => {
      const prompt = `请按 Stage 5 审稿清单第 10 项对项目 ${p.projectDir} 下的全部 drafts/ 章节执行全书论点与数据一致性通读：1) 提炼每章 3–5 条核心论点写入 claims.txt；2) 检查同数据/概念/案例跨章矛盾并输出审稿结论至 review-report.md。`;
      closeAndReset();
      if (state.canMessage) {
        sendPromptToChat(prompt);
      } else {
        openModal('全书一致性 AI 通读指令', `<textarea class="textarea-brief" readonly>${escapeHtml(prompt)}</textarea>`, '<button id="btnCrPromptDone" class="btn btn-primary" type="button">关闭</button>');
        el('btnCrPromptDone').addEventListener('click', closeModal);
      }
    });
    el('btnCrSave').addEventListener('click', async () => {
      const res = await app.callServerTool({
        name: 'save_claims',
        arguments: { project_dir: p.projectDir, entries: entries.map((e) => ({ chapter: e.chapter, claim: e.claim })) },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
        state.project = sc.activeProject;
        actions.renderAll();
      }
      closeAndReset();
      showBanner('已保存核心论点清单至 claims.txt。');
    });
  }
  renderModal();
}

/* ==================== Module H: 引用来源双向交叉体检 & 结构密度审计 ==================== */
export async function openHealthAuditModal(p: ProjectOverview) {
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  const closeAndReset = () => {
    dialog?.classList.remove('modal-wide');
    closeModal();
  };

  openModal('引用交叉体检与章节结构密度审计', '<div class="empty-state">正在全书扫描交叉比对...</div>', '<button id="btnAudLoadClose" class="btn" type="button">关闭</button>');
  el('btnAudLoadClose').addEventListener('click', closeAndReset);

  try {
    const res = await app.callServerTool({
      name: 'audit_project_health',
      arguments: { project_dir: p.projectDir },
    });
    const sc = res.structuredContent as { audit?: ProjectAuditResult } | undefined;
    const aud = sc?.audit;
    if (!aud) throw new Error('未能获取体检数据');

    let viewTab: 'citations' | 'structure' = 'citations';

    function renderAudit() {
      const plainAlerts = aud!.chapterStructures.filter((c) => c.plainStretchAlert).length;
      const bodyHtml =
        viewTab === 'citations'
          ? `
            <div style="display:flex; flex-direction:column; gap:12px; max-height:54vh; overflow:auto; padding-right:4px;">
              <div>
                <strong style="font-size:12.5px;">1. 悬空引用（正文中出现但 sources.txt 未登记：${aud!.orphanCitations.length} 处）</strong>
                ${
                  aud!.orphanCitations.length === 0
                    ? '<div style="font-size:12px; color:#2b6645; margin-top:4px;">✓ 全部正文引文编号均已在 sources.txt 登记</div>'
                    : `<div class="table-wrap" style="margin-top:6px;"><table class="reg-table"><thead><tr><th>编号</th><th>章节位置</th><th>上下文片段</th><th>操作</th></tr></thead><tbody>
                      ${aud!.orphanCitations
                        .map(
                          (o, i) => `<tr><td><code>【${escapeHtml(o.citeId)}】</code></td><td>${escapeHtml(o.file)}:${o.lineNo}</td><td style="font-size:11px;">${escapeHtml(o.snippet)}</td><td><button class="btn" data-aud-jump="${i}" data-aud-kind="orphan" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">定位</button></td></tr>`,
                        )
                        .join('')}
                    </tbody></table></div>`
                }
              </div>
              <div>
                <strong style="font-size:12.5px;">2. 正文中「待核实」来源分布（${aud!.pendingOccurrences.length} 处）</strong>
                ${
                  aud!.pendingOccurrences.length === 0
                    ? '<div style="font-size:12px; color:#2b6645; margin-top:4px;">✓ 正文未命中待核实状态的引文</div>'
                    : `<div class="table-wrap" style="margin-top:6px;"><table class="reg-table"><thead><tr><th>编号</th><th>声明</th><th>所在位置</th><th>操作</th></tr></thead><tbody>
                      ${aud!.pendingOccurrences
                        .map(
                          (o, i) => `<tr><td><code>【${escapeHtml(o.citeId)}】</code></td><td>${escapeHtml(o.claim)}</td><td>${escapeHtml(o.file)}:${o.lineNo}</td><td><button class="btn" data-aud-jump="${i}" data-aud-kind="pending" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">定位</button></td></tr>`,
                        )
                        .join('')}
                    </tbody></table></div>`
                }
              </div>
              <div>
                <strong style="font-size:12.5px;">3. 冗余登记来源（sources.txt 有记录但全书未引用：${aud!.unusedSources.length} 条）</strong>
                ${
                  aud!.unusedSources.length === 0
                    ? '<div style="font-size:12px; color:#2b6645; margin-top:4px;">✓ sources.txt 条目均已被正文引用</div>'
                    : `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">${aud!.unusedSources
                        .map((u) => `<span class="badge">${escapeHtml(u.id)}: ${escapeHtml(u.claim.slice(0, 20))}</span>`)
                        .join('')}</div>`
                }
              </div>
            </div>
          `
          : `
            <div class="table-wrap" style="max-height:54vh; overflow:auto;">
              <table class="reg-table">
                <thead><tr><th>章节</th><th>字数</th><th>## 小节</th><th>&gt; 示例</th><th>!&gt; 警示</th><th>表格</th><th>配图</th><th>引文</th><th>节奏诊断</th></tr></thead>
                <tbody>
                  ${aud!.chapterStructures
                    .map(
                      (c) => `
                    <tr>
                      <td><strong>${escapeHtml(c.file)}</strong></td>
                      <td>${c.chars.toLocaleString('zh-CN')}</td>
                      <td>${c.h2Count}</td>
                      <td>${c.quoteCount}</td>
                      <td>${c.warnCount}</td>
                      <td>${c.tableCount}</td>
                      <td>${c.figureCount}</td>
                      <td>${c.citeCount}</td>
                      <td>${c.plainStretchAlert ? '<span class="badge badge-warn">纯文本缺节奏块</span>' : '<span class="badge badge-ok">良好</span>'}</td>
                    </tr>
                  `,
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `;

      openModal(
        '全书引文交叉体检与章节结构密度',
        `
          <div class="subbar" style="margin-bottom:10px;">
            <div class="seg-group">
              <button id="btnAudCitations" class="seg-btn ${viewTab === 'citations' ? 'active' : ''}" type="button">引文双向对账 (${aud!.orphanCitations.length + aud!.pendingOccurrences.length})</button>
              <button id="btnAudStructure" class="seg-btn ${viewTab === 'structure' ? 'active' : ''}" type="button">章节排版块密度 (${aud!.chapterStructures.length})</button>
            </div>
            <div class="controls">
              <span class="badge ${aud!.orphanCitations.length > 0 ? 'badge-err' : 'badge-ok'}">悬空 ${aud!.orphanCitations.length}</span>
              <span class="badge ${plainAlerts > 0 ? 'badge-warn' : 'badge-ok'}">无节奏块预警 ${plainAlerts}</span>
            </div>
          </div>
          ${bodyHtml}
        `,
        `<button id="btnAudClose" class="btn btn-primary" type="button">完成</button>`,
      );

      el('btnAudClose').addEventListener('click', closeAndReset);
      el('btnAudCitations').addEventListener('click', () => { viewTab = 'citations'; renderAudit(); });
      el('btnAudStructure').addEventListener('click', () => { viewTab = 'structure'; renderAudit(); });
      document.querySelectorAll<HTMLButtonElement>('[data-aud-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.audJump);
          const kind = btn.dataset.audKind;
          const item = kind === 'orphan' ? aud!.orphanCitations[idx] : aud!.pendingOccurrences[idx];
          if (!item) return;
          const ch = p.chapters.find((c) => c.file === item.file);
          if (ch) {
            dialog?.classList.remove('modal-wide');
            openInlineEditor(ch.path, ch.title, { lineNo: item.lineNo, note: `定位引文【${item.citeId}】` });
          }
        });
      });
    }
    renderAudit();
  } catch (err) {
    openModal('体检失败', `<div class="toast" style="background:#fff4ef; color:#8f2d1b;"><span>${escapeHtml(err instanceof Error ? err.message : String(err))}</span></div>`, '<button id="btnAudErr" class="btn" type="button">关闭</button>');
    el('btnAudErr').addEventListener('click', closeAndReset);
  }
}

/* ==================== Module I: 新建章节骨架 & 重命名章节 ==================== */
export function openNewChapterModal(p: ProjectOverview) {
  openModal(
    '新建章节骨架 (drafts/ + 可选 briefs/)',
    `
      <div class="field">
        <label>章节标题（例如：第3章 重建深度专注系统）</label>
        <input id="ncTitleInp" class="input" type="text" placeholder="第X章 章节标题" />
      </div>
      <div class="form-grid" style="margin-top:8px;">
        <div class="field">
          <label>文件名（留空则自动按最大序号递增，如 03-第3章.md）</label>
          <input id="ncFileInp" class="input" type="text" placeholder="自动生成" />
        </div>
        <div class="field">
          <label>预计字数目标</label>
          <input id="ncTargetInp" class="input" type="number" value="5000" min="500" step="500" />
        </div>
      </div>
      <div class="controls" style="margin-top:10px;">
        <label class="check-inline"><input id="ncCreateBrief" type="checkbox" checked /> 同步在 briefs/ 生成对应写作简报骨架</label>
      </div>
    `,
    `
      <button id="btnNcCancel" class="btn" type="button">取消</button>
      <button id="btnNcSubmit" class="btn btn-primary" type="button">创建骨架文件</button>
    `,
  );

  el('btnNcCancel').addEventListener('click', closeModal);
  el('btnNcSubmit').addEventListener('click', async () => {
    const title = el<HTMLInputElement>('ncTitleInp').value.trim();
    if (!title) {
      showBanner('请输入章节标题。');
      return;
    }
    const fileName = el<HTMLInputElement>('ncFileInp').value.trim() || undefined;
    const targetChars = Number(el<HTMLInputElement>('ncTargetInp').value) || 5000;
    const createBrief = el<HTMLInputElement>('ncCreateBrief').checked;
    const btn = el<HTMLButtonElement>('btnNcSubmit');
    btn.disabled = true;
    try {
      const res = await app.callServerTool({
        name: 'create_chapter_scaffold',
        arguments: {
          project_dir: p.projectDir,
          items: [{ title, fileName, targetChars, createBrief }],
        },
      });
      const sc = res.structuredContent as { scaffold?: { createdFiles: string[]; skippedFiles: string[] }; activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
        state.project = sc.activeProject;
        actions.renderAll();
      }
      closeModal();
      showBanner(`已创建：${(sc?.scaffold?.createdFiles || []).join('、') || '无新增文件'}`);
    } catch (err) {
      btn.disabled = false;
      showBanner(`创建失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

export function openRenameChapterModal(p: ProjectOverview, oldFileName: string) {
  openModal(
    `重命名章节 · ${oldFileName}`,
    `
      <div class="toast" style="margin-bottom:10px;">
        <span>重命名将同步移动同名写作简报（如有）并更新 <code>book-meta.json</code> 的 <code>@part</code> 分编映射。</span>
      </div>
      <div class="field">
        <label>新文件名（含扩展名，如 02-第二章-专注基石.md）</label>
        <input id="rnNewFileInp" class="input" type="text" value="${escapeHtml(oldFileName)}" />
      </div>
    `,
    `
      <button id="btnRnCancel" class="btn" type="button">取消</button>
      <button id="btnRnSubmit" class="btn btn-primary" type="button">确认重命名</button>
    `,
  );
  el('btnRnCancel').addEventListener('click', closeModal);
  el('btnRnSubmit').addEventListener('click', async () => {
    const newName = el<HTMLInputElement>('rnNewFileInp').value.trim();
    if (!newName || newName === oldFileName) {
      closeModal();
      return;
    }
    const btn = el<HTMLButtonElement>('btnRnSubmit');
    btn.disabled = true;
    try {
      const res = await app.callServerTool({
        name: 'rename_chapter_file',
        arguments: { project_dir: p.projectDir, old_file_name: oldFileName, new_file_name: newName },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
        state.project = sc.activeProject;
        actions.renderAll();
      }
      closeModal();
      showBanner(`已重命名：${oldFileName} → ${newName}`);
    } catch (err) {
      btn.disabled = false;
      showBanner(`重命名失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

/* ==================== Module J1: 全书全文极速检索 ==================== */
export function openGlobalSearchModal(p: ProjectOverview | null) {
  if (!p) {
    showBanner('请先加载书籍项目后再执行全文检索。');
    return;
  }
  const proj = p;
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  const closeAndReset = () => {
    dialog?.classList.remove('modal-wide');
    closeModal();
  };

  let query = '';
  let scope: 'all' | 'drafts' | 'briefs' | 'root' = 'all';
  let isRegex = false;
  let matches: TextSearchMatch[] = [];
  let searched = false;

  function renderSearch() {
    openModal(
      '全书全文极速检索 (Ctrl+K)',
      `
        <div class="project-bar" style="margin-bottom:10px;">
          <input id="gsQueryInp" class="input input-path" type="text" value="${escapeHtml(query)}" placeholder="输入关键词或正则表达式..." />
          <select id="gsScopeSel" class="select">
            <option value="all" ${scope === 'all' ? 'selected' : ''}>全部范围</option>
            <option value="drafts" ${scope === 'drafts' ? 'selected' : ''}>仅正文 drafts/</option>
            <option value="briefs" ${scope === 'briefs' ? 'selected' : ''}>仅简报 briefs/</option>
            <option value="root" ${scope === 'root' ? 'selected' : ''}>仅根目录文档</option>
          </select>
          <label class="check-inline"><input id="gsRegexChk" type="checkbox" ${isRegex ? 'checked' : ''} /> 正则</label>
          <button id="btnGsRun" class="btn btn-primary" type="button">搜索</button>
        </div>
        <div class="diff-list" style="max-height:48vh;">
          ${
            !searched
              ? '<div class="empty-state">输入关键词点击「搜索」，点击匹配行可直接在编辑器中跳行打开。</div>'
              : matches.length === 0
                ? '<div class="empty-state">未检索到匹配文本行。</div>'
                : matches
                    .map(
                      (m, idx) => `
                    <div class="diff-row" style="justify-content:space-between; align-items:center;">
                      <div style="flex:1; min-width:0;">
                        <div style="font-size:11.5px; font-weight:700;">${escapeHtml(m.file)} : 第 ${m.lineNo} 行</div>
                        <div style="font-size:12px; color:var(--ink-soft); margin-top:2px; word-break:break-all;">${escapeHtml(m.lineText)}</div>
                      </div>
                      <button class="btn" data-gs-open="${idx}" type="button" style="min-height:26px; padding:2px 10px; font-size:11px;">跳转编辑</button>
                    </div>
                  `,
                    )
                    .join('')
          }
        </div>
      `,
      `<button id="btnGsClose" class="btn" type="button">关闭</button>`,
    );

    el('btnGsClose').addEventListener('click', closeAndReset);
    const inp = el<HTMLInputElement>('gsQueryInp');
    inp.focus();
    inp.addEventListener('input', () => { query = inp.value; });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') el('btnGsRun').click();
    });
    el<HTMLSelectElement>('gsScopeSel').addEventListener('change', (e) => {
      scope = (e.target as HTMLSelectElement).value as typeof scope;
    });
    el<HTMLInputElement>('gsRegexChk').addEventListener('change', (e) => {
      isRegex = (e.target as HTMLInputElement).checked;
    });
    el('btnGsRun').addEventListener('click', async () => {
      if (!query.trim()) return;
      try {
        const res = await app.callServerTool({
          name: 'search_project_text',
          arguments: { project_dir: proj.projectDir, query, scope, is_regex: isRegex },
        });
        const sc = res.structuredContent as { matches?: TextSearchMatch[] } | undefined;
        matches = sc?.matches || [];
        searched = true;
        renderSearch();
      } catch (err) {
        showBanner(`检索失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
    document.querySelectorAll<HTMLButtonElement>('[data-gs-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = matches[Number(btn.dataset.gsOpen)];
        if (!m) return;
        dialog?.classList.remove('modal-wide');
        openInlineEditor(m.path, m.file, { lineNo: m.lineNo, note: `检索命中：${query}` });
      });
    });
  }
  renderSearch();
}

/* ==================== Module J2: STATUS.md 可视化状态更新 ==================== */
export function openStatusEditorModal(p: ProjectOverview) {
  const parsed = p.status.parsed;
  const stagePresets = [
    'Stage 0 选题立项',
    'Stage 1 书名命名',
    'Stage 2 目录与大纲',
    'Stage 3 样章试写与写作规范卡',
    'Stage 3.5 章节写作简报',
    'Stage 4 全稿写作',
    'Stage 5 审稿与去 AI 味',
    'Stage 6 五件套交付完成',
  ];
  const curStage = parsed.stage || '';

  openModal(
    '更新项目进展状态 (STATUS.md)',
    `
      <div class="field">
        <label>当前阶段</label>
        <select id="stStageSel" class="select" style="max-width:none;">
          ${stagePresets.map((s) => `<option value="${escapeHtml(s)}" ${curStage.includes(s.split(' ')[0]) ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
        </select>
      </div>
      <div class="field" style="margin-top:8px;">
        <label>已完成章节</label>
        <input id="stCompletedInp" class="input" type="text" value="${escapeHtml(parsed.completedChapters || `${p.stats.chapterCount} 章`)}" />
      </div>
      <div class="field" style="margin-top:8px;">
        <label>下一步行动</label>
        <input id="stNextInp" class="input" type="text" value="${escapeHtml(parsed.nextSteps || '')}" placeholder="例如：完成第4章去AI味润色与Stage 5审稿" />
      </div>
      <div class="field" style="margin-top:8px;">
        <label>阻塞问题</label>
        <input id="stBlockInp" class="input" type="text" value="${escapeHtml(parsed.blockers || '无')}" />
      </div>
      <div class="field" style="margin-top:8px;">
        <label>备注</label>
        <textarea id="stNotesInp" class="textarea-mini">${escapeHtml(parsed.notes || '')}</textarea>
      </div>
    `,
    `
      <button id="btnStCancel" class="btn" type="button">取消</button>
      <button id="btnStSave" class="btn btn-primary" type="button">写回 STATUS.md</button>
    `,
  );

  el('btnStCancel').addEventListener('click', closeModal);
  el('btnStSave').addEventListener('click', async () => {
    const btn = el<HTMLButtonElement>('btnStSave');
    btn.disabled = true;
    try {
      const res = await app.callServerTool({
        name: 'update_project_status',
        arguments: {
          project_dir: p.projectDir,
          stage: el<HTMLSelectElement>('stStageSel').value,
          completed_chapters: el<HTMLInputElement>('stCompletedInp').value,
          next_steps: el<HTMLInputElement>('stNextInp').value,
          blockers: el<HTMLInputElement>('stBlockInp').value,
          notes: el<HTMLTextAreaElement>('stNotesInp').value,
        },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
        state.project = sc.activeProject;
        actions.renderAll();
      }
      closeModal();
      showBanner('已同步更新项目 STATUS.md。');
    } catch (err) {
      btn.disabled = false;
      showBanner(`更新 STATUS.md 失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

export { formatBytes };
