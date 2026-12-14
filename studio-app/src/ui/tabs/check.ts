import { bindChartTooltips, buildCvSparklineSvg, buildToneHeatmapSvg, buildToneTotalsSvg } from '../charts.js';
import { openInlineEditor } from '../modals.js';
import {
  openClaimsAndReportsModal,
  openHealthAuditModal,
  openReviewChecklistModal,
  REVIEW_CHECKLIST_ITEMS,
} from '../p4modals.js';
import { openStyleDiagnosticsModal } from '../p8modals.js';
import { actions, app, el, escapeHtml, sendPromptToChat, showBanner, state } from '../state.js';
import type { ProjectOverview, ProjectRegistries, ToneReportData } from '../types.js';

export function renderCheckTab() {
  const root = el('tab-check');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目再运行检查脚本。</div>`;
    return;
  }

  const r = state.checkResult;
  const activeTone: ToneReportData | null =
    r?.toneReport || p.toneSnapshots?.after || p.toneSnapshots?.before || null;
  const baselineTone: ToneReportData | null =
    !r?.toneReport && p.toneSnapshots?.before && p.toneSnapshots?.after ? p.toneSnapshots.before : null;
  const toneSourceLabel = r?.toneReport
    ? '本次实时检测 (--tone-json)'
    : p.toneSnapshots?.after
      ? p.toneSnapshots?.before
        ? '项目快照对比 (tone-before → tone-after)'
        : '项目快照 (tone-after.json)'
      : p.toneSnapshots?.before
        ? '项目快照 (tone-before.json)'
        : '';

  const counts = r?.categoryCounts;
  const highCount = r
    ? (counts
        ? counts.error + counts.ai_flavor + counts.hook + counts.term + counts.other
        : r.issues.filter((i) => i.category !== 'long_sentence').length)
    : 0;
  const filteredIssues = r
    ? r.issues.filter((i) => {
        if (state.issueFilter === 'all') return true;
        if (state.issueFilter === 'high') return i.category !== 'long_sentence';
        if (state.issueFilter === 'ERROR') return i.level === 'ERROR';
        return i.category === state.issueFilter;
      })
    : [];
  const effectiveFiltered =
    r && state.issueFilter === 'high' && filteredIssues.length === 0 && r.issues.length > 0
      ? r.issues
      : filteredIssues;
  const showingAllFallback =
    Boolean(r && state.issueFilter === 'high' && filteredIssues.length === 0 && r.issues.length > 0);

  const rcSaved = p.bookMeta?.reviewChecklist || {};
  const rcDone = REVIEW_CHECKLIST_ITEMS.filter((it) => Boolean(rcSaved[it.id])).length;

  root.innerHTML = `
    <div class="subcard" style="margin-bottom:14px;">
      <div class="subbar" style="margin-bottom:0;">
        <div class="controls">
          <button id="btnRunCheck" class="btn btn-primary" type="button" ${state.checking ? 'disabled' : ''}>
            ${state.checking ? '正在运行 check.py...' : `运行 ${state.version.toUpperCase()} 脚本审稿 (check.py)`}
          </button>
          <button id="btnReviewChecklist" class="btn" type="button">十二项审稿清单 (${rcDone}/12)</button>
          <button id="btnProjectAudit" class="btn" type="button">引文与结构体检</button>
          <button id="btnStyleDiagnostics" class="btn" type="button">跨章查重与口头禅</button>
          <button id="btnClaimsReports" class="btn" type="button">论点与报告</button>
          ${
            r?.toneReport
              ? `<button id="btnSaveToneBefore" class="btn" type="button" ${state.savingSnapshot ? 'disabled' : ''} title="将本次检测结果保存为去 AI 味润色前基线 (tone-before.json)">设为润色前基线</button>
                 <button id="btnSaveToneAfter" class="btn" type="button" ${state.savingSnapshot ? 'disabled' : ''} title="将本次检测结果保存为去 AI 味润色后快照 (tone-after.json)">保存润色后快照</button>`
              : ''
          }
          ${
            r
              ? `<span class="badge ${r.passed ? 'badge-ok' : 'badge-err'}">${r.passed ? '退出码 0 (无 ERROR)' : `退出码 ${r.exitCode}`}</span>
                 <button class="badge ${state.issueFilter === 'high' ? 'badge-copper' : ''}" data-filter-issue="high" style="cursor:pointer;">高优问题: ${highCount}</button>
                 <button class="badge badge-err" data-filter-issue="ERROR" style="cursor:pointer;">ERROR: ${r.errorCount}</button>
                 ${counts ? `<button class="badge ${state.issueFilter === 'ai_flavor' ? 'badge-copper' : 'badge-warn'}" data-filter-issue="ai_flavor" style="cursor:pointer;">AI味: ${counts.ai_flavor}</button>` : ''}
                 ${counts ? `<button class="badge ${state.issueFilter === 'hook' ? 'badge-copper' : ''}" data-filter-issue="hook" style="cursor:pointer;">钩子: ${counts.hook}</button>` : ''}
                 ${counts ? `<button class="badge ${state.issueFilter === 'term' ? 'badge-copper' : ''}" data-filter-issue="term" style="cursor:pointer;">术语/引用: ${counts.term}</button>` : ''}
                 ${counts ? `<button class="badge ${state.issueFilter === 'long_sentence' ? 'badge-copper' : ''}" data-filter-issue="long_sentence" style="cursor:pointer;">长句/修辞: ${counts.long_sentence}</button>` : `<button class="badge badge-warn" data-filter-issue="WARNING" style="cursor:pointer;">WARNING: ${r.warningCount}</button>`}
                 <button class="badge ${state.issueFilter === 'all' ? 'badge-copper' : ''}" data-filter-issue="all" style="cursor:pointer;">全部抽样 (${r.issues.length})</button>`
              : ''
          }
        </div>
        ${
          r && state.canMessage && (r.errorCount > 0 || r.warningCount > 0)
            ? `<button id="btnAskFix" class="btn" type="button">发送问题摘要给 AI 处理</button>`
            : ''
        }
      </div>
    </div>

    ${
      activeTone
        ? `
      <div class="two-col">
        <div class="subcard">
          <div class="subcard-title">
            <span>V2 结构级去 AI 味 6 维指标</span>
            <span class="badge badge-copper">${escapeHtml(toneSourceLabel)}</span>
          </div>
          ${buildToneTotalsSvg(activeTone, baselineTone)}
        </div>
        <div class="subcard">
          <div class="subcard-title">
            <span>阅读节奏曲线 (${state.toneMetricTab === 'cv' ? '句长 CV' : state.toneMetricTab === 'subhead' ? '小标题密度' : '破折号密度'})</span>
            <div class="seg-group">
              <button class="seg-btn ${state.toneMetricTab === 'cv' ? 'active' : ''}" data-tone-metric="cv" type="button">句长 CV</button>
              <button class="seg-btn ${state.toneMetricTab === 'subhead' ? 'active' : ''}" data-tone-metric="subhead" type="button">小标题</button>
              <button class="seg-btn ${state.toneMetricTab === 'dash' ? 'active' : ''}" data-tone-metric="dash" type="button">破折号</button>
            </div>
          </div>
          ${buildCvSparklineSvg(activeTone.files ?? [], state.toneMetricTab)}
        </div>
      </div>

      <div class="subcard" style="margin-bottom:14px;">
        <div class="subcard-title">
          <span>分章结构 AI 味热力矩阵（快速定位需精修章节）</span>
          <span class="badge">${activeTone.files?.length ?? 0} 章 × 6 指标</span>
        </div>
        ${buildToneHeatmapSvg(activeTone.files ?? [])}
      </div>
    `
        : ''
    }

    ${
      r
        ? `
      <div class="subcard">
        <div class="subcard-title">
          <span>审稿问题明细${showingAllFallback ? '（高优项为 0，已自动展示长句/风格抽样）' : ''}</span>
          <div class="controls">
            <button id="btnToggleIssueGroup" class="btn" type="button" style="min-height:24px; padding:2px 9px; font-size:11px;">${state.issueGroupByFile ? '切为扁平列表' : '按章节折叠汇总'}</button>
            <span class="badge">${effectiveFiltered.length} 条</span>
          </div>
        </div>
        <div class="issue-list" style="margin-top:0;">
          ${
            effectiveFiltered.length > 0
              ? (() => {
                  const renderIssueRow = (issue: typeof effectiveFiltered[number], origIdx: number) => {
                    const matchedChap = issue.fileName
                      ? p.chapters.find((c) => c.file === issue.fileName || c.file.endsWith(`/${issue.fileName}`))
                      : undefined;
                    const engMatch = issue.text.match(/疑似未转中文的英文"([^"]+)"/);
                    const engWord = engMatch ? engMatch[1] : '';
                    return `
                <div class="issue-row">
                  <span style="flex:1 1 auto; min-width:0;">${escapeHtml(issue.text)}</span>
                  <div class="controls" style="flex-shrink:0;">
                    ${
                      matchedChap
                        ? `<button class="btn" data-edit-issue-idx="${origIdx}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">
                            定位修改${issue.lineNo ? ` (L${issue.lineNo})` : ''}
                          </button>`
                        : ''
                    }
                    ${
                      engWord
                        ? `<button class="btn" data-whitelist-word="${escapeHtml(engWord)}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">
                            + 术语白名单
                          </button>`
                        : ''
                    }
                    <span class="badge ${issue.level === 'ERROR' ? 'badge-err' : 'badge-warn'}">${issue.level}</span>
                  </div>
                </div>
              `;
                  };
                  if (!state.issueGroupByFile) {
                    return effectiveFiltered.map((issue, idx) => renderIssueRow(issue, idx)).join('');
                  }
                  const groups = new Map<string, Array<{ issue: typeof effectiveFiltered[number]; idx: number }>>();
                  effectiveFiltered.forEach((issue, idx) => {
                    const gKey = issue.fileName || '全书级 / 登记簿提醒';
                    const arr = groups.get(gKey) ?? [];
                    arr.push({ issue, idx });
                    groups.set(gKey, arr);
                  });
                  return Array.from(groups.entries())
                    .map(([gName, items]) => {
                      const hasErrOrHigh = items.some((x) => x.issue.level === 'ERROR' || x.issue.category !== 'long_sentence');
                      return `
                        <details ${hasErrOrHigh ? 'open' : ''} class="subcard" style="padding:8px 12px; margin-bottom:6px;">
                          <summary style="cursor:pointer; display:flex; justify-content:space-between; align-items:center; font-weight:700; font-size:12px;">
                            <span>${escapeHtml(gName)}</span>
                            <span class="badge ${items.some((x) => x.issue.level === 'ERROR') ? 'badge-err' : 'badge-copper'}">${items.length} 条</span>
                          </summary>
                          <div style="margin-top:8px;">
                            ${items.map((x) => renderIssueRow(x.issue, x.idx)).join('')}
                          </div>
                        </details>
                      `;
                    })
                    .join('');
                })()
              : '<div class="empty-state" style="padding:14px;">当前筛选下暂无 ERROR 或 WARNING 条目。</div>'
          }
        </div>
        <details style="margin-top:10px;">
          <summary style="cursor:pointer; font-size:12px; color:var(--ink-soft);">查看脚本完整输出</summary>
          <pre class="pre-log">${escapeHtml((r.stdout || '') + (r.stderr ? '\n[STDERR]\n' + r.stderr : ''))}</pre>
        </details>
      </div>
    `
        : `<div class="subcard"><div class="empty-state" style="padding:18px;">点击上方按钮运行 <code>bin/check.py --dir drafts/</code>，查看实时缺陷明细与最新结构指标。</div></div>`
    }
  `;

  el('btnRunCheck').addEventListener('click', () => actions.runScriptCheck());
  const saveSnap = async (kind: 'before' | 'after') => {
    if (!r?.toneReport || state.savingSnapshot) return;
    state.savingSnapshot = true;
    renderCheckTab();
    try {
      const res = await app.callServerTool({
        name: 'save_tone_snapshot',
        arguments: {
          project_dir: p.projectDir,
          kind,
          report: r.toneReport,
        },
      });
      const sc = res.structuredContent as { toneSnapshots?: ProjectOverview['toneSnapshots'] } | undefined;
      if (sc?.toneSnapshots && state.project?.projectDir === p.projectDir) {
        state.project.toneSnapshots = sc.toneSnapshots;
      }
      showBanner(`已保存为 ${kind === 'before' ? '润色前基线 (tone-before.json)' : '润色后快照 (tone-after.json)'}`);
    } catch (err) {
      showBanner(`保存快照失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      state.savingSnapshot = false;
      actions.renderAll();
    }
  };
  document.getElementById('btnSaveToneBefore')?.addEventListener('click', () => saveSnap('before'));
  document.getElementById('btnSaveToneAfter')?.addEventListener('click', () => saveSnap('after'));
  document.getElementById('btnReviewChecklist')?.addEventListener('click', () => openReviewChecklistModal(p));
  document.getElementById('btnProjectAudit')?.addEventListener('click', () => openHealthAuditModal(p));
  document.getElementById('btnStyleDiagnostics')?.addEventListener('click', () => openStyleDiagnosticsModal(p));
  document.getElementById('btnClaimsReports')?.addEventListener('click', () => openClaimsAndReportsModal(p));

  root.querySelectorAll<HTMLButtonElement>('[data-edit-issue-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.editIssueIdx);
      const issue = effectiveFiltered[idx];
      if (!issue?.fileName) return;
      const chap = p.chapters.find((c) => c.file === issue.fileName || c.file.endsWith(`/${issue.fileName}`));
      if (chap) {
        openInlineEditor(chap.path, chap.title, { lineNo: issue.lineNo, note: issue.text });
      }
    });
  });

  document.getElementById('btnToggleIssueGroup')?.addEventListener('click', () => {
    state.issueGroupByFile = !state.issueGroupByFile;
    renderCheckTab();
  });

  root.querySelectorAll<HTMLButtonElement>('[data-whitelist-word]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const word = btn.dataset.whitelistWord || '';
      if (!word) return;
      btn.disabled = true;
      try {
        const res = await app.callServerTool({
          name: 'update_wordlist_entry',
          arguments: {
            project_dir: p.projectDir,
            kind: 'terms',
            action: 'add',
            col1: word,
            col2: '',
          },
        });
        const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
        if (sc?.registries) state.registries = sc.registries;
        showBanner(`已将「${word}」加入 terms.txt 术语表，可重新运行脚本审稿验证。`);
        btn.textContent = '已加白名单 ✓';
      } catch (err) {
        btn.disabled = false;
        showBanner(`加入术语表失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  });

  root.querySelectorAll<HTMLElement>('[data-filter-issue]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.issueFilter = (btn.dataset.filterIssue as typeof state.issueFilter) || 'high';
      renderCheckTab();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-tone-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.toneMetricTab = (btn.dataset.toneMetric as 'cv' | 'subhead' | 'dash') || 'cv';
      renderCheckTab();
    });
  });

  const btnAskFix = document.getElementById('btnAskFix');
  if (btnAskFix && r) {
    btnAskFix.addEventListener('click', () => {
      const highList = r.issues.filter((i) => i.category !== 'long_sentence');
      const targetSample = (highList.length > 0 ? highList : effectiveFiltered).slice(0, 15);
      const sample = targetSample.map((i) => `- ${i.text}`).join('\n');
      sendPromptToChat(
        `请根据 ${r.version.toUpperCase()} 的 check.py 审稿结果（ERROR ${r.errorCount} 条，高优项 ${highCount} 条，总 WARNING ${r.warningCount} 条），优先处理以下高优先级问题并修复项目 ${p.projectDir} 的 drafts/ 文稿：\n${sample}`,
      );
    });
  }

  bindChartTooltips(root);
}

/* ==================== Tab 4: 登记簿与词表管理 ==================== */
