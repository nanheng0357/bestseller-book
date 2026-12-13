import { closeModal, openInlineEditor, openModal } from './modals.js';
import { actions, app, el, escapeHtml, formatBytes, openFileInAuxPane, showBanner, state } from './state.js';
import type {
  DerivativeAssetsResult,
  ProjectOverview,
  ProjectRegistries,
  RosterEntry,
  SourceEntry,
  StyleDiagnosticsResult,
} from './types.js';

/* ==================== Module Z1: 电子书离线质检弹窗 ==================== */

export async function openEbookVerifyModal(projectDir: string, filePath: string, label: string) {
  openModal(
    `电子书质量验收 · ${label}`,
    `<div class="empty-state">正在运行 verify_ebooks.py 检查章节对齐、离线资源与引用标签残留...</div>`,
    `<button id="btnEbClose" class="btn" type="button">关闭</button>`,
  );
  el('btnEbClose').addEventListener('click', closeModal);

  try {
    const res = await app.callServerTool({
      name: 'verify_ebook_deliverable',
      arguments: { project_dir: projectDir, file_path: filePath, expect_stripped: state.deliverForm.stripCites },
    });
    const sc = res.structuredContent as {
      ebookInfo?: {
        kind: string;
        ok: boolean;
        fileName: string;
        sizeBytes: number;
        chapterCount: number;
        expectedChapters: number | null;
        mediaCount?: number;
        preset?: string;
        citeLeaks: string[];
        errors: string[];
        warnings: string[];
      };
    } | undefined;
    const eb = sc?.ebookInfo;
    if (!eb) throw new Error('未能解析电子书质检结果');

    openModal(
      `电子书质量验收 · ${eb.fileName}`,
      `
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
          <span class="badge ${eb.ok ? 'badge-ok' : 'badge-err'}">${eb.ok ? '验收通过' : '验收存在错误'}</span>
          <span class="badge">${formatBytes(eb.sizeBytes)}</span>
          <span class="badge">章节数 ${eb.chapterCount}${eb.expectedChapters !== null ? ` / 预期 ${eb.expectedChapters}` : ''}</span>
          ${eb.mediaCount !== undefined ? `<span class="badge">内嵌图片 ${eb.mediaCount}</span>` : ''}
          ${eb.preset ? `<span class="badge badge-copper">预设 ${escapeHtml(eb.preset)}</span>` : ''}
        </div>
        ${
          eb.errors.length > 0
            ? `<div class="subcard" style="margin-bottom:10px; border-color:rgba(204,72,60,0.4);">
                <strong style="color:var(--err);">错误项 (${eb.errors.length})</strong>
                <ul style="margin:6px 0 0 18px; font-size:12.5px;">${eb.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>
              </div>`
            : `<div class="preflight-row is-pass" style="margin-bottom:8px;"><div><strong>结构与引用标签检查</strong><div style="font-size:12px; color:var(--ink-soft);">章节数量对齐，离线包完整性校验通过且无 【Sxxx】 引用残留。</div></div><span class="badge badge-ok">干净</span></div>`
        }
        ${
          eb.warnings.length > 0
            ? `<div class="subcard" style="border-color:rgba(212,134,34,0.4);">
                <strong style="color:var(--warn);">提示 (${eb.warnings.length})</strong>
                <ul style="margin:6px 0 0 18px; font-size:12.5px;">${eb.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
      `,
      `<button id="btnEbClose" class="btn btn-primary" type="button">关闭</button>`,
    );
    el('btnEbClose').addEventListener('click', closeModal);
  } catch (err) {
    openModal(
      `电子书质量验收失败 · ${label}`,
      `<div class="empty-state" style="color:var(--err);">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`,
      `<button id="btnEbClose" class="btn" type="button">关闭</button>`,
    );
    el('btnEbClose').addEventListener('click', closeModal);
  }
}

/* ==================== Module Z2: 跨章查重与口头禅透视弹窗 ==================== */

export async function openStyleDiagnosticsModal(p: ProjectOverview) {
  openModal(
    '跨章重复段落查重与口头禅透视',
    `<div class="empty-state">正在扫描全文 ${p.stats.chapterCount} 个章节的段落相似指纹与高频口头禅...</div>`,
    `<button id="btnDiagClose" class="btn" type="button">关闭</button>`,
  );
  el('btnDiagClose').addEventListener('click', closeModal);

  try {
    const res = await app.callServerTool({
      name: 'analyze_style_diagnostics',
      arguments: { project_dir: p.projectDir },
    });
    const sc = res.structuredContent as { diagnostics?: StyleDiagnosticsResult } | undefined;
    const d = sc?.diagnostics;
    if (!d) throw new Error('未返回诊断结果');

    let tab: 'dup' | 'phrases' = 'dup';
    const render = () => {
      const contentHtml =
        tab === 'dup'
          ? d.duplicatePairs.length > 0
            ? `<div class="preflight-list" style="max-height:360px; overflow:auto;">
                ${d.duplicatePairs
                  .map(
                    (pair, idx) => `
                    <div class="subcard" style="padding:10px 12px;">
                      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <div>
                          <span class="badge ${pair.similarity >= 0.75 ? 'badge-err' : 'badge-warn'}">相似度 ${Math.round(pair.similarity * 100)}%</span>
                          <span class="badge">${pair.sameFile ? '同章重复' : '跨章重复'}</span>
                        </div>
                        <div class="controls">
                          <button class="btn" data-diag-ed-a="${idx}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">改 A (${escapeHtml(pair.fileA)}:${pair.lineA})</button>
                          <button class="btn" data-diag-ed-b="${idx}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">改 B (${escapeHtml(pair.fileB)}:${pair.lineB})</button>
                        </div>
                      </div>
                      <div style="font-size:12px; color:var(--ink-soft); margin-bottom:3px;"><strong>A：</strong>${escapeHtml(pair.snippetA)}</div>
                      <div style="font-size:12px; color:var(--ink-soft);"><strong>B：</strong>${escapeHtml(pair.snippetB)}</div>
                    </div>
                  `,
                  )
                  .join('')}
              </div>`
            : `<div class="preflight-row is-pass"><div>全文扫描 ${d.totalParagraphs} 个长段落，未发现高度重复段落对！</div><span class="badge badge-ok">良好</span></div>`
          : d.topPhrases.length > 0
            ? `<div class="table-wrap" style="max-height:360px; overflow:auto;">
                <table class="reg-table">
                  <thead><tr><th>高频过渡/套话</th><th>出现次数</th><th>涉及章数</th><th>样本片段</th><th style="width:150px;">入库操作</th></tr></thead>
                  <tbody>
                    ${d.topPhrases
                      .map(
                        (ph, idx) => `
                        <tr>
                          <td><strong>${escapeHtml(ph.phrase)}</strong></td>
                          <td>${ph.count} 次</td>
                          <td>${ph.chaptersCount} 章</td>
                          <td style="font-size:11.5px; color:var(--ink-soft);">${escapeHtml(ph.samples[0] || '')}</td>
                          <td>
                            ${
                              ph.inWordlist
                                ? `<span class="badge badge-ok">已在词库</span>`
                                : `<button class="btn" data-add-aiflavor="${idx}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">+ AI味词表</button>`
                            }
                          </td>
                        </tr>
                      `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : `<div class="empty-state">暂未检测到高频套话或过渡口头禅。</div>`;

      el('modalBody').innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <div class="seg-group">
            <button class="seg-btn ${tab === 'dup' ? 'active' : ''}" data-diag-tab="dup" type="button">重复段落对 (${d.duplicatePairs.length})</button>
            <button class="seg-btn ${tab === 'phrases' ? 'active' : ''}" data-diag-tab="phrases" type="button">高频口头禅 Top ${d.topPhrases.length}</button>
          </div>
          <span class="badge">共分析 ${d.totalParagraphs} 段有效正文</span>
        </div>
        ${contentHtml}
      `;

      el('modalBody').querySelectorAll<HTMLButtonElement>('[data-diag-tab]').forEach((b) => {
        b.addEventListener('click', () => {
          tab = b.dataset.diagTab as 'dup' | 'phrases';
          render();
        });
      });

      el('modalBody').querySelectorAll<HTMLButtonElement>('[data-diag-ed-a]').forEach((b) => {
        b.addEventListener('click', () => {
          const item = d.duplicatePairs[Number(b.dataset.diagEdA)];
          if (item) openInlineEditor(item.pathA, item.fileA, { lineNo: item.lineA, note: `疑似与 ${item.fileB}:${item.lineB} 重复` });
        });
      });
      el('modalBody').querySelectorAll<HTMLButtonElement>('[data-diag-ed-b]').forEach((b) => {
        b.addEventListener('click', () => {
          const item = d.duplicatePairs[Number(b.dataset.diagEdB)];
          if (item) openInlineEditor(item.pathB, item.fileB, { lineNo: item.lineB, note: `疑似与 ${item.fileA}:${item.lineA} 重复` });
        });
      });
      el('modalBody').querySelectorAll<HTMLButtonElement>('[data-add-aiflavor]').forEach((b) => {
        b.addEventListener('click', async () => {
          const item = d.topPhrases[Number(b.dataset.addAiflavor)];
          if (!item) return;
          b.disabled = true;
          try {
            const addRes = await app.callServerTool({
              name: 'update_wordlist_entry',
              arguments: { project_dir: p.projectDir, kind: 'ai_flavor', action: 'add', col1: item.phrase },
            });
            const addSc = addRes.structuredContent as { registries?: ProjectRegistries } | undefined;
            if (addSc?.registries) state.registries = addSc.registries;
            item.inWordlist = true;
            showBanner(`已将「${item.phrase}」加入 ai_flavor.txt`);
            render();
          } catch (err) {
            b.disabled = false;
            showBanner(`添加失败：${err instanceof Error ? err.message : String(err)}`);
          }
        });
      });
    };

    openModal(
      '跨章重复段落查重与口头禅透视',
      '<div></div>',
      `<button id="btnDiagRerun" class="btn" type="button">重新诊断</button><button id="btnDiagClose" class="btn btn-primary" type="button">关闭</button>`,
    );
    render();
    el('btnDiagClose').addEventListener('click', closeModal);
    el('btnDiagRerun').addEventListener('click', () => openStyleDiagnosticsModal(p));
  } catch (err) {
    openModal(
      '跨章查重诊断失败',
      `<div class="empty-state" style="color:var(--err);">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`,
      `<button id="btnDiagClose" class="btn" type="button">关闭</button>`,
    );
    el('btnDiagClose').addEventListener('click', closeModal);
  }
}

/* ==================== Module Z3: sources / roster 单行编辑与删除 ==================== */

export function openEditRegistryRowModal(
  projectDir: string,
  kind: 'sources' | 'roster',
  entry: SourceEntry | RosterEntry,
) {
  const isSrc = kind === 'sources';
  const s = entry as SourceEntry;
  const r = entry as RosterEntry;

  openModal(
    `编辑 ${isSrc ? `sources.txt (${s.id})` : `roster.txt (${r.name})`}`,
    `
      <div class="form-grid">
        <div class="field">
          <label>${isSrc ? '编号' : '人物 / 案例名'}</label>
          <input id="editRegC1" class="input" type="text" value="${escapeHtml(isSrc ? s.id : r.name)}" />
        </div>
        <div class="field">
          <label>${isSrc ? '事实陈述' : '首次出现章节'}</label>
          <input id="editRegC2" class="input" type="text" value="${escapeHtml(isSrc ? s.claim : r.firstChapter)}" />
        </div>
        <div class="field">
          <label>${isSrc ? '来源出处' : '脱敏状态'}</label>
          ${
            isSrc
              ? `<input id="editRegC3" class="input" type="text" value="${escapeHtml(s.source)}" />`
              : `<select id="editRegC3" class="select" style="max-width:none;">
                  ${['公开案例', '已脱敏', '待核实'].map((opt) => `<option value="${opt}" ${r.status === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>`
          }
        </div>
        <div class="field">
          <label>${isSrc ? '核实状态' : '背景备注'}</label>
          ${
            isSrc
              ? `<select id="editRegC4" class="select" style="max-width:none;">
                  ${['已核实', '待核实', '无法核实'].map((opt) => `<option value="${opt}" ${s.status === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>`
              : `<input id="editRegC4" class="input" type="text" value="${escapeHtml(r.note)}" />`
          }
        </div>
      </div>
    `,
    `
      <button id="btnEditRegDel" class="btn btn-danger-soft" type="button">删除本条</button>
      <button id="btnEditRegCancel" class="btn" type="button">取消</button>
      <button id="btnEditRegSave" class="btn btn-primary" type="button">保存修改</button>
    `,
  );

  el('btnEditRegCancel').addEventListener('click', closeModal);
  el('btnEditRegSave').addEventListener('click', async () => {
    try {
      const res = await app.callServerTool({
        name: 'update_registry_entry',
        arguments: {
          project_dir: projectDir,
          kind,
          action: 'update',
          line_no: entry.lineNo,
          col1: el<HTMLInputElement>('editRegC1').value.trim(),
          col2: el<HTMLInputElement>('editRegC2').value.trim(),
          col3: (el('editRegC3') as HTMLInputElement | HTMLSelectElement).value.trim(),
          col4: (el('editRegC4') as HTMLInputElement | HTMLSelectElement).value.trim(),
        },
      });
      const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
      if (sc?.registries) state.registries = sc.registries;
      closeModal();
      actions.renderAll();
      showBanner('已保存记录修改');
    } catch (err) {
      showBanner(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });

  el('btnEditRegDel').addEventListener('click', async () => {
    if (!window.confirm(`确认删除第 ${entry.lineNo} 行记录吗？此操作将直接更新文件。`)) return;
    try {
      const res = await app.callServerTool({
        name: 'update_registry_entry',
        arguments: {
          project_dir: projectDir,
          kind,
          action: 'delete',
          line_no: entry.lineNo,
        },
      });
      const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
      if (sc?.registries) state.registries = sc.registries;
      closeModal();
      actions.renderAll();
      showBanner('已移除该条记录');
    } catch (err) {
      showBanner(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

/* ==================== Module Z4: 衍生内容资产库 (口播逐字稿 & 宣发金句卡) ==================== */

export async function openDerivativeAssetsModal(p: ProjectOverview) {
  openModal(
    '衍生内容资产库 · 口播逐字稿与宣发物料',
    `<div class="empty-state">正在扫描 exports/oral-scripts/ 与 exports/promo/ 衍生资产...</div>`,
    `<button id="btnDerClose" class="btn" type="button">关闭</button>`,
  );
  el('btnDerClose').addEventListener('click', closeModal);

  try {
    const res = await app.callServerTool({
      name: 'scan_derivative_assets',
      arguments: { project_dir: p.projectDir },
    });
    const sc = res.structuredContent as { assets?: DerivativeAssetsResult } | undefined;
    const a = sc?.assets;
    if (!a) throw new Error('未能读取衍生资产');

    const totalMins = a.oralScripts.reduce((sum, x) => sum + x.estimatedMinutes, 0).toFixed(1);

    openModal(
      '衍生内容资产库 · 口播逐字稿与宣发物料',
      `
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
          <span class="badge badge-ok">口播逐字稿 ${a.oralScripts.length} 篇（章节覆盖 ${a.coveredOralCount}/${a.totalChapters}）</span>
          <span class="badge">预估总时长 ~${totalMins} 分钟</span>
          <span class="badge">金句分享卡 ${a.promoCards.length} 张</span>
          <span class="badge ${a.hasPromoKit ? 'badge-ok' : ''}">${a.hasPromoKit ? 'promo-kit.md 已就绪' : 'promo-kit.md 未生成'}</span>
        </div>

        <div class="subcard" style="margin-bottom:12px;">
          <div class="subcard-title">
            <span>口播与新书领读逐字稿 (exports/oral-scripts/)</span>
            ${a.hasPromoKit ? `<button id="btnOpenPromoKitFile" class="btn" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">编辑 promo-kit.md</button>` : ''}
          </div>
          ${
            a.oralScripts.length > 0
              ? `<div class="chapter-list" style="max-height:200px; overflow:auto;">
                  ${a.oralScripts
                    .map(
                      (o, idx) => `
                    <div class="chapter-row">
                      <div class="chapter-main">
                        <div class="chapter-title">${escapeHtml(o.title)}</div>
                        <div class="chapter-sub">${escapeHtml(o.file)} · ${o.chars} 字 · 约 ${o.estimatedMinutes} 分钟${o.matchedChapter ? ` · 对应 ${escapeHtml(o.matchedChapter)}` : ''}</div>
                      </div>
                      <div class="controls">
                        <button class="btn" data-oral-edit="${idx}" type="button">阅读/编辑</button>
                        <button class="btn" data-oral-voice="${idx}" type="button">复制配音指令</button>
                      </div>
                    </div>
                  `,
                    )
                    .join('')}
                </div>`
              : `<div class="empty-state" style="padding:12px;">暂无口播稿；可在「章节与简报」Tab 的单章 AI 指令中选择「提炼口播/领读脚本」。</div>`
          }
        </div>

        <div class="subcard">
          <div class="subcard-title"><span>PNG 金句分享卡片 (exports/promo/)</span></div>
          ${
            a.promoCards.length > 0
              ? `<div class="fig-grid" style="max-height:220px; overflow:auto;">
                  ${a.promoCards
                    .map(
                      (c, idx) => `
                    <div class="fig-card">
                      ${c.thumbUrl ? `<img class="fig-thumb" src="${c.thumbUrl}" alt="${escapeHtml(c.file)}" />` : `<div class="fig-thumb">PNG</div>`}
                      <div class="fig-meta">${escapeHtml(c.file)} (${formatBytes(c.sizeBytes)})</div>
                      <button class="btn" data-card-open="${idx}" type="button" style="min-height:24px; padding:2px 8px; font-size:11px;">查看原图</button>
                    </div>
                  `,
                    )
                    .join('')}
                </div>`
              : `<div class="empty-state" style="padding:12px;">暂无 PNG 金句分享卡片；可在「宣发物料与金句卡」中本地渲染生成。</div>`
          }
        </div>
      `,
      `<button id="btnDerRefresh" class="btn" type="button">重新扫描</button><button id="btnDerClose" class="btn btn-primary" type="button">关闭</button>`,
    );

    el('btnDerClose').addEventListener('click', closeModal);
    el('btnDerRefresh').addEventListener('click', () => openDerivativeAssetsModal(p));
    document.getElementById('btnOpenPromoKitFile')?.addEventListener('click', () => {
      openInlineEditor(a.promoKitPath, '宣发物料套件 (promo-kit.md)');
    });
    el('modalBody').querySelectorAll<HTMLButtonElement>('[data-oral-edit]').forEach((b) => {
      b.addEventListener('click', () => {
        const item = a.oralScripts[Number(b.dataset.oralEdit)];
        if (item) openInlineEditor(item.path, `口播逐字稿 · ${item.file}`);
      });
    });
    el('modalBody').querySelectorAll<HTMLButtonElement>('[data-oral-voice]').forEach((b) => {
      b.addEventListener('click', async () => {
        const item = a.oralScripts[Number(b.dataset.oralVoice)];
        if (!item) return;
        const prompt = `请使用 chuyi-oral-voice 技能为我读取并配音口播逐字稿：${item.path}`;
        await navigator.clipboard.writeText(prompt).catch(() => undefined);
        b.textContent = '已复制指令 ✓';
        showBanner('已复制 chuyi-oral-voice 配音启动指令到剪贴板。');
      });
    });
    el('modalBody').querySelectorAll<HTMLButtonElement>('[data-card-open]').forEach((b) => {
      b.addEventListener('click', () => {
        const item = a.promoCards[Number(b.dataset.cardOpen)];
        if (item) openFileInAuxPane(item.path);
      });
    });
  } catch (err) {
    openModal(
      '衍生资产扫描失败',
      `<div class="empty-state" style="color:var(--err);">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`,
      `<button id="btnDerClose" class="btn" type="button">关闭</button>`,
    );
    el('btnDerClose').addEventListener('click', closeModal);
  }
}
