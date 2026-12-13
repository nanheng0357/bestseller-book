import {
  bindChartTooltips,
  buildChapterBarsSvg,
  buildCumulativeCurveSvg,
  buildMaturityRadarSvg,
  buildSourcesDonutSvg,
  buildStageProgressRingSvg,
  buildWordlistAndRosterSvg,
} from '../charts.js';
import { openBookTargetsModal, openInlineEditor, openNewBookWizard } from '../modals.js';
import { openStatusEditorModal } from '../p4modals.js';
import { actions, el, escapeHtml, openFileInAuxPane, state } from '../state.js';
import { ARTIFACT_ITEMS, STAGES } from '../types.js';

export function renderOverviewTab() {
  const root = el('tab-overview');
  const p = state.project;
  if (!p) {
    root.innerHTML = `
      <div class="hero-banner">
        <div class="hero-left">
          <div class="hero-illus" aria-hidden="true">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#c86b42" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>
              <path d="M8 7h8"/><path d="M8 11h5"/>
            </svg>
          </div>
          <div class="hero-copy">
            <div class="hero-title">欢迎来到非虚构畅销书创作工坊</div>
            <div class="hero-sub">请在上方选择已有书籍项目目录，或点击左侧「+ 发起新书创作」开启 Stage 0 选题立项。</div>
          </div>
        </div>
        <div class="hero-right">
          <button id="btnHeroNewBook" class="btn btn-primary" type="button">+ 发起新书创作</button>
        </div>
      </div>
    `;
    const btnHeroNew = document.getElementById('btnHeroNewBook');
    if (btnHeroNew) btnHeroNew.addEventListener('click', openNewBookWizard);
    return;
  }

  const parsed = p.status.parsed;
  const statusFields = [
    ['当前阶段', parsed.stage || `Stage ${p.currentStageId}`],
    ['最后更新', parsed.updatedAt || '未记录'],
    ['已完成章节', parsed.completedChapters || '无'],
    ['待用户确认事项', parsed.pendingConfirmations || '无'],
    ['待返工事项', parsed.reworkItems || '无'],
    ['阻塞问题', parsed.blockers || '无'],
    ['下一步', parsed.nextSteps || '未记录'],
    ['备注', parsed.notes || '无'],
  ];

  const readyCount = ARTIFACT_ITEMS.filter((a) => p.artifacts[a.key]).length;
  const avgChars = p.stats.chapterCount > 0 ? Math.round(p.stats.totalChars / p.stats.chapterCount) : 0;
  const illustratedChapters = p.stats.illustratedChapters ?? p.chapters.filter((c) => (c.imageCount ?? 0) > 0).length;
  const briefCovered = p.stats.briefCoveredChapters ?? p.chapters.filter((c) => Boolean(c.briefPath)).length;

  const stageIdx = Math.max(0, STAGES.findIndex((s) => s.id === p.currentStageId));
  const stageObj = STAGES[stageIdx] || STAGES[0];
  const stageRatio = (stageIdx + 1) / STAGES.length;
  const artifactRatio = readyCount / ARTIFACT_ITEMS.length;
  const overallPct = Math.round((stageRatio * 0.5 + artifactRatio * 0.5) * 100);

  const wl = p.wordlists;
  const listBadges = [
    { label: 'terms.txt', ok: wl.terms.exists, text: wl.terms.exists ? `${wl.terms.count} 条` : '缺失' },
    { label: 'banned.txt', ok: wl.banned.exists, text: wl.banned.exists ? `${wl.banned.count} 条` : '缺失' },
    { label: 'ai_flavor.txt', ok: wl.aiFlavor.exists, text: wl.aiFlavor.exists ? `${wl.aiFlavor.count} 条` : '缺失' },
    { label: 'roster.txt', ok: wl.roster.exists, text: wl.roster.exists ? `${wl.roster.count} 条` : '缺失' },
    { label: 'required.txt', ok: wl.required.exists, text: wl.required.exists ? `${wl.required.count} 条` : '缺失' },
    { label: 'jargon.txt', ok: wl.jargon.exists, text: wl.jargon.exists ? `${wl.jargon.count} 条` : '未建' },
  ];

  root.innerHTML = `
    <div class="hero-banner">
      <div class="hero-left">
        <div class="hero-illus" aria-hidden="true">
          <svg width="52" height="52" viewBox="0 0 64 64" fill="none" style="filter:drop-shadow(0 6px 10px rgba(164,96,70,0.25));">
            <defs>
              <linearGradient id="heroBkCov" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#f79b73"/>
                <stop offset="100%" stop-color="#d86439"/>
              </linearGradient>
              <linearGradient id="heroBkPg" x1="16" y1="16" x2="48" y2="50" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#fffdf9"/>
                <stop offset="100%" stop-color="#f2e4d0"/>
              </linearGradient>
            </defs>
            <rect x="11" y="10" width="38" height="44" rx="9" fill="url(#heroBkCov)"/>
            <rect x="17" y="14" width="28" height="36" rx="5" fill="url(#heroBkPg)"/>
            <path d="M23 24h16M23 31h16M23 38h11" stroke="#d47644" stroke-width="2.8" stroke-linecap="round"/>
            <path d="M44 10v16l-3.5-2.5L37 26V10h7z" fill="#f5c352"/>
            <circle cx="49" cy="44" r="9" fill="#82b296" stroke="#fffdf9" stroke-width="2.2"/>
            <path d="M45.5 44l2.3 2.3 4.5-4.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <div class="hero-copy">
          <div class="hero-title">《${escapeHtml(p.projectName.replace(/^[《「]|[》」]$/g, ''))}》· ${escapeHtml(stageObj.code)} ${escapeHtml(stageObj.name)}</div>
          <div class="hero-sub">
            ${escapeHtml(parsed.nextSteps || stageObj.summary)}
          </div>
          <div class="controls" style="margin-top:4px;">
            <button id="btnHeroStageAction" class="btn btn-primary" type="button">查看当前阶段 (${escapeHtml(stageObj.code)})</button>
            ${
              p.status.exists
                ? `<button id="btnHeroStatus" class="btn" type="button">编辑 STATUS.md</button>`
                : ''
            }
          </div>
        </div>
      </div>
      <div class="hero-right">
        ${buildStageProgressRingSvg(overallPct, stageObj.code)}
        <div class="hero-plant" aria-hidden="true" title="创作状态常青">
          <svg width="56" height="66" viewBox="0 0 60 70" fill="none">
            <defs>
              <radialGradient id="clayPotG" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stop-color="#fff7ea"/>
                <stop offset="55%" stop-color="#f2d5ba"/>
                <stop offset="100%" stop-color="#d7ae8b"/>
              </radialGradient>
              <linearGradient id="leafL" x1="8" y1="18" x2="30" y2="40" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#96c48a"/>
                <stop offset="100%" stop-color="#5d8c57"/>
              </linearGradient>
              <linearGradient id="leafR" x1="30" y1="12" x2="52" y2="38" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#a6d198"/>
                <stop offset="100%" stop-color="#699962"/>
              </linearGradient>
              <linearGradient id="leafC" x1="26" y1="6" x2="35" y2="38" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#87b87d"/>
                <stop offset="100%" stop-color="#4e7c48"/>
              </linearGradient>
            </defs>
            <path d="M30 40 C26 26 14 19 9 23 C5 27 14 38 29 41 Z" fill="url(#leafL)"/>
            <path d="M30 40 C34 23 46 15 51 19 C55 23 45 36 31 41 Z" fill="url(#leafR)"/>
            <path d="M30 39 C27 21 28 7 32 7 C36 7 36 22 31 39 Z" fill="url(#leafC)"/>
            <path d="M29 40 C20 31 12 31 10 35 C9 39 18 42 29 42 Z" fill="#77a76e"/>
            <path d="M31 40 C40 31 48 31 50 35 C51 39 42 42 31 42 Z" fill="#81b177"/>
            <ellipse cx="30" cy="63" rx="14" ry="3.5" fill="rgba(130,82,58,0.22)"/>
            <path d="M16 40 C16 37 44 37 44 40 L43 56 C42.5 61 38 64 30 64 C22 64 17.5 61 17 56 Z" fill="url(#clayPotG)"/>
            <ellipse cx="30" cy="40" rx="14.5" ry="3.6" fill="#fbead6" stroke="#fff8ee" stroke-width="1"/>
          </svg>
        </div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-box kpi-sage">
        <div class="kpi-ico" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>
        </div>
        <div class="kpi-label">初稿 / 简报章节</div>
        <div class="kpi-val">${p.stats.chapterCount} <span style="font-size:13px; font-weight:600; color:var(--ink-soft);">/ ${p.stats.briefCount}</span></div>
        <div class="kpi-sub">简报关联 ${briefCovered} 章 · 均 ${avgChars.toLocaleString('zh-CN')} 字</div>
      </div>

      <div class="kpi-box kpi-peach">
        <div class="kpi-ico" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </div>
        <div class="kpi-label">全书累计字数</div>
        <div class="kpi-val">${p.stats.totalChars.toLocaleString('zh-CN')}</div>
        <div class="kpi-sub">${
          p.bookMeta?.targetTotalChars
            ? `目标 ${(p.bookMeta.targetTotalChars / 10000).toFixed(1)}w · 已达成 ${Math.round((p.stats.totalChars / p.bookMeta.targetTotalChars) * 100)}%`
            : `约 ${(p.stats.totalChars / 10000).toFixed(2)} 万字`
        }</div>
      </div>

      <div class="kpi-box kpi-butter">
        <div class="kpi-ico" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
        </div>
        <div class="kpi-label">正文配图 / 待核实</div>
        <div class="kpi-val">${illustratedChapters} <span style="font-size:13px; font-weight:600; color:var(--ink-soft);">章 / ${p.stats.todoChapters}</span></div>
        <div class="kpi-sub">图库 ${p.stats.figCount} 张 · ${p.stats.todoChapters > 0 ? '有章节含 [待核实]' : '正文无 [待核实]'}</div>
      </div>

      <div class="kpi-box kpi-sky">
        <div class="kpi-ico" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
        </div>
        <div class="kpi-label">产物完备度</div>
        <div class="kpi-val">${readyCount} <span style="font-size:13px; font-weight:600; color:var(--ink-soft);">/ ${ARTIFACT_ITEMS.length}</span></div>
        <div class="kpi-sub">${Math.round((readyCount / ARTIFACT_ITEMS.length) * 100)}% 已落盘</div>
      </div>
    </div>

    <div class="dash-grid">
      <div class="subcard">
        <div class="subcard-title">
          <span>${state.chartMode === 'bars' ? '分章字数分布（点击柱条打开文稿）' : '全书累计字数爬坡曲线'}</span>
          <div class="controls">
            <div class="seg-group">
              <button class="seg-btn ${state.chartMode === 'bars' ? 'active' : ''}" data-chart-mode="bars" type="button">分章体量</button>
              <button class="seg-btn ${state.chartMode === 'cumulative' ? 'active' : ''}" data-chart-mode="cumulative" type="button">累计爬坡</button>
            </div>
            <button id="btnBookTargets" class="btn" type="button" style="min-height:26px; padding:3px 9px; font-size:11px;">字数目标</button>
            <span class="badge">${p.chapters.length} 篇</span>
          </div>
        </div>
        ${state.chartMode === 'bars' ? buildChapterBarsSvg(p.chapters, p.bookMeta) : buildCumulativeCurveSvg(p.chapters)}
      </div>

      <div class="subcard">
        <div class="subcard-title">
          <span>项目成熟度五维雷达</span>
          <span class="badge badge-copper">综合 ${overallPct}%</span>
        </div>
        ${buildMaturityRadarSvg(p, readyCount)}
      </div>
    </div>

    <div class="two-col">
      <div class="subcard">
        <div class="subcard-title">
          <span>来源核实闭环 (sources.txt)</span>
          <span class="badge">${wl.sources.total} 条</span>
        </div>
        ${buildSourcesDonutSvg(wl.sources)}
      </div>

      <div class="subcard">
        <div class="subcard-title">
          <span>词表护城河与案例构成</span>
          <span class="badge badge-ok">${listBadges.filter((b) => b.ok).length} / 6 词表就绪</span>
        </div>
        ${buildWordlistAndRosterSvg(p)}
      </div>
    </div>

    <div class="subcard" style="margin-bottom: 14px;">
      <div class="subcard-title">
        <span>Stage 0–6 产物就绪矩阵</span>
        <span class="badge badge-ok">${readyCount} / ${ARTIFACT_ITEMS.length} 就绪</span>
      </div>
      <div class="artifact-grid">
        ${ARTIFACT_ITEMS.map((item) => {
          const ready = Boolean(p.artifacts[item.key]);
          return `<div class="artifact-pill ${ready ? 'ready' : ''}"><span>${escapeHtml(item.label)}</span><span>${ready ? '✓' : '·'}</span></div>`;
        }).join('')}
      </div>
    </div>

    <div class="subcard">
      <div class="subcard-title">
        <span>STATUS.md 状态摘要</span>
        <div class="controls">
          <button class="btn" id="btnEditStatusMeta" type="button">更新阶段/进展</button>
          ${
            p.status.exists
              ? `<button class="btn" id="btnOpenStatus" type="button">打开 STATUS.md</button>`
              : `<span class="badge badge-warn">项目根目录暂无 STATUS.md</span>`
          }
        </div>
      </div>

      <div class="status-list">
        ${statusFields
          .map(
            ([k, v]) => `
          <div class="status-item">
            <div class="status-key">${escapeHtml(k)}</div>
            <div class="status-val">${escapeHtml(v)}</div>
          </div>
        `,
          )
          .join('')}
      </div>

      <div class="chips">
        ${listBadges
          .map((b) => `<span class="badge ${b.ok ? 'badge-ok' : ''}">${escapeHtml(b.label)}：${escapeHtml(b.text)}</span>`)
          .join('')}
      </div>
    </div>
  `;

  if (p.status.exists) {
    el('btnOpenStatus').addEventListener('click', () => openFileInAuxPane(p.status.path));
    const btnHeroStatus = document.getElementById('btnHeroStatus');
    if (btnHeroStatus) btnHeroStatus.addEventListener('click', () => openInlineEditor(p.status.path, '项目状态 STATUS.md'));
  }

  el('btnHeroStageAction').addEventListener('click', () => {
    state.selectedStageId = p.currentStageId;
    actions.renderPipeline();
    el('pipeline').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  document.getElementById('btnEditStatusMeta')?.addEventListener('click', () => openStatusEditorModal(p));
  document.getElementById('btnBookTargets')?.addEventListener('click', () => openBookTargetsModal(p));

  root.querySelectorAll<HTMLButtonElement>('[data-chart-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.chartMode = (btn.dataset.chartMode as 'bars' | 'cumulative') || 'bars';
      renderOverviewTab();
    });
  });

  root.querySelectorAll<SVGElement>('[data-open-chapter]').forEach((rect) => {
    rect.addEventListener('click', () => {
      const idx = Number(rect.getAttribute('data-open-chapter'));
      const ch = p.chapters[idx];
      if (ch) openFileInAuxPane(ch.path);
    });
  });

  bindChartTooltips(root);
}

