import { renderInlineMarkdownPreview } from './editor.js';
import { getProjectPendingAlerts, openInlineEditor } from './modals.js';
import { evaluateStageGate } from './p6modals.js';
import { actions, app, el, escapeHtml, openFileInAuxPane, sendPromptToChat, showBanner, state } from './state.js';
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
      const nextId = state.selectedStageId === id ? null : id;
      state.selectedStageId = nextId;
      if (!nextId || (state.stagePreview && state.stagePreview.stageId !== nextId)) {
        state.stagePreview = null;
      }
      renderPipeline();
    });
  });

  renderStageDetail();
}

async function openStageArtifactPreview(stageId: string, filePath: string, label: string, existsHint: boolean) {
  if (!state.project) return;
  const prevSuggestion = state.stagePreview?.path === filePath ? state.stagePreview.suggestion : '';
  state.stagePreview = {
    stageId,
    path: filePath,
    label,
    exists: existsHint,
    loading: true,
    content: '',
    error: '',
    suggestion: prevSuggestion,
  };
  renderStageDetail();

  const projDir = state.project.projectDir;
  try {
    const res = await app.callServerTool({
      name: 'read_project_file',
      arguments: { project_dir: projDir, file_path: filePath },
    });
    if (state.project?.projectDir !== projDir || state.stagePreview?.path !== filePath) return;
    const sc = res.structuredContent as { exists: boolean; content: string } | undefined;
    state.stagePreview.loading = false;
    state.stagePreview.exists = Boolean(sc?.exists);
    state.stagePreview.content = sc?.content ?? '';
  } catch (err) {
    if (state.stagePreview?.path !== filePath) return;
    state.stagePreview.loading = false;
    state.stagePreview.error = err instanceof Error ? err.message : String(err);
  }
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

  const activePreview = state.stagePreview && state.stagePreview.stageId === st.id ? state.stagePreview : null;
  const curTheme = state.project?.bookMeta?.visualTheme || 'copper';
  const themeVarsMap: Record<string, string> = {
    copper: '--pv-accent:#A77638;--pv-line:#C6A67D;--pv-quote:#F9F6F1;--pv-warn:#FCF8F0;--pv-warn-tag:#9C3227;--pv-tbl:#F3ECE2;',
    business: '--pv-accent:#2F5D8A;--pv-line:#6F93B8;--pv-quote:#F2F6FA;--pv-warn:#F8F4F4;--pv-warn-tag:#9E3434;--pv-tbl:#E5ECF4;',
    warm: '--pv-accent:#A4713A;--pv-line:#CFA574;--pv-quote:#FAF5EC;--pv-warn:#FDF6EE;--pv-warn-tag:#B0563A;--pv-tbl:#F4EBDD;',
    magazine: '--pv-accent:#8A5A2B;--pv-line:#B03A2E;--pv-quote:#F9F4EE;--pv-warn:#FCF2F0;--pv-warn-tag:#B03A2E;--pv-tbl:#F2E9DF;',
  };
  const previewBaseName = activePreview ? activePreview.path.split(/[\\/]/).pop() || activePreview.path : '';
  const previewCharCount = activePreview ? activePreview.content.replace(/\s+/g, '').length : 0;

  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="stage-detail-head">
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
    </div>
    ${
      stageFiles.length > 0
        ? `<div class="chips">
            <span style="font-size:11.5px; color:var(--ink-soft); font-weight:700;">阶段产物：</span>
            ${stageFiles
              .map((sf, idx) => {
                const fn = sf.path.split(/[\\/]/).pop() || sf.path;
                const isOpen = activePreview?.path === sf.path;
                return `<button class="stage-file-link ${isOpen ? 'active' : ''}" data-stage-file-idx="${idx}" type="button" title="${escapeHtml(sf.path)}">
                  <span>${sf.exists ? '📄' : '📝'} ${escapeHtml(sf.label)}</span>
                  <span class="sf-name">${escapeHtml(fn)}</span>
                  <span class="badge ${sf.exists ? 'badge-ok' : ''}" style="padding:1px 6px; font-size:10px;">${isOpen ? '阅览中' : sf.exists ? '展开阅览' : '待生成'}</span>
                </button>`;
              })
              .join('')}
          </div>`
        : ''
    }
    ${
      activePreview
        ? `<div class="stage-artifact-panel">
            <div class="stage-artifact-toolbar">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-width:0;">
                <strong style="font-size:13px;">${escapeHtml(activePreview.label)}</strong>
                <button id="btnStageAuxOpen" class="stage-artifact-path-link" type="button" title="在侧边栏编辑器中打开原文件">${escapeHtml(previewBaseName)} ↗</button>
                ${activePreview.exists && !activePreview.loading ? `<span class="badge">${previewCharCount.toLocaleString('zh-CN')} 字</span>` : ''}
              </div>
              <div class="controls" style="gap:6px;">
                <button id="btnStageManualEdit" class="btn" type="button" style="min-height:26px; padding:2px 10px; font-size:11.5px;">手动编辑源码</button>
                <button id="btnStageReloadFile" class="btn" type="button" style="min-height:26px; padding:2px 10px; font-size:11.5px;">重读文件</button>
                <button id="btnStageClosePreview" class="btn" type="button" style="min-height:26px; padding:2px 10px; font-size:11.5px;">收起阅览</button>
              </div>
            </div>
            <div id="stagePreviewBody" class="stage-artifact-body ${activePreview.exists && /\.md$/i.test(activePreview.path) ? 'editor-preview' : ''}" style="${themeVarsMap[curTheme] || themeVarsMap.copper}">
              ${
                activePreview.loading
                  ? `<div class="empty-state" style="padding:16px;">正在读取 ${escapeHtml(previewBaseName)}...</div>`
                  : activePreview.error
                    ? `<div class="empty-state" style="padding:16px; color:var(--err);">读取失败：${escapeHtml(activePreview.error)}</div>`
                    : !activePreview.exists
                      ? `<div class="empty-state" style="padding:14px;">尚未生成 <code>${escapeHtml(previewBaseName)}</code>，可在下方填写生成/修改要求提交给 AI，或点击右上角「手动编辑源码」新建。</div>`
                      : /\.md$/i.test(activePreview.path)
                        ? renderInlineMarkdownPreview(activePreview.content)
                        : `<pre class="stage-raw-preview">${escapeHtml(activePreview.content)}</pre>`
              }
            </div>
            <div class="stage-feedback-box">
              <label for="stageSuggestionInput" style="font-size:12px; font-weight:700; color:var(--ink);">
                修改建议（提交后由 AI 直接按建议修改「${escapeHtml(previewBaseName)}」）
              </label>
              <textarea id="stageSuggestionInput" class="textarea-brief" style="min-height:72px;" placeholder="例如：把目标读者画像收窄到一线产品运营，补充 2 本近期竞品书差评拆解，语气更克制...">${escapeHtml(activePreview.suggestion)}</textarea>
              <div class="stage-feedback-actions">
                <span style="font-size:11px; color:var(--ink-soft);">AI 改完落盘后顶部会自动静默刷新，审阅无误后可点击上方「确认本阶段通过 → 下一阶段」。</span>
                <button id="btnSubmitStageFeedback" class="btn btn-primary" type="button">提交建议让 AI 修改</button>
              </div>
            </div>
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
  `;

  el('btnCloseStage').addEventListener('click', () => {
    state.selectedStageId = null;
    state.stagePreview = null;
    renderPipeline();
  });

  box.querySelectorAll<HTMLButtonElement>('[data-stage-file-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.stageFileIdx);
      const sf = stageFiles[idx];
      if (!sf) return;
      if (state.stagePreview?.stageId === st.id && state.stagePreview.path === sf.path) {
        state.stagePreview = null;
        renderStageDetail();
        return;
      }
      void openStageArtifactPreview(st.id, sf.path, sf.label, sf.exists);
    });
  });

  if (activePreview) {
    document.getElementById('btnStageAuxOpen')?.addEventListener('click', () => {
      void openFileInAuxPane(activePreview.path);
    });
    document.getElementById('btnStageManualEdit')?.addEventListener('click', () => {
      void openInlineEditor(activePreview.path, activePreview.label);
    });
    document.getElementById('btnStageReloadFile')?.addEventListener('click', () => {
      void openStageArtifactPreview(st.id, activePreview.path, activePreview.label, activePreview.exists);
    });
    document.getElementById('btnStageClosePreview')?.addEventListener('click', () => {
      state.stagePreview = null;
      renderStageDetail();
    });
    const sugInput = document.getElementById('stageSuggestionInput') as HTMLTextAreaElement | null;
    if (sugInput) {
      sugInput.addEventListener('input', () => {
        if (state.stagePreview && state.stagePreview.path === activePreview.path) {
          state.stagePreview.suggestion = sugInput.value;
        }
      });
    }
    document.getElementById('btnSubmitStageFeedback')?.addEventListener('click', async () => {
      if (!state.project) return;
      const suggestion = (sugInput?.value ?? activePreview.suggestion).trim();
      if (!suggestion) {
        showBanner('请先在修改建议框中填写具体修改意见。');
        sugInput?.focus();
        return;
      }
      const actionVerb = activePreview.exists ? '直接修订并写回' : '创建并生成';
      const prompt = [
        `请针对书籍项目 ${state.project.projectDir}（${state.version.toUpperCase()}）的 ${st.code}（${st.name}）产物文件「${activePreview.path}」，按以下修改建议${actionVerb}该文件：`,
        '',
        '【用户修改建议】',
        suggestion,
        '',
        '要求：直接更新上述文件并保持全书风格规范、术语口径与 Markdown 格式一致；完成后简要汇报主要改动点。',
      ].join('\n');
      await sendPromptToChat(prompt);
      if (state.canMessage && state.stagePreview && state.stagePreview.path === activePreview.path) {
        state.stagePreview.suggestion = '';
        if (sugInput) sugInput.value = '';
      }
    });
  }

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
          state.stagePreview = null;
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

  const autoBtn = document.getElementById('btnAutoRefresh');
  const autoText = document.getElementById('autoRefreshText');
  if (autoBtn) {
    autoBtn.classList.toggle('active', state.autoRefresh);
    autoBtn.setAttribute('aria-pressed', state.autoRefresh ? 'true' : 'false');
    autoBtn.title = state.autoRefresh
      ? `自动刷新已开启（每 5 秒及切回窗口静默同步${state.lastSyncedAt ? ` · 上次 ${state.lastSyncedAt}` : ''}）`
      : '自动刷新已暂停（点击开启）';
  }
  if (autoText) {
    autoText.textContent = state.autoRefresh ? '自动' : '已暂停';
  }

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
