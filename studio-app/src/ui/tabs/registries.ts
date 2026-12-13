import { openInlineEditor } from '../modals.js';
import { openGlobalReplaceModal } from '../p3modals.js';
import { openBatchImportWordlistModal, openCloneConfigModal } from '../p6modals.js';
import { openWordlistSandboxModal } from '../p7modals.js';
import { openEditRegistryRowModal } from '../p8modals.js';
import { actions, app, el, escapeHtml, openFileInAuxPane, sendPromptToChat, showBanner, state } from '../state.js';
import type { ProjectRegistries } from '../types.js';

export function renderRegistriesTab() {
  const root = el('tab-registries');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目。</div>`;
    return;
  }
  if (state.loadingRegistries && (!state.registries || state.registries.projectDir !== p.projectDir)) {
    root.innerHTML = `<div class="empty-state">正在读取登记簿与词表...</div>`;
    return;
  }
  if (!state.registries || state.registries.projectDir !== p.projectDir) {
    root.innerHTML = `<div class="empty-state">暂无登记簿数据。<button id="btnReloadReg" class="btn" type="button">立即读取</button></div>`;
    el('btnReloadReg').addEventListener('click', () => actions.fetchRegistries());
    return;
  }

  const reg = state.registries;
  const kind = state.regKind;
  const isSources = kind === 'sources';
  const isRoster = kind === 'roster';
  const isWordlist = !isSources && !isRoster;
  const query = state.regSearch.trim().toLowerCase();

  const terms = reg.terms ?? [];
  const banned = reg.banned ?? [];
  const required = reg.required ?? [];
  const aiFlavor = reg.aiFlavor ?? [];
  const jargon = reg.jargon ?? [];

  const statusOptions = isSources
    ? [
        { val: 'all', label: '全部状态' },
        { val: '已核实', label: '已核实' },
        { val: '待核实', label: '待核实' },
        { val: '无法核实', label: '无法核实' },
      ]
    : isRoster
      ? [
          { val: 'all', label: '全部状态' },
          { val: '公开案例', label: '公开案例' },
          { val: '已脱敏', label: '已脱敏' },
          { val: '虚构', label: '虚构(高风险)' },
        ]
      : [];

  const pendingSources = reg.sources.filter((s) => s.status.includes('待核实'));

  let summaryBarHtml = '';
  if (isSources && reg.sources.length > 0) {
    const total = reg.sources.length;
    const vCount = reg.sources.filter((s) => s.status.includes('已核实')).length;
    const pCount = reg.sources.filter((s) => s.status.includes('待核实')).length;
    const uCount = Math.max(0, total - vCount - pCount);
    summaryBarHtml = `
      <div class="stacked-bar" title="已核实 ${vCount} / 待核实 ${pCount} / 无法核实 ${uCount}">
        <div class="stacked-seg" style="width:${(vCount / total) * 100}%; background:var(--ok);"></div>
        <div class="stacked-seg" style="width:${(pCount / total) * 100}%; background:var(--warn);"></div>
        <div class="stacked-seg" style="width:${(uCount / total) * 100}%; background:var(--err);"></div>
      </div>
    `;
  } else if (isRoster && reg.roster.length > 0) {
    const total = reg.roster.length;
    const pubCount = reg.roster.filter((r) => r.status.includes('公开')).length;
    const maskCount = reg.roster.filter((r) => r.status.includes('脱敏')).length;
    const ficCount = reg.roster.filter((r) => r.status.includes('虚构')).length;
    summaryBarHtml = `
      <div class="stacked-bar" title="公开案例 ${pubCount} / 已脱敏 ${maskCount} / 虚构 ${ficCount}">
        <div class="stacked-seg" style="width:${(pubCount / total) * 100}%; background:var(--ok);"></div>
        <div class="stacked-seg" style="width:${(maskCount / total) * 100}%; background:var(--slate);"></div>
        <div class="stacked-seg" style="width:${(ficCount / total) * 100}%; background:var(--err);"></div>
      </div>
    `;
  }

  let tableHtml = '';
  if (isSources) {
    const filtered = reg.sources.filter((s) => {
      if (state.regStatusFilter !== 'all' && !s.status.includes(state.regStatusFilter)) return false;
      if (query && !`${s.id} ${s.claim} ${s.source} ${s.status}`.toLowerCase().includes(query)) return false;
      return true;
    });

    tableHtml =
      filtered.length > 0
        ? `
        <div class="table-wrap">
          <table class="reg-table">
            <thead>
              <tr><th>编号</th><th>事实陈述与引用位置</th><th>来源</th><th>状态</th><th style="width:70px;">操作</th></tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (s) => `
                  <tr>
                    <td><code>${escapeHtml(s.id)}</code></td>
                    <td>
                      <div>${escapeHtml(s.claim)}</div>
                      <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">
                        ${
                          (s.citedIn?.length || 0) > 0
                            ? s.citedIn!
                                .map(
                                  (bk) =>
                                    `<button class="btn" data-jump-cite-path="${escapeHtml(bk.path)}" data-jump-cite-line="${bk.lineNo}" data-jump-cite-file="${escapeHtml(bk.file)}" type="button" style="min-height:20px; padding:1px 6px; font-size:10.5px;">${escapeHtml(bk.file.replace(/\.(md|txt)$/i, ''))}×${bk.count}</button>`,
                                )
                                .join('')
                            : `<span class="badge" style="font-size:10.5px; opacity:0.75;">正文中未引用</span>`
                        }
                      </div>
                    </td>
                    <td>${escapeHtml(s.source)}</td>
                    <td>
                      <select class="select" data-source-status-idx="${s.lineNo}" style="padding:3px 6px; min-height:26px; font-size:11px;">
                        ${['已核实', '待核实', '无法核实']
                          .map((st) => `<option value="${st}" ${s.status === st ? 'selected' : ''}>${st}</option>`)
                          .join('')}
                      </select>
                    </td>
                    <td><button class="btn" data-edit-reg-row="sources" data-line-no="${s.lineNo}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">编辑</button></td>
                  </tr>
                `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
        : `<div class="empty-state">没有匹配的来源记录。</div>`;
  } else if (isRoster) {
    const filtered = reg.roster.filter((r) => {
      if (state.regStatusFilter !== 'all' && !r.status.includes(state.regStatusFilter)) return false;
      if (query && !`${r.name} ${r.firstChapter} ${r.status} ${r.note}`.toLowerCase().includes(query)) return false;
      return true;
    });

    tableHtml =
      filtered.length > 0
        ? `
        <div class="table-wrap">
          <table class="reg-table">
            <thead>
              <tr><th>人物 / 案例名</th><th>首次出现</th><th>脱敏状态</th><th>备注</th><th style="width:70px;">操作</th></tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (r) => `
                  <tr>
                    <td><strong>${escapeHtml(r.name)}</strong></td>
                    <td>${escapeHtml(r.firstChapter)}</td>
                    <td>
                      <select class="select" data-roster-status-idx="${r.lineNo}" style="padding:3px 6px; min-height:26px; font-size:11px;">
                        ${['公开案例', '已脱敏', '待核实']
                          .map((st) => `<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`)
                          .join('')}
                      </select>
                      ${r.status.includes('虚构') ? '<span class="badge badge-err">虚构禁止</span>' : ''}
                    </td>
                    <td>${escapeHtml(r.note)}</td>
                    <td><button class="btn" data-edit-reg-row="roster" data-line-no="${r.lineNo}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">编辑</button></td>
                  </tr>
                `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
        : `<div class="empty-state">没有匹配的人物或案例记录。</div>`;
  } else if (kind === 'terms') {
    const filtered = terms.filter((t) => !query || `${t.standard} ${t.aliases}`.toLowerCase().includes(query));
    tableHtml =
      filtered.length > 0
        ? `
        <div class="table-wrap">
          <table class="reg-table">
            <thead>
              <tr><th>标准术语</th><th>不统一别名（逗号分隔，check.py 自动纠偏）</th><th style="width:76px;">操作</th></tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (t) => `
                  <tr>
                    <td><strong>${escapeHtml(t.standard)}</strong></td>
                    <td>${t.aliases ? escapeHtml(t.aliases) : '<span style="color:var(--ink-muted)">仅标准词 / 英文白名单</span>'}</td>
                    <td><button class="btn" data-del-wl="${t.lineNo}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">删除</button></td>
                  </tr>
                `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
        : `<div class="empty-state">暂无 terms.txt 术语条目，可点击右上角「+ 新增记录」添加。</div>`;
  } else if (kind === 'banned' || kind === 'ai_flavor' || kind === 'jargon') {
    const list = kind === 'banned' ? banned : kind === 'ai_flavor' ? aiFlavor : jargon;
    const labelName = kind === 'banned' ? 'banned.txt 禁用词' : kind === 'ai_flavor' ? 'ai_flavor.txt AI 味表达' : 'jargon.txt 行业黑话';
    const colTitle = kind === 'banned' ? '禁用词 / 正则表达式' : kind === 'ai_flavor' ? 'AI 味禁用表达 / 正则' : '黑话或高密度术语 / 正则';
    const filtered = list.filter((b) => !query || b.pattern.toLowerCase().includes(query));
    tableHtml =
      filtered.length > 0
        ? `
        <div class="table-wrap">
          <table class="reg-table">
            <thead>
              <tr><th>${colTitle}</th><th style="width:90px;">类型</th><th style="width:76px;">操作</th></tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (b) => `
                  <tr>
                    <td><code>${escapeHtml(b.pattern)}</code></td>
                    <td><span class="badge ${b.isRegex ? 'badge-copper' : ''}">${b.isRegex ? '正则 re:' : '纯文本'}</span></td>
                    <td><button class="btn" data-del-wl="${b.lineNo}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">删除</button></td>
                  </tr>
                `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
        : `<div class="empty-state">暂无 ${labelName} 条目，可点击右上角「+ 新增记录」或「批量粘贴导入」添加。</div>`;
  } else {
    const filtered = required.filter((rq) => !query || `${rq.trigger} ${rq.items}`.toLowerCase().includes(query));
    tableHtml =
      filtered.length > 0
        ? `
        <div class="table-wrap">
          <table class="reg-table">
            <thead>
              <tr><th>触发词 / 正则</th><th>必备配套内容（逗号分隔）</th><th style="width:76px;">操作</th></tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (rq) => `
                  <tr>
                    <td><code>${escapeHtml(rq.trigger)}</code> ${rq.isRegex ? '<span class="badge badge-copper">re:</span>' : ''}</td>
                    <td>${escapeHtml(rq.items)}</td>
                    <td><button class="btn" data-del-wl="${rq.lineNo}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">删除</button></td>
                  </tr>
                `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
        : `<div class="empty-state">暂无 required.txt 必备内容条目。</div>`;
  }

  const kindFileName =
    kind === 'sources'
      ? 'sources.txt'
      : kind === 'roster'
        ? 'roster.txt'
        : kind === 'terms'
          ? 'terms.txt'
          : kind === 'banned'
            ? 'banned.txt'
            : kind === 'ai_flavor'
              ? 'ai_flavor.txt'
              : kind === 'jargon'
                ? 'jargon.txt'
                : 'required.txt';

  const isSimplePatternKind = kind === 'banned' || kind === 'ai_flavor' || kind === 'jargon';
  const addFormHtml = state.regAddOpen
    ? isWordlist
      ? `
      <div class="subcard" style="margin-bottom:10px;">
        <div class="form-grid" style="margin-bottom:8px;">
          <div class="field">
            <label>${
              kind === 'terms'
                ? '标准词 / 英文豁免词（必填）'
                : kind === 'banned'
                  ? '禁用词或正则表达式（必填）'
                  : kind === 'ai_flavor'
                    ? 'AI 味禁用表达或正则（必填）'
                    : kind === 'jargon'
                      ? '行业黑话或正则（必填）'
                      : '触发词或正则表达式（必填）'
            }</label>
            <input id="wlAddCol1" class="input" type="text" placeholder="${
              kind === 'terms'
                ? '例如：注意力残余 / HRV'
                : kind === 'banned'
                  ? '例如：内卷狂魔 / ^首先[，,]'
                  : kind === 'ai_flavor'
                    ? '例如：总的来说 / 综上所述'
                    : kind === 'jargon'
                      ? '例如：赋能 / 抓手 / 底层逻辑'
                      : '例如：冥想 / 呼吸训练'
            }" />
          </div>
          ${
            isSimplePatternKind
              ? `<div class="field" style="justify-content:flex-end;">
                  <label class="check-inline"><input id="wlAddRegex" type="checkbox" /> 作为 Python 正则表达式 (re:)</label>
                </div>`
              : `<div class="field">
                  <label>${kind === 'terms' ? '别名（逗号分隔，可留空）' : '必备提示词（逗号分隔，必填）'}</label>
                  <input id="wlAddCol2" class="input" type="text" placeholder="${kind === 'terms' ? '例如：注意力残留,注意残余' : '例如：禁忌提醒,适用人群'}" />
                </div>`
          }
          ${
            kind === 'required'
              ? `<div class="field" style="grid-column:1 / -1;">
                  <label class="check-inline"><input id="wlAddRegex" type="checkbox" /> 触发条件作为 Python 正则表达式 (re:)</label>
                </div>`
              : ''
          }
        </div>
        <div class="controls" style="justify-content:flex-end;">
          <button id="btnWlAddSubmit" class="btn btn-primary" type="button">保存至 ${kindFileName}</button>
        </div>
      </div>
    `
      : `
      <div class="subcard" style="margin-bottom:10px; border-color:var(--copper-ring);">
        <div class="form-grid" style="margin-bottom:8px;">
          <div class="field">
            <label>${isSources ? '编号（留空自动递增 S0xx）' : '人物 / 案例名（必填）'}</label>
            <input id="regAddCol1" class="input" type="text" placeholder="${isSources ? '自动分配' : '例如：罗伯特·比约克'}" />
          </div>
          <div class="field">
            <label>${isSources ? '事实陈述（必填）' : '首次出现章节'}</label>
            <input id="regAddCol2" class="input" type="text" placeholder="${isSources ? '一句话事实描述' : '例如：第1章'}" />
          </div>
          <div class="field">
            <label>${isSources ? '来源（书名/论文/年份）' : '脱敏状态'}</label>
            ${
              isSources
                ? `<input id="regAddCol3" class="input" type="text" placeholder="来源出处" />`
                : `<select id="regAddCol3" class="select" style="max-width:none;">
                    <option value="公开案例">公开案例</option>
                    <option value="已脱敏">已脱敏</option>
                  </select>`
            }
          </div>
          <div class="field">
            <label>${isSources ? '核实状态' : '备注说明'}</label>
            ${
              isSources
                ? `<select id="regAddCol4" class="select" style="max-width:none;">
                    <option value="已核实">已核实</option>
                    <option value="待核实" selected>待核实</option>
                    <option value="无法核实">无法核实</option>
                  </select>`
                : `<input id="regAddCol4" class="input" type="text" placeholder="公开人物/案例背景备注" />`
            }
          </div>
        </div>
        <div class="controls" style="justify-content:flex-end;">
          <button id="btnRegAddSubmit" class="btn btn-primary" type="button">保存至 ${kindFileName}</button>
        </div>
      </div>
    `
    : '';

  root.innerHTML = `
    <div class="subcard" style="margin-bottom:14px;">
      <div class="subbar" style="margin-bottom:8px;">
        <div class="controls">
          <div class="seg-group" style="flex-wrap:wrap;">
            <button class="seg-btn ${kind === 'sources' ? 'active' : ''}" data-reg-kind="sources" type="button">sources (${reg.sources.length})</button>
            <button class="seg-btn ${kind === 'roster' ? 'active' : ''}" data-reg-kind="roster" type="button">roster (${reg.roster.length})</button>
            <button class="seg-btn ${kind === 'terms' ? 'active' : ''}" data-reg-kind="terms" type="button">terms (${terms.length})</button>
            <button class="seg-btn ${kind === 'banned' ? 'active' : ''}" data-reg-kind="banned" type="button">banned (${banned.length})</button>
            <button class="seg-btn ${kind === 'ai_flavor' ? 'active' : ''}" data-reg-kind="ai_flavor" type="button">ai_flavor (${aiFlavor.length})</button>
            <button class="seg-btn ${kind === 'jargon' ? 'active' : ''}" data-reg-kind="jargon" type="button">jargon (${jargon.length})</button>
            <button class="seg-btn ${kind === 'required' ? 'active' : ''}" data-reg-kind="required" type="button">required (${required.length})</button>
          </div>
          ${
            statusOptions.length > 0
              ? `<select id="regStatusSelect" class="select">
                  ${statusOptions
                    .map(
                      (o) =>
                        `<option value="${escapeHtml(o.val)}" ${state.regStatusFilter === o.val ? 'selected' : ''}>${escapeHtml(o.label)}</option>`,
                    )
                    .join('')}
                </select>`
              : ''
          }
          <input id="regSearchInput" class="input" type="text" placeholder="搜索 ${kindFileName} 条目..." value="${escapeHtml(state.regSearch)}" />
        </div>
        <div class="controls">
          ${
            kind === 'terms'
              ? `<button id="btnTermsGlobalReplace" class="btn btn-primary" type="button">全书术语一键纠偏</button>`
              : ''
          }
          <button id="btnToggleAddReg" class="btn" type="button">${state.regAddOpen ? '收起新增' : '+ 新增记录'}</button>
          <button id="btnBatchImportReg" class="btn" type="button">批量粘贴导入</button>
          <button id="btnWordlistSandbox" class="btn" type="button">规则沙盒试跑</button>
          <button id="btnCloneRegConfig" class="btn" type="button">从其他书复用</button>
          <button id="btnOpenRegFile" class="btn" type="button">打开原文件</button>
          <button id="btnRefreshReg" class="btn" type="button">刷新</button>
          ${
            isSources && reg.sources.some((s) => (s.citedIn?.length || 0) === 0)
              ? `<button id="btnCleanUnusedSources" class="btn btn-danger-soft" type="button">清理未引用来源</button>`
              : ''
          }
          ${
            isSources && state.canMessage && pendingSources.length > 0
              ? `<button id="btnVerifyPending" class="btn btn-primary" type="button">让 AI 核实待确认条目 (${pendingSources.length})</button>`
              : ''
          }
        </div>
      </div>
      ${summaryBarHtml}
    </div>
    ${addFormHtml}
    ${tableHtml}
  `;

  el('btnToggleAddReg').addEventListener('click', () => {
    state.regAddOpen = !state.regAddOpen;
    renderRegistriesTab();
  });

  if (state.regAddOpen && !isWordlist) {
    el('btnRegAddSubmit').addEventListener('click', async () => {
      const col1 = el<HTMLInputElement>('regAddCol1').value.trim();
      const col2 = el<HTMLInputElement>('regAddCol2').value.trim();
      const col3 = (el('regAddCol3') as HTMLInputElement | HTMLSelectElement).value.trim();
      const col4 = (el('regAddCol4') as HTMLInputElement | HTMLSelectElement).value.trim();
      if ((isSources && !col2) || (!isSources && !col1)) {
        showBanner(isSources ? '请填写事实陈述后再保存。' : '请填写人物或案例名后再保存。');
        return;
      }
      try {
        const res = await app.callServerTool({
          name: 'update_registry_entry',
          arguments: {
            project_dir: reg.projectDir,
            kind: isSources ? 'sources' : 'roster',
            action: 'add',
            col1,
            col2,
            col3,
            col4,
          },
        });
        const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
        if (sc?.registries) state.registries = sc.registries;
        state.regAddOpen = false;
        showBanner(`已追加记录到 ${kindFileName}`);
        renderRegistriesTab();
      } catch (err) {
        showBanner(`新增失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  if (state.regAddOpen && isWordlist) {
    el('btnWlAddSubmit').addEventListener('click', async () => {
      const col1 = el<HTMLInputElement>('wlAddCol1').value.trim();
      const col2El = document.getElementById('wlAddCol2') as HTMLInputElement | null;
      const col2 = col2El ? col2El.value.trim() : '';
      const regexEl = document.getElementById('wlAddRegex') as HTMLInputElement | null;
      const isRegex = Boolean(regexEl?.checked);
      if (!col1) {
        showBanner('请填写主词条后再保存。');
        return;
      }
      if (kind === 'required' && !col2) {
        showBanner('请填写必备提示词后再保存。');
        return;
      }
      try {
        const res = await app.callServerTool({
          name: 'update_wordlist_entry',
          arguments: {
            project_dir: reg.projectDir,
            kind,
            action: 'add',
            col1,
            col2,
            is_regex: isRegex,
          },
        });
        const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
        if (sc?.registries) state.registries = sc.registries;
        state.regAddOpen = false;
        showBanner(`已保存记录到 ${kindFileName}`);
        renderRegistriesTab();
      } catch (err) {
        showBanner(`新增失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  root.querySelectorAll<HTMLButtonElement>('[data-del-wl]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isWordlist) return;
      const lineNo = Number(btn.dataset.delWl);
      btn.disabled = true;
      try {
        const res = await app.callServerTool({
          name: 'update_wordlist_entry',
          arguments: {
            project_dir: reg.projectDir,
            kind,
            action: 'delete',
            line_no: lineNo,
          },
        });
        const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
        if (sc?.registries) state.registries = sc.registries;
        showBanner(`已从 ${kindFileName} 移除该条记录`);
        renderRegistriesTab();
      } catch (err) {
        btn.disabled = false;
        showBanner(`删除失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  });

  root.querySelectorAll<HTMLSelectElement>('[data-source-status-idx]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const lineNo = Number(sel.dataset.sourceStatusIdx);
      const entry = reg.sources.find((s) => s.lineNo === lineNo);
      if (!entry) return;
      try {
        const res = await app.callServerTool({
          name: 'update_registry_entry',
          arguments: {
            project_dir: reg.projectDir,
            kind: 'sources',
            action: 'update',
            line_no: lineNo,
            col1: entry.id,
            col2: entry.claim,
            col3: entry.source,
            col4: sel.value,
          },
        });
        const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
        if (sc?.registries) state.registries = sc.registries;
        showBanner(`已更新 ${entry.id} 状态为「${sel.value}」`);
        renderRegistriesTab();
      } catch (err) {
        showBanner(`更新状态失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  });

  root.querySelectorAll<HTMLSelectElement>('[data-roster-status-idx]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const lineNo = Number(sel.dataset.rosterStatusIdx);
      const entry = reg.roster.find((r) => r.lineNo === lineNo);
      if (!entry) return;
      try {
        const res = await app.callServerTool({
          name: 'update_registry_entry',
          arguments: {
            project_dir: reg.projectDir,
            kind: 'roster',
            action: 'update',
            line_no: lineNo,
            col1: entry.name,
            col2: entry.firstChapter,
            col3: sel.value,
            col4: entry.note,
          },
        });
        const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
        if (sc?.registries) state.registries = sc.registries;
        showBanner(`已更新「${entry.name}」状态为「${sel.value}」`);
        renderRegistriesTab();
      } catch (err) {
        showBanner(`更新状态失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-reg-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.regKind = btn.dataset.regKind as 'sources' | 'roster' | 'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon';
      state.regStatusFilter = 'all';
      state.regAddOpen = false;
      renderRegistriesTab();
    });
  });
  document.getElementById('regStatusSelect')?.addEventListener('change', (e) => {
    state.regStatusFilter = (e.target as HTMLSelectElement).value;
    renderRegistriesTab();
  });
  el<HTMLInputElement>('regSearchInput').addEventListener('input', (e) => {
    state.regSearch = (e.target as HTMLInputElement).value;
    renderRegistriesTab();
    const inp = document.getElementById('regSearchInput') as HTMLInputElement | null;
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  });
  el('btnOpenRegFile').addEventListener('click', () => {
    const targetPath =
      kind === 'sources'
        ? reg.sourcesPath
        : kind === 'roster'
          ? reg.rosterPath
          : kind === 'terms'
            ? reg.termsPath || `${reg.projectDir}/terms.txt`
            : kind === 'banned'
              ? reg.bannedPath || `${reg.projectDir}/banned.txt`
              : kind === 'ai_flavor'
                ? reg.aiFlavorPath || `${reg.projectDir}/ai_flavor.txt`
                : kind === 'jargon'
                  ? reg.jargonPath || `${reg.projectDir}/jargon.txt`
                  : reg.requiredPath || `${reg.projectDir}/required.txt`;
    openFileInAuxPane(targetPath);
  });
  el('btnRefreshReg').addEventListener('click', () => actions.fetchRegistries());
  document.getElementById('btnBatchImportReg')?.addEventListener('click', () => {
    openBatchImportWordlistModal(reg.projectDir, kind);
  });
  document.getElementById('btnWordlistSandbox')?.addEventListener('click', () => {
    openWordlistSandboxModal(reg.projectDir);
  });

  root.querySelectorAll<HTMLButtonElement>('[data-jump-cite-path]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pth = btn.dataset.jumpCitePath;
      const lineNo = Number(btn.dataset.jumpCiteLine) || 1;
      const file = btn.dataset.jumpCiteFile || '';
      if (pth) openInlineEditor(pth, file, { lineNo, note: '来源反向索引定位' });
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-edit-reg-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.editRegRow as 'sources' | 'roster';
      const ln = Number(btn.dataset.lineNo);
      const entry = k === 'sources' ? reg.sources.find((x) => x.lineNo === ln) : reg.roster.find((x) => x.lineNo === ln);
      if (entry) openEditRegistryRowModal(reg.projectDir, k, entry);
    });
  });

  document.getElementById('btnCleanUnusedSources')?.addEventListener('click', async () => {
    const unusedCount = reg.sources.filter((s) => (s.citedIn?.length || 0) === 0).length;
    if (!window.confirm(`确认从 sources.txt 清理 ${unusedCount} 条在 drafts/ 正文中未被引用的来源吗？`)) return;
    try {
      const res = await app.callServerTool({
        name: 'update_registry_entry',
        arguments: { project_dir: reg.projectDir, kind: 'sources', action: 'clean_unused' },
      });
      const sc = res.structuredContent as { registries?: ProjectRegistries; removed?: { removedCount: number } } | undefined;
      if (sc?.registries) state.registries = sc.registries;
      showBanner(`已安全清理 ${sc?.removed?.removedCount ?? 0} 条未引用来源`);
      actions.renderAll();
    } catch (err) {
      showBanner(`清理失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
  document.getElementById('btnCloneRegConfig')?.addEventListener('click', () => {
    openCloneConfigModal(p);
  });
  document.getElementById('btnTermsGlobalReplace')?.addEventListener('click', () => {
    openGlobalReplaceModal(reg.projectDir, 'terms');
  });

  const btnVerify = document.getElementById('btnVerifyPending');
  if (btnVerify) {
    btnVerify.addEventListener('click', () => {
      const sample = pendingSources
        .slice(0, 10)
        .map((s) => `- ${s.id}: ${s.claim} (来源: ${s.source || '空'})`)
        .join('\n');
      sendPromptToChat(`请核对项目 ${reg.projectDir} 中 sources.txt 的待核实条目并更新状态：\n${sample}`);
    });
  }
}

/* ==================== Tab 5: 封面与插图设计工作台 ==================== */
