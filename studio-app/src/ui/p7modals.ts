import { closeModal, openModal } from './modals.js';
import { actions, app, el, escapeHtml, formatBytes, showBanner, state } from './state.js';
import type {
  BuildResult,
  DeliveryPreflightResult,
  DocxVerifyResult,
  ProjectOverview,
  WordlistTestMatch,
} from './types.js';

function renderPreflightRows(pf: DeliveryPreflightResult): string {
  const badgeMap = {
    pass: '<span class="badge badge-ok">通过</span>',
    warn: '<span class="badge badge-warn">提示</span>',
    fail: '<span class="badge badge-err">红线阻断</span>',
  } as const;

  return `
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
      <span class="badge ${pf.passed ? 'badge-ok' : 'badge-err'}">${pf.passed ? '起飞体检通过' : `发现 ${pf.failCount} 项红线阻断`}</span>
      <span class="badge badge-warn">警告提示 ${pf.warnCount} 项</span>
    </div>
    <div class="preflight-list">
      ${pf.items
        .map(
          (item) => `
          <div class="preflight-row is-${item.status}">
            <div>
              <div style="font-weight:700; margin-bottom:2px;">${escapeHtml(item.label)}</div>
              <div style="color:var(--ink-soft); font-size:12px;">${escapeHtml(item.detail)}</div>
            </div>
            ${badgeMap[item.status]}
          </div>
        `,
        )
        .join('')}
    </div>
  `;
}

/* ==================== Module V1: 发布前起飞体检弹窗 ==================== */

export async function openDeliveryPreflightModal(
  projectDir: string,
  options?: { onConfirmRelease?: () => void },
) {
  openModal(
    'Stage 6 发布前起飞体检 (Preflight)',
    `<div class="empty-state">正在扫描全文标记、信源闭环、配图实体、@part 分编与复核进度...</div>`,
    `<button id="btnPfClose" class="btn" type="button">关闭</button>`,
  );
  el('btnPfClose').addEventListener('click', closeModal);

  try {
    const res = await app.callServerTool({
      name: 'run_delivery_preflight',
      arguments: { project_dir: projectDir },
    });
    const sc = res.structuredContent as { preflight?: DeliveryPreflightResult } | undefined;
    const pf = sc?.preflight;
    if (!pf) throw new Error('未返回体检结果');

    const releaseBtnHtml = options?.onConfirmRelease
      ? `<button id="btnPfProceed" class="btn btn-primary" type="button">${
          pf.passed ? '通过体检 · 立即一键终极发布' : '忽略红线强行发布'
        }</button>`
      : '';

    openModal(
      'Stage 6 发布前起飞体检 (Preflight)',
      `
        <div class="toast" style="margin-bottom:10px;">
          <span>上线前 7 项自动扫描，确保正文无临时标记泄露、引用均可溯源且封面/简介/分编同步。</span>
        </div>
        ${renderPreflightRows(pf)}
      `,
      `
        <button id="btnPfRerun" class="btn" type="button">重新扫描</button>
        <button id="btnPfClose" class="btn" type="button">关闭</button>
        ${releaseBtnHtml}
      `,
    );

    el('btnPfClose').addEventListener('click', closeModal);
    el('btnPfRerun').addEventListener('click', () => openDeliveryPreflightModal(projectDir, options));
    document.getElementById('btnPfProceed')?.addEventListener('click', () => {
      closeModal();
      options?.onConfirmRelease?.();
    });
  } catch (err) {
    openModal(
      'Stage 6 发布前起飞体检失败',
      `<div class="empty-state" style="color:var(--err);">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`,
      `<button id="btnPfClose" class="btn" type="button">关闭</button>`,
    );
    el('btnPfClose').addEventListener('click', closeModal);
  }
}

/* ==================== Module V2: 一键终极发布流水线 ==================== */

export async function startOneClickReleaseMacro() {
  if (!state.project || state.buildingTarget) return;
  if (!state.deliverForm.title.trim()) {
    showBanner('请先填写书名后再启动一键终极发布流水线。');
    return;
  }
  const projDir = state.project.projectDir;

  const runPipeline = async () => {
    const stepsState: Array<{ label: string; status: 'pending' | 'running' | 'ok' | 'fail'; detail: string; elapsed?: string }> = [
      { label: '1. 构建 DOCX 终稿并结构验收', status: 'pending', detail: '等待执行' },
      { label: '2. 构建 EPUB 电子书并内检', status: 'pending', detail: '等待执行' },
      { label: '3. 构建精装 HTML 电子书并内检', status: 'pending', detail: '等待执行' },
      { label: '4. 构建铜金 PDF 并版式验收', status: 'pending', detail: '等待执行' },
      { label: '5. 生成或更新交付说明', status: 'pending', detail: '等待构建完成' },
      { label: '6. 打包全书归档 (.zip)', status: 'pending', detail: '等待交付说明完成' },
    ];

    const renderProgress = (finished = false) => {
      const hasFail = stepsState.some((s) => s.status === 'fail');
      const doneCount = stepsState.filter((s) => s.status === 'ok' || s.status === 'fail').length;
      openModal(
        `一键终极发布流水线 (${doneCount}/${stepsState.length})`,
        `
          <div class="preflight-list">
            ${stepsState
              .map((st) => {
                const cls = st.status === 'ok' ? 'is-pass' : st.status === 'fail' ? 'is-fail' : st.status === 'running' ? 'is-warn' : '';
                const bdg =
                  st.status === 'ok'
                    ? `<span class="badge badge-ok">已完成${st.elapsed ? ` · ${st.elapsed}` : ''}</span>`
                    : st.status === 'fail'
                      ? `<span class="badge badge-err">失败${st.elapsed ? ` · ${st.elapsed}` : ''}</span>`
                      : st.status === 'running'
                        ? '<span class="badge badge-warn">执行中...</span>'
                        : '<span class="badge">排队中</span>';
                return `
                  <div class="preflight-row ${cls}">
                    <div>
                      <div style="font-weight:700; margin-bottom:2px;">${escapeHtml(st.label)}</div>
                      <div style="color:var(--ink-soft); font-size:12px;">${escapeHtml(st.detail)}</div>
                    </div>
                    ${bdg}
                  </div>
                `;
              })
              .join('')}
          </div>
          ${finished ? `<div class="toast" style="margin-top:10px;"><span>${hasFail ? '流水线已完成，部分环节请查看详细日志。' : '四端构建、质检、交付说明与 ZIP 归档全部完成！'}</span></div>` : ''}
        `,
        finished ? `<button id="btnMacroDone" class="btn btn-primary" type="button">完成并刷新</button>` : '',
      );
      document.getElementById('btnMacroDone')?.addEventListener('click', () => {
        closeModal();
        actions.renderAll();
      });
    };

    state.buildingTarget = 'macro';
    const cumulativeSteps: BuildResult['steps'] = [];
    let latestDeliverables = state.registries?.deliverables || [];
    const f = state.deliverForm;
    const vt =
      state.project?.bookMeta?.visualTheme ||
      state.registries?.defaults.visualTheme ||
      (f.htmlPreset === 'song' ? 'copper' : f.htmlPreset);

    try {
      const buildTargets: Array<{ idx: number; target: 'docx' | 'epub' | 'html' | 'pdf'; runningText: string }> = [
        { idx: 0, target: 'docx', runningText: '正在运行 make_docx.py 与 verify_docx.py...' },
        { idx: 1, target: 'epub', runningText: '正在运行 make_epub.py 与 verify_ebooks.py...' },
        { idx: 2, target: 'html', runningText: '正在运行 make_html.py 与 verify_ebooks.py...' },
        { idx: 3, target: 'pdf', runningText: '正在运行 make_pdf_md.py / XeLaTeX / check.py...' },
      ];

      for (const bt of buildTargets) {
        stepsState[bt.idx].status = 'running';
        stepsState[bt.idx].detail = bt.runningText;
        renderProgress(false);
        const t0 = Date.now();
        try {
          const buildRes = await app.callServerTool({
            name: 'build_deliverable',
            arguments: {
              project_dir: projDir,
              version: state.version,
              target: bt.target,
              title: f.title.trim(),
              subtitle: f.subtitle.trim() || undefined,
              author: f.author.trim() || undefined,
              slug: f.slug.trim() || undefined,
              file_prefix: f.filePrefix.trim() || undefined,
              html_preset: f.htmlPreset,
              visual_theme: vt,
              page_size: f.pageSize,
              cover: f.cover.trim() || undefined,
              flyleaf_image: f.flyleafImage.trim() || undefined,
              flyleaf_image_base64: f.flyleafImageBase64 || undefined,
              flyleaf_image_name: f.flyleafImageName || undefined,
              flyleaf_caption: f.flyleafCaption.trim() || undefined,
              strip_cites: f.stripCites,
              regen_pdf_md: f.regenPdfMd,
            },
          });
          stepsState[bt.idx].elapsed = `${((Date.now() - t0) / 1000).toFixed(1)}s`;
          const bsc = buildRes.structuredContent as { buildResult?: BuildResult } | undefined;
          if (bsc?.buildResult) {
            cumulativeSteps.push(...bsc.buildResult.steps);
            latestDeliverables = bsc.buildResult.deliverables;
            state.deliverForm.flyleafImageBase64 = '';
            state.deliverForm.flyleafImageName = '';
            if (state.registries) state.registries.deliverables = latestDeliverables;
            const okN = bsc.buildResult.steps.filter((s) => s.ok).length;
            const primaryOut = bsc.buildResult.steps.find((s) => s.outputPath);
            const sizeText = primaryOut?.sizeBytes ? ` · ${formatBytes(primaryOut.sizeBytes)}` : '';
            stepsState[bt.idx].status = bsc.buildResult.allOk ? 'ok' : 'fail';
            stepsState[bt.idx].detail = `${okN}/${bsc.buildResult.steps.length} 个子步骤通过${sizeText}`;
          } else {
            stepsState[bt.idx].status = 'fail';
            stepsState[bt.idx].detail = '未返回构建结果';
          }
        } catch (err) {
          stepsState[bt.idx].elapsed = `${((Date.now() - t0) / 1000).toFixed(1)}s`;
          stepsState[bt.idx].status = 'fail';
          stepsState[bt.idx].detail = err instanceof Error ? err.message : String(err);
        }
      }

      state.buildResult = {
        target: 'all',
        allOk: cumulativeSteps.length > 0 && cumulativeSteps.every((s) => s.ok),
        steps: cumulativeSteps,
        deliverables: latestDeliverables,
      };

      stepsState[4].status = 'running';
      stepsState[4].detail = '正在采集真实数据并写入交付说明...';
      renderProgress(false);
      const tNote = Date.now();
      try {
        const noteRes = await app.callServerTool({
          name: 'generate_delivery_note',
          arguments: {
            project_dir: projDir,
            title: f.title.trim() || undefined,
            author: f.author.trim() || undefined,
            slug: f.slug.trim() || undefined,
          },
        });
        stepsState[4].elapsed = `${((Date.now() - tNote) / 1000).toFixed(1)}s`;
        const nsc = noteRes.structuredContent as { notePath?: string; activeProject?: ProjectOverview } | undefined;
        if (nsc?.activeProject && state.project?.projectDir === projDir) {
          state.project = nsc.activeProject;
        }
        const noteName = nsc?.notePath?.split(/[\\/]/).pop() || '交付说明.md';
        stepsState[4].status = 'ok';
        stepsState[4].detail = `已更新根目录《${noteName}》`;
      } catch (e) {
        stepsState[4].elapsed = `${((Date.now() - tNote) / 1000).toFixed(1)}s`;
        stepsState[4].status = 'fail';
        stepsState[4].detail = e instanceof Error ? e.message : String(e);
      }

      stepsState[5].status = 'running';
      stepsState[5].detail = '正在生成全书 ZIP 归档包...';
      renderProgress(false);
      const tZip = Date.now();
      try {
        const zipRes = await app.callServerTool({
          name: 'export_project_archive',
          arguments: {
            project_dir: projDir,
            file_prefix: f.filePrefix.trim() || undefined,
          },
        });
        stepsState[5].elapsed = `${((Date.now() - tZip) / 1000).toFixed(1)}s`;
        const zsc = zipRes.structuredContent as { archive?: { fileName?: string; fileCount?: number; sizeBytes?: number } } | undefined;
        const ar = zsc?.archive;
        stepsState[5].status = 'ok';
        stepsState[5].detail = `已生成 ${ar?.fileName || 'archive.zip'}（${ar?.fileCount ?? 0} 个文件，${formatBytes(ar?.sizeBytes)}）`;
      } catch (e) {
        stepsState[5].elapsed = `${((Date.now() - tZip) / 1000).toFixed(1)}s`;
        stepsState[5].status = 'fail';
        stepsState[5].detail = e instanceof Error ? e.message : String(e);
      }

      renderProgress(true);
      showBanner('终极发布流水线执行完成！');
    } finally {
      state.buildingTarget = null;
      await actions.fetchRegistries(false);
    }
  };

  await openDeliveryPreflightModal(projDir, { onConfirmRelease: runPipeline });
}

/* ==================== Module V3: DOCX 终稿结构与残留验收弹窗 ==================== */

export async function openDocxInspectorModal(projectDir: string, filePath: string, label: string) {
  openModal(
    `DOCX 终稿验收 · ${label}`,
    `<div class="empty-state">正在执行 verify_docx.py 结构校验与引用标签扫描...</div>`,
    `<button id="btnDocxClose" class="btn" type="button">关闭</button>`,
  );
  el('btnDocxClose').addEventListener('click', closeModal);

  try {
    const res = await app.callServerTool({
      name: 'verify_docx_deliverable',
      arguments: {
        project_dir: projectDir,
        file_path: filePath,
        expect_stripped: state.deliverForm.stripCites,
      },
    });
    const sc = res.structuredContent as { docxInfo?: DocxVerifyResult } | undefined;
    const d = sc?.docxInfo;
    if (!d) throw new Error('未能解析 DOCX 校验结果');

    openModal(
      `DOCX 终稿验收 · ${d.fileName}`,
      `
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
          <span class="badge ${d.ok ? 'badge-ok' : 'badge-err'}">${d.ok ? '验收通过' : '验收存在错误'}</span>
          <span class="badge">${formatBytes(d.sizeBytes)}</span>
          <span class="badge">章标题 ${d.heading1Count}${d.expectedChapters !== null ? ` / 预期 ${d.expectedChapters}` : ''}</span>
          <span class="badge">二级小节 ${d.heading2Count}</span>
          <span class="badge">有效段落 ${d.paragraphCount}</span>
          <span class="badge">表格 ${d.tableCount}</span>
          <span class="badge">嵌入图片 ${d.mediaCount}</span>
        </div>
        ${
          d.errors.length > 0
            ? `<div class="subcard" style="margin-bottom:10px; border-color:rgba(204,72,60,0.4);">
                <strong style="color:var(--err);">错误项 (${d.errors.length})</strong>
                <ul style="margin:6px 0 0 18px; font-size:12.5px;">${d.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          d.warnings.length > 0
            ? `<div class="subcard" style="margin-bottom:10px; border-color:rgba(212,134,34,0.4);">
                <strong style="color:var(--warn);">提示项 (${d.warnings.length})</strong>
                <ul style="margin:6px 0 0 18px; font-size:12.5px;">${d.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          d.citeLeaks.length > 0
            ? `<div class="subcard" style="margin-bottom:10px;">
                <strong>检测到的内部引用标签样本 (${d.citeLeaks.length})</strong>
                <pre class="pre-log" style="margin-top:6px;">${escapeHtml(d.citeLeaks.join('\n'))}</pre>
              </div>`
            : `<div class="preflight-row is-pass"><div><strong>引用标签残留检测</strong><div style="font-size:12px; color:var(--ink-soft);">正文与表格均未检测到 【Sxxx】 或 【S-new-N】 标签泄露。</div></div><span class="badge badge-ok">干净</span></div>`
        }
      `,
      `<button id="btnDocxClose" class="btn btn-primary" type="button">关闭</button>`,
    );
    el('btnDocxClose').addEventListener('click', closeModal);
  } catch (err) {
    openModal(
      `DOCX 终稿验收失败 · ${label}`,
      `<div class="empty-state" style="color:var(--err);">${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`,
      `<button id="btnDocxClose" class="btn" type="button">关闭</button>`,
    );
    el('btnDocxClose').addEventListener('click', closeModal);
  }
}

/* ==================== Module W2: 词库与正则规则即时沙盒测试器 ==================== */

function renderHighlightedSample(sampleText: string, matches: WordlistTestMatch[]): string {
  if (matches.length === 0) return escapeHtml(sampleText);
  let cursor = 0;
  const parts: string[] = [];
  for (const m of matches) {
    if (m.start < cursor) continue;
    if (m.start > cursor) {
      parts.push(escapeHtml(sampleText.slice(cursor, m.start)));
    }
    const tip = `${m.kind}: ${m.rule}${m.suggestion ? ' · ' + m.suggestion : ''}`;
    parts.push(`<mark class="sandbox-hit sandbox-hit-${escapeHtml(m.kind)}" title="${escapeHtml(tip)}">${escapeHtml(sampleText.slice(m.start, m.end))}</mark>`);
    cursor = m.end;
  }
  if (cursor < sampleText.length) {
    parts.push(escapeHtml(sampleText.slice(cursor)));
  }
  return parts.join('');
}

export function openWordlistSandboxModal(projectDir: string) {
  openModal(
    '词库与正则规则即时沙盒试跑',
    `
      <div class="toast" style="margin-bottom:10px;">
        <span>粘贴样稿段落，立即使用当前项目的 <code>terms / banned / required / ai_flavor / jargon</code> 词库与 Python 正则引擎校验命中效果。</span>
      </div>
      <div class="field" style="margin-bottom:10px;">
        <label>样稿测试文本</label>
        <textarea id="sbSampleText" class="textarea" style="min-height:130px;" placeholder="例如：总的来说，当我们在进行冥想或注意力残余管理时，往往赋能了底层逻辑闭环..."></textarea>
      </div>
      <div class="controls" style="margin-bottom:12px; justify-content:space-between;">
        <div class="controls" style="gap:10px;">
          <label class="check-inline"><input type="checkbox" data-sb-kind="banned" checked /> 禁用词</label>
          <label class="check-inline"><input type="checkbox" data-sb-kind="ai_flavor" checked /> AI 味</label>
          <label class="check-inline"><input type="checkbox" data-sb-kind="jargon" checked /> 黑话</label>
          <label class="check-inline"><input type="checkbox" data-sb-kind="terms" checked /> 术语别名</label>
          <label class="check-inline"><input type="checkbox" data-sb-kind="required" checked /> 必备联动</label>
        </div>
        <button id="btnRunSandbox" class="btn btn-primary" type="button">立即试跑校验</button>
      </div>
      <div id="sbResultArea">
        <div class="empty-state">输入测试文本后点击「立即试跑校验」。</div>
      </div>
    `,
    `<button id="btnSbClose" class="btn" type="button">关闭</button>`,
  );

  el('btnSbClose').addEventListener('click', closeModal);
  el('btnRunSandbox').addEventListener('click', async () => {
    const sampleText = el<HTMLTextAreaElement>('sbSampleText').value;
    if (!sampleText.trim()) {
      showBanner('请先输入要测试的样稿文本。');
      return;
    }
    const kinds = Array.from(document.querySelectorAll<HTMLInputElement>('[data-sb-kind]:checked')).map(
      (i) => i.dataset.sbKind as 'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon',
    );
    const btn = el<HTMLButtonElement>('btnRunSandbox');
    btn.disabled = true;
    btn.textContent = '试跑中...';
    try {
      const res = await app.callServerTool({
        name: 'test_wordlist_rules',
        arguments: { project_dir: projectDir, sample_text: sampleText, kinds },
      });
      const sc = res.structuredContent as {
        sandboxResult?: {
          matches: WordlistTestMatch[];
          requiredWarnings: Array<{ trigger: string; missingItems: string[] }>;
          summary: Record<string, number>;
        };
      } | undefined;
      const sr = sc?.sandboxResult;
      if (!sr) return;

      el('sbResultArea').innerHTML = `
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
          <span class="badge ${sr.summary.banned ? 'badge-err' : 'badge-ok'}">禁用词 ${sr.summary.banned || 0}</span>
          <span class="badge ${sr.summary.ai_flavor ? 'badge-warn' : 'badge-ok'}">AI 味 ${sr.summary.ai_flavor || 0}</span>
          <span class="badge">黑话 ${sr.summary.jargon || 0}</span>
          <span class="badge badge-ok">术语纠偏 ${sr.summary.terms || 0}</span>
          <span class="badge ${sr.summary.required ? 'badge-err' : 'badge-ok'}">必备缺项 ${sr.summary.required || 0}</span>
        </div>
        <div class="sandbox-preview" style="margin-bottom:10px;">${renderHighlightedSample(sampleText, sr.matches)}</div>
        ${
          sr.requiredWarnings.length > 0
            ? `<div class="subcard" style="margin-bottom:8px; border-color:rgba(204,72,60,0.35);">
                <strong style="color:var(--err);">触发必备内容缺项提醒</strong>
                <ul style="margin:6px 0 0 18px; font-size:12px;">
                  ${sr.requiredWarnings
                    .map(
                      (rw) =>
                        `<li>触发「<code>${escapeHtml(rw.trigger)}</code>」后缺少必备词之一：<strong>${escapeHtml(rw.missingItems.join(' / '))}</strong></li>`,
                    )
                    .join('')}
                </ul>
              </div>`
            : ''
        }
        ${
          sr.matches.length > 0
            ? `<div class="table-wrap" style="max-height:170px; overflow:auto;">
                <table class="reg-table">
                  <thead><tr><th>词库</th><th>命中文本</th><th>对应规则 / 建议</th></tr></thead>
                  <tbody>
                    ${sr.matches
                      .map(
                        (m) => `
                      <tr>
                        <td><span class="sandbox-hit sandbox-hit-${escapeHtml(m.kind)}">${escapeHtml(m.kind)}</span></td>
                        <td><strong>${escapeHtml(m.matchedText)}</strong></td>
                        <td><code>${escapeHtml(m.rule)}</code> ${m.suggestion ? `<span style="color:var(--ok);">${escapeHtml(m.suggestion)}</span>` : ''}</td>
                      </tr>
                    `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : `<div class="preflight-row is-pass"><div>样稿文本干爽，未命中任何禁用词、AI 味或黑话规则！</div><span class="badge badge-ok">完美</span></div>`
        }
      `;
    } catch (err) {
      showBanner(`规则试跑失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '立即试跑校验';
    }
  });
}
