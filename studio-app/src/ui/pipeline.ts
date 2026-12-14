import { getProjectPendingAlerts, openInlineEditor } from './modals.js';
import { evaluateStageGate } from './p6modals.js';
import { actions, app, el, escapeHtml, sendPromptToChat, showBanner, state } from './state.js';
import { STAGES } from './types.js';
import type { ProjectOverview } from './types.js';

export function renderPipeline() {
  const container = el('pipeline');
  const currentId = state.project?.currentStageId ?? '0';
  const currentIndex = STAGES.findIndex((s) => s.id === currentId);

  container.innerHTML = STAGES.map((stage, idx) => {
    let cls = 'stage-node';
    if (state.project) {
      if (idx < currentIndex) cls += ' done';
      else if (idx === currentIndex) cls += ' active';
    }
    if (state.selectedStageId === stage.id) cls += ' selected';
    return `
      <button class="${cls}" data-stage-id="${escapeHtml(stage.id)}" type="button">
        <div class="stage-top">
          <span class="stage-code">${escapeHtml(stage.code)}</span>
          <span class="stage-dot"></span>
        </div>
        <div class="stage-name">${escapeHtml(stage.name)}</div>
      </button>
    `;
  }).join('');

  container.querySelectorAll<HTMLButtonElement>('[data-stage-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.stageId || null;
      state.selectedStageId = state.selectedStageId === id ? null : id;
      renderPipeline();
      renderStageDetail();
    });
  });

  renderStageDetail();
}

export function renderStageDetail() {
  const box = el('stageDetail');
  if (!state.selectedStageId) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const st = STAGES.find((s) => s.id === state.selectedStageId);
  if (!st) {
    box.classList.add('hidden');
    return;
  }

  const stageFiles = state.project?.stageFiles?.[st.id] ?? [];
  const candidates = st.id === '1' ? state.project?.namingCandidates ?? [] : [];
  const gateEval = state.project ? evaluateStageGate(st.id, state.project) : null;

  box.classList.remove('hidden');
  box.innerHTML = `
    <div style="flex:1 1 280px; min-width:0;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:2px;">
        <strong>${escapeHtml(st.code)} · ${escapeHtml(st.name)}</strong>
        ${
          gateEval
            ? `<span class="badge ${gateEval.passed === gateEval.total ? 'badge-ok' : 'badge-copper'}">门禁达标 ${gateEval.passed} / ${gateEval.total}</span>`
            : ''
        }
      </div>
      <div style="font-size:12px; color:var(--ink-soft);">${escapeHtml(st.summary)}</div>
      <div style="font-size:11px; color:var(--copper); margin-top:3px; font-weight:500;">${escapeHtml(st.gate)}</div>
      ${
        gateEval
          ? `<div class="chips" style="margin-top:6px;">
              ${gateEval.items
                .map(
                  (gi) =>
                    `<span class="badge ${gi.ok ? 'badge-ok' : ''}">${gi.ok ? '✓' : '○'} ${escapeHtml(gi.label)}</span>`,
                )
                .join('')}
            </div>`
          : ''
      }
      ${
        stageFiles.length > 0
          ? `<div class="chips" style="margin-top:7px;">
              ${stageFiles
                .map(
                  (sf, idx) =>
                    `<button class="btn" data-stage-file-idx="${idx}" type="button" style="min-height:26px; padding:3px 9px;">
                      ${sf.exists ? '阅读/编辑' : '新建'}：${escapeHtml(sf.label)}
                    </button>`,
                )
                .join('')}
            </div>`
          : ''
      }
      ${
        candidates.length > 0
          ? `<div class="naming-grid">
              ${candidates
                .map(
                  (nc, idx) => `
                <div class="naming-card">
                  <strong style="font-size:12.5px;">《${escapeHtml(nc.title)}》</strong>
                  ${nc.subtitle ? `<div style="font-size:11px; color:var(--copper);">${escapeHtml(nc.subtitle)}</div>` : ''}
                  ${nc.sellingPoint ? `<div style="font-size:11px; color:var(--ink-soft);">${escapeHtml(nc.sellingPoint)}</div>` : ''}
                  <div style="margin-top:auto; padding-top:4px;">
                    <button class="btn btn-primary" data-pick-title-idx="${idx}" type="button" style="min-height:25px; padding:2px 10px; font-size:11px;">拍板选定为主书名</button>
                  </div>
                </div>
              `,
                )
                .join('')}
            </div>`
          : ''
      }
    </div>
    <div class="controls">
      ${
        state.project
          ? `<button id="btnConfirmGate" class="btn btn-primary" type="button">${st.id === '6' ? '确认交付阶段就绪' : '确认本阶段通过 → 下一阶段'}</button>
             ${state.canMessage ? '<button id="btnAskStage" class="btn" type="button">让 AI 推进/核对</button>' : ''}`
          : ''
      }
      <button id="btnCloseStage" class="btn" type="button">收起</button>
    </div>
  `;

  el('btnCloseStage').addEventListener('click', () => {
    state.selectedStageId = null;
    renderPipeline();
  });

  box.querySelectorAll<HTMLButtonElement>('[data-stage-file-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.stageFileIdx);
      const sf = stageFiles[idx];
      if (sf) openInlineEditor(sf.path, sf.label);
    });
  });

  box.querySelectorAll<HTMLButtonElement>('[data-pick-title-idx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!state.project) return;
      const cand = candidates[Number(btn.dataset.pickTitleIdx)];
      if (!cand) return;
      btn.disabled = true;
      btn.textContent = '写入中...';
      try {
        const res = await app.callServerTool({
          name: 'confirm_book_title',
          arguments: {
            project_dir: state.project.projectDir,
            title: cand.title,
            subtitle: cand.subtitle || undefined,
            advance_stage: true,
          },
        });
        const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
        if (sc?.activeProject) state.project = sc.activeProject;
        state.deliverForm.title = cand.title;
        state.deliverForm.subtitle = cand.subtitle || '';
        actions.renderAll();
        showBanner(`已拍板选定《${cand.title}》并同步至 STATUS.md 与交付参数。`);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '拍板选定为主书名';
        showBanner(`选定书名失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  });

  const btnAsk = document.getElementById('btnAskStage');
  if (btnAsk && state.project) {
    btnAsk.addEventListener('click', () => {
      sendPromptToChat(
        `请针对书籍项目 ${state.project!.projectDir}（${state.version.toUpperCase()}）检查或推进 ${st.code}（${st.name}）。`,
      );
    });
  }

  const btnGate = document.getElementById('btnConfirmGate') as HTMLButtonElement | null;
  if (btnGate && state.project) {
    btnGate.addEventListener('click', async () => {
      if (!state.project) return;
      btnGate.disabled = true;
      const origLabel = btnGate.textContent || '';
      btnGate.textContent = '更新 STATUS.md...';
      try {
        const res = await app.callServerTool({
          name: 'advance_stage_gate',
          arguments: {
            project_dir: state.project.projectDir,
            current_stage_id: st.id,
          },
        });
        const sc = res.structuredContent as
          | {
              gateResult?: { fromStage: string; toStage: string; stageLabel: string; alreadyFinal: boolean };
              activeProject?: ProjectOverview;
            }
          | undefined;
        if (sc?.activeProject) {
          state.project = sc.activeProject;
        }
        if (sc?.gateResult) {
          state.selectedStageId = sc.gateResult.toStage;
          showBanner(
            sc.gateResult.alreadyFinal
              ? `项目已处于 ${sc.gateResult.stageLabel}（最终阶段），已更新 STATUS.md。`
              : `门禁通过：Stage ${sc.gateResult.fromStage} → ${sc.gateResult.stageLabel}（已同步写入 STATUS.md）。`,
          );
        }
        actions.renderAll();
      } catch (err) {
        btnGate.disabled = false;
        btnGate.textContent = origLabel;
        showBanner(`推进阶段门禁失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }
}


export function renderTopState() {
  el('btnV1').classList.toggle('active', state.version === 'v1');
  el('btnV2').classList.toggle('active', state.version === 'v2');

  const btnNew = el<HTMLButtonElement>('btnNewBook');
  btnNew.disabled = false;
  btnNew.title = '在工作台内填写立项信息并初始化新书项目';

  const subtext = document.getElementById('sidebarSubtext');
  if (subtext) {
    subtext.textContent = state.project
      ? `${state.version.toUpperCase()} · ${state.project.stats.chapterCount} 章已写`
      : `非虚构写作台 (${state.version.toUpperCase()})`;
  }

  const badge = el('stageBadge');
  if (state.project) {
    badge.textContent = `${state.project.projectName} · Stage ${state.project.currentStageId}`;
    badge.className = 'badge badge-copper';
    el<HTMLInputElement>('projectPathInput').value = state.project.projectDir;
  } else {
    badge.textContent = '未加载项目';
    badge.className = 'badge';
    el<HTMLInputElement>('projectPathInput').value = '';
  }

  const bellDot = document.getElementById('alertBellCount');
  if (bellDot) {
    const alerts = getProjectPendingAlerts(state.project);
    bellDot.textContent = String(alerts.length);
    bellDot.classList.toggle('hidden', alerts.length === 0);
  }

  const select = el<HTMLSelectElement>('projectSelect');
  const options = ['<option value="">-- 选择已发现项目 --</option>'].concat(
    state.projects.map(
      (p) =>
        `<option value="${escapeHtml(p.path)}" ${state.project?.projectDir === p.path ? 'selected' : ''}>${escapeHtml(p.name)} (${p.draftCount}章)</option>`,
    ),
  );
  select.innerHTML = options.join('');
}

/* ==================== Tab 1: 概览与图表 ==================== */
