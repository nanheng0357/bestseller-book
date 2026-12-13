import { closeModal, openModal } from './modals.js';
import { actions, app, el, escapeHtml, formatBytes, openFileInAuxPane, showBanner, state } from './state.js';
import type {
  DraftSnapshotSummary,
  EpubInspectionResult,
  PdfInspectionResult,
  ProjectOverview,
} from './types.js';

/* ==================== Module L: 章节调序与自动重编号 ==================== */
export function openReorderChaptersModal(p: ProjectOverview) {
  if (p.chapters.length < 2) {
    showBanner('当前章节数不足 2 篇，无需重排顺序。');
    return;
  }

  const ordered = p.chapters.map((c) => ({ ...c }));
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');

  const computeTargetName = (list: typeof ordered) => {
    const prefaceRe = /^(?:\d+[-_.\s]*)?(?:序言?|自序|前言|引言|导言|preface|intro)/i;
    const epilogueRe = /^(?:\d+[-_.\s]*)?(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i;
    let midSeq = 0;
    let preSeq = 0;
    let epiSeq = 90;
    const used = new Set<string>();
    return list.map((c) => {
      const body = c.file.replace(/^\d{1,3}[-_.\s]+/, '').trim() || c.file;
      let prefixNum: string;
      if (prefaceRe.test(c.file)) {
        prefixNum = String(preSeq++).padStart(2, '0');
      } else if (epilogueRe.test(c.file)) {
        prefixNum = String(Math.min(99, epiSeq++)).padStart(2, '0');
      } else {
        midSeq++;
        prefixNum = String(midSeq).padStart(2, '0');
      }
      let target = `${prefixNum}-${body}`;
      while (used.has(target)) {
        midSeq++;
        target = `${String(midSeq).padStart(2, '0')}-${body}`;
      }
      used.add(target);
      return target;
    });
  };

  function renderReorder() {
    const previews = computeTargetName(ordered);
    const changedCount = ordered.filter((c, i) => c.file !== previews[i]).length;

    openModal(
      '章节顺序编排与安全重编号',
      `
        <div class="toast" style="margin-bottom:10px;">
          <span>使用上下按钮调整章节位置；确认后系统将使用两阶段安全重命名更新 <code>drafts/</code> 与同名 <code>briefs/</code>，并自动同步 <code>@part</code> 分编映射。</span>
        </div>
        <div class="subbar" style="margin-bottom:8px;">
          <span class="badge">共 ${ordered.length} 个文件</span>
          <span class="badge ${changedCount > 0 ? 'badge-copper' : 'badge-ok'}">${changedCount > 0 ? `将重命名 ${changedCount} 个文件` : '暂无序顺变更'}</span>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px; max-height:48vh; overflow:auto; padding-right:4px;">
          ${ordered
            .map((c, idx) => {
              const nextName = previews[idx];
              const isChanged = c.file !== nextName;
              return `
                <div class="diff-row" style="justify-content:space-between; align-items:center;">
                  <div style="min-width:0; flex:1;">
                    <div><strong>${escapeHtml(c.title)}</strong> <span style="font-size:11px; color:var(--ink-muted);">(${c.chars.toLocaleString('zh-CN')} 字)</span></div>
                    <div style="font-size:11.5px; margin-top:2px;">
                      <code>${escapeHtml(c.file)}</code>
                      ${isChanged ? ` → <strong style="color:var(--copper);">${escapeHtml(nextName)}</strong>` : ' <span style="color:var(--ink-muted);">(不变)</span>'}
                    </div>
                  </div>
                  <div class="controls" style="gap:4px;">
                    <button class="btn" data-mv-up="${idx}" type="button" ${idx === 0 ? 'disabled' : ''} style="min-height:26px; padding:2px 8px;">↑ 上移</button>
                    <button class="btn" data-mv-dn="${idx}" type="button" ${idx === ordered.length - 1 ? 'disabled' : ''} style="min-height:26px; padding:2px 8px;">↓ 下移</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `,
      `
        <button id="btnRoCancel" class="btn" type="button">取消</button>
        <button id="btnRoApply" class="btn btn-primary" type="button" ${changedCount === 0 ? 'disabled' : ''}>应用重排并同步编号</button>
      `,
    );

    el('btnRoCancel').addEventListener('click', closeModal);
    document.querySelectorAll<HTMLButtonElement>('[data-mv-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.mvUp);
        if (i > 0) {
          [ordered[i - 1], ordered[i]] = [ordered[i], ordered[i - 1]];
          renderReorder();
        }
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-mv-dn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.mvDn);
        if (i < ordered.length - 1) {
          [ordered[i], ordered[i + 1]] = [ordered[i + 1], ordered[i]];
          renderReorder();
        }
      });
    });
    el('btnRoApply').addEventListener('click', async () => {
      const applyBtn = el<HTMLButtonElement>('btnRoApply');
      applyBtn.disabled = true;
      applyBtn.textContent = '重排中...';
      try {
        const res = await app.callServerTool({
          name: 'reorder_chapters',
          arguments: { project_dir: p.projectDir, ordered_files: ordered.map((c) => c.file) },
        });
        const sc = res.structuredContent as { reorderResult?: { renamedCount?: number }; activeProject?: ProjectOverview } | undefined;
        if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
          state.project = sc.activeProject;
          actions.renderAll();
        }
        closeModal();
        showBanner(`已完成章节顺序重排与编号同步（更新 ${sc?.reorderResult?.renamedCount ?? 0} 个文件）。`);
      } catch (err) {
        applyBtn.disabled = false;
        applyBtn.textContent = '应用重排并同步编号';
        showBanner(`章节调序失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }
  renderReorder();
}

/* ==================== Module M1: PDF 原生预览与目录书签体检 ==================== */
export async function openPdfInspectorModal(projectDir: string, filePath: string, label: string) {
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  openModal(`PDF 体检与预览 · ${label}`, '<div class="empty-state">正在解析 PDF 页面、书签大纲与内嵌字体...</div>', '<button id="btnPdfWaitClose" class="btn" type="button">关闭</button>');
  el('btnPdfWaitClose').addEventListener('click', closeModal);

  try {
    const res = await app.callServerTool({
      name: 'inspect_pdf_deliverable',
      arguments: { project_dir: projectDir, file_path: filePath },
    });
    const sc = res.structuredContent as { pdfInfo?: PdfInspectionResult } | undefined;
    const info = sc?.pdfInfo;
    if (!info) throw new Error('未能解析 PDF 信息');

    openModal(
      `PDF 交付体检与预览 · ${info.fileName}`,
      `
        <div class="subbar" style="margin-bottom:10px;">
          <div class="controls">
            <span class="badge badge-ok">共 ${info.pageCount} 页</span>
            <span class="badge">${escapeHtml(info.pageSizeText)}</span>
            <span class="badge">目录书签 ${info.outlines.length} 项</span>
            <span class="badge">内部跳转链接 ${info.linkCount} 处</span>
            <span class="badge">${formatBytes(info.sizeBytes)}</span>
          </div>
          <div class="controls">
            ${info.fonts.length > 0 ? `<span style="font-size:11px; color:var(--ink-muted);">字体：${escapeHtml(info.fonts.slice(0, 4).join('、'))}</span>` : ''}
          </div>
        </div>
        <div class="editor-split" style="grid-template-columns: 260px 1fr; min-height:500px; max-height:66vh;">
          <div class="subcard" style="padding:10px; overflow:auto; max-height:66vh;">
            <strong style="font-size:12px;">PDF 书签大纲 (${info.outlines.length})</strong>
            <div style="margin-top:8px; display:flex; flex-direction:column; gap:4px; font-size:11.5px;">
              ${
                info.outlines.length === 0
                  ? '<span style="color:var(--ink-muted);">暂无书签树</span>'
                  : info.outlines
                      .map((o) => `<div style="padding-left:${Math.min(3, o.level) * 12}px; color:var(--ink-soft);">${o.level > 0 ? '└ ' : ''}${escapeHtml(o.title)}</div>`)
                      .join('')
              }
            </div>
          </div>
          <div style="height:100%; min-height:480px; border-radius:14px; overflow:hidden; background:#eee;">
            ${
              info.dataUrl
                ? `<iframe src="${info.dataUrl}#view=FitH" style="width:100%; height:100%; border:0;" title="PDF Preview"></iframe>`
                : '<div class="empty-state">PDF 体积超过 25 MB，请点击下方「在侧边栏打开」查看。</div>'
            }
          </div>
        </div>
      `,
      `
        <button id="btnPdfOpenAux" class="btn" type="button">侧边栏/默认阅读器打开</button>
        <button id="btnPdfDone" class="btn btn-primary" type="button">关闭</button>
      `,
    );
    el('btnPdfOpenAux').addEventListener('click', () => openFileInAuxPane(info.path));
    el('btnPdfDone').addEventListener('click', closeModal);
  } catch (err) {
    openModal('PDF 体检失败', `<div class="toast" style="background:#fff4ef; color:#8f2d1b;"><span>${escapeHtml(err instanceof Error ? err.message : String(err))}</span></div>`, '<button id="btnPdfErrClose" class="btn" type="button">关闭</button>');
    el('btnPdfErrClose').addEventListener('click', closeModal);
  }
}

/* ==================== Module M2: EPUB 原位结构体检 ==================== */
export async function openEpubInspectorModal(projectDir: string, filePath: string, label: string) {
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  openModal(`EPUB 结构体检 · ${label}`, '<div class="empty-state">正在解包检查 EPUB3 元数据与目录 Spine...</div>', '<button id="btnEpWaitClose" class="btn" type="button">关闭</button>');
  el('btnEpWaitClose').addEventListener('click', closeModal);

  try {
    const res = await app.callServerTool({
      name: 'inspect_epub_deliverable',
      arguments: { project_dir: projectDir, file_path: filePath },
    });
    const sc = res.structuredContent as { epubInfo?: EpubInspectionResult } | undefined;
    const info = sc?.epubInfo;
    if (!info) throw new Error('未能解析 EPUB 包');

    openModal(
      `EPUB3 结构完整性体检 · ${info.fileName}`,
      `
        <div class="subbar" style="margin-bottom:10px;">
          <div class="controls">
            <span class="badge badge-ok">Spine 章节 ${info.spineCount} 篇</span>
            <span class="badge badge-ok">Nav 导航 ${info.navCount} 项</span>
            <span class="badge ${info.hasCoverImage ? 'badge-ok' : 'badge-warn'}">${info.hasCoverImage ? '✓ 含封面图' : '无封面图'}</span>
            <span class="badge">图片资源 ${info.imageCount} 张</span>
            <span class="badge">${formatBytes(info.sizeBytes)}</span>
          </div>
        </div>
        <div class="status-list" style="margin-bottom:12px;">
          <div class="status-item"><div class="status-key">OPF 书名</div><div class="status-val">${escapeHtml(info.title || '未填写')}</div></div>
          <div class="status-item"><div class="status-key">OPF 作者</div><div class="status-val">${escapeHtml(info.author || '未填写')}</div></div>
          <div class="status-item"><div class="status-key">语言 / 标识</div><div class="status-val">${escapeHtml(info.language || '-')} / <code>${escapeHtml(info.identifier || '-')}</code></div></div>
        </div>
        <div class="table-wrap" style="max-height:42vh; overflow:auto;">
          <table class="reg-table">
            <thead><tr><th>阅读顺位</th><th>IDREF</th><th>打包内容文件 (XHTML)</th></tr></thead>
            <tbody>
              ${info.chapters.map((c, idx) => `<tr><td>${idx + 1}</td><td><code>${escapeHtml(c.idref)}</code></td><td><code>${escapeHtml(c.href)}</code></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      `,
      `
        <button id="btnEpOpenAux" class="btn" type="button">打开文件</button>
        <button id="btnEpDone" class="btn btn-primary" type="button">关闭</button>
      `,
    );
    el('btnEpOpenAux').addEventListener('click', () => openFileInAuxPane(info.path));
    el('btnEpDone').addEventListener('click', closeModal);
  } catch (err) {
    openModal('EPUB 体检失败', `<div class="toast" style="background:#fff4ef; color:#8f2d1b;"><span>${escapeHtml(err instanceof Error ? err.message : String(err))}</span></div>`, '<button id="btnEpErrClose" class="btn" type="button">关闭</button>');
    el('btnEpErrClose').addEventListener('click', closeModal);
  }
}

/* ==================== Module N: 草稿快照管理与安全回滚 ==================== */
export async function openDraftSnapshotsModal(p: ProjectOverview) {
  const dialog = document.querySelector('.modal-dialog');
  dialog?.classList.add('modal-wide');
  let snapshots: DraftSnapshotSummary[] = [];

  async function loadSnaps() {
    const res = await app.callServerTool({
      name: 'list_draft_snapshots',
      arguments: { project_dir: p.projectDir },
    });
    const sc = res.structuredContent as { snapshots?: DraftSnapshotSummary[] } | undefined;
    snapshots = sc?.snapshots || [];
  }

  function renderSnaps() {
    openModal(
      '全书草稿快照备份与安全回滚',
      `
        <div class="subcard" style="padding:10px 12px; margin-bottom:10px;">
          <div class="project-bar">
            <input id="snapNoteInp" class="input input-path" type="text" placeholder="快照备注（例如：第3章AI去味精修前全书存档）" />
            <button id="btnSnapCreate" class="btn btn-primary" type="button">+ 立即备份全书 drafts/</button>
          </div>
        </div>
        <div class="diff-list" style="max-height:48vh;">
          ${
            snapshots.length === 0
              ? '<div class="empty-state">当前项目暂无历史草稿快照，可在大改或 AI 批量润色前点击上方立即备份。</div>'
              : snapshots
                  .map(
                    (s, idx) => `
                  <div class="diff-row" style="justify-content:space-between; align-items:center;">
                    <div style="flex:1; min-width:0;">
                      <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        <strong>${escapeHtml(s.note)}</strong>
                        <span class="badge ${s.scope === 'single' ? '' : 'badge-copper'}">${s.scope === 'single' ? '单章快照' : '全书快照'}</span>
                        <span class="badge badge-ok">${s.fileCount} 篇 · ${s.totalChars.toLocaleString('zh-CN')} 字</span>
                      </div>
                      <div style="font-size:11px; color:var(--ink-muted); margin-top:3px;">
                        时间：${escapeHtml(new Date(s.createdAt).toLocaleString('zh-CN'))} · 包含：${escapeHtml(s.files.slice(0, 4).join('、'))}${s.files.length > 4 ? ` 等 ${s.files.length} 篇` : ''}
                      </div>
                    </div>
                    <button class="btn" data-snap-restore="${idx}" type="button" style="color:#a9362e;">回滚恢复</button>
                  </div>
                `,
                  )
                  .join('')
          }
        </div>
      `,
      `<button id="btnSnapClose" class="btn" type="button">关闭</button>`,
    );

    el('btnSnapClose').addEventListener('click', closeModal);
    el('btnSnapCreate').addEventListener('click', async () => {
      const note = el<HTMLInputElement>('snapNoteInp').value.trim();
      const btn = el<HTMLButtonElement>('btnSnapCreate');
      btn.disabled = true;
      btn.textContent = '备份中...';
      try {
        await app.callServerTool({
          name: 'save_draft_snapshot',
          arguments: { project_dir: p.projectDir, note: note || undefined },
        });
        await loadSnaps();
        renderSnaps();
        showBanner('已保存全书 drafts/ 快照。');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '+ 立即备份全书 drafts/';
        showBanner(`创建快照失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });

    document.querySelectorAll<HTMLButtonElement>('[data-snap-restore]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const s = snapshots[Number(btn.dataset.snapRestore)];
        if (!s) return;
        if (!window.confirm(`确定将 drafts/ 回滚恢复至快照「${s.note}」吗？（系统会自动先为当前内容保留一份保护备份）`)) {
          return;
        }
        btn.disabled = true;
        btn.textContent = '恢复中...';
        try {
          const res = await app.callServerTool({
            name: 'restore_draft_snapshot',
            arguments: { project_dir: p.projectDir, snapshot_id: s.id },
          });
          const sc = res.structuredContent as { restoreResult?: { restoredCount: number }; activeProject?: ProjectOverview } | undefined;
          if (sc?.activeProject && state.project?.projectDir === p.projectDir) {
            state.project = sc.activeProject;
            actions.renderAll();
          }
          await loadSnaps();
          renderSnaps();
          showBanner(`已从快照恢复 ${sc?.restoreResult?.restoredCount ?? s.fileCount} 个文件，并自动生成回滚前保护存档。`);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = '回滚恢复';
          showBanner(`恢复失败：${err instanceof Error ? err.message : String(err)}`);
        }
      });
    });
  }

  openModal('全书草稿快照备份与安全回滚', '<div class="empty-state">正在读取快照记录...</div>', '<button id="btnSnapInitClose" class="btn" type="button">关闭</button>');
  el('btnSnapInitClose').addEventListener('click', closeModal);
  try {
    await loadSnaps();
    renderSnaps();
  } catch (err) {
    showBanner(`加载快照失败：${err instanceof Error ? err.message : String(err)}`);
  }
}
