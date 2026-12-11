import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

interface DiscoveredProject {
  path: string;
  name: string;
  hasStatus: boolean;
  hasDrafts: boolean;
  hasBriefs: boolean;
  draftCount: number;
  currentStage: string;
}

interface ChapterInfo {
  file: string;
  path: string;
  title: string;
  chars: number;
  hasTodoMark: boolean;
  briefPath?: string;
  briefFile?: string;
}

interface ToneFileMetric {
  file: string;
  chars?: number;
  fanan: number;
  concl_colon: number;
  dense_pause_sents: number;
  long_attr_sents: number;
  dash_per_k?: number;
  subhead_per_k?: number;
  sent_len_cv?: number | null;
  sent_len_mean?: number;
  max_link_chain: number;
  synonym_rename_candidates: number;
}

interface ToneReportData {
  files?: ToneFileMetric[];
  totals?: {
    fanan: number;
    concl_colon: number;
    dense_pause_sents: number;
    long_attr_sents: number;
    max_link_chain: number;
    synonym_rename_candidates: number;
  };
}

interface ProjectOverview {
  projectDir: string;
  projectName: string;
  currentStageId: string;
  status: {
    exists: boolean;
    path: string;
    parsed: Record<string, string>;
    raw: string;
  };
  artifacts: Record<string, boolean>;
  stats: {
    chapterCount: number;
    briefCount: number;
    totalChars: number;
    figCount: number;
    todoChapters: number;
  };
  chapters: ChapterInfo[];
  extraBriefs: Array<{ file: string; path: string; title: string }>;
  wordlists: {
    terms: { exists: boolean; count: number };
    banned: { exists: boolean; count: number };
    roster: { exists: boolean; count: number };
    required: { exists: boolean; count: number };
    aiFlavor: { exists: boolean; count: number };
    jargon: { exists: boolean; count: number };
    sources: { exists: boolean; total: number; verified: number; pending: number; unverifiable: number };
  };
  stageFiles?: Record<string, Array<{ label: string; path: string; exists: boolean }>>;
  toneSnapshots?: {
    before: ToneReportData | null;
    after: ToneReportData | null;
  };
}

interface VisualImageItem {
  path: string;
  relToDrafts: string;
  relToRoot: string;
  name: string;
  location: 'figs' | 'root';
  sizeBytes: number;
  width?: number;
  height?: number;
  thumbUrl: string | null;
  usedInChapters: string[];
}

interface VisualAssetsData {
  projectDir: string;
  images: VisualImageItem[];
  chapterCoverage: Array<{
    file: string;
    path: string;
    title: string;
    refs: Array<{ alt: string; src: string; exists: boolean }>;
  }>;
  missingRefs: Array<{ chapter: string; alt: string; src: string }>;
  coverMeta: {
    hasBookSource: boolean;
    title: string;
    subtitle: string;
    author: string;
    cover: string;
    coverArt: string;
    coverAccent: string;
    sellingPoints: string;
    coverLayout: 'editorial' | 'fullbleed';
  };
}

interface CheckResult {
  version: 'v1' | 'v2';
  exitCode: number;
  passed: boolean;
  errorCount: number;
  warningCount: number;
  issues: Array<{ level: 'ERROR' | 'WARNING' | 'INFO'; text: string }>;
  stdout: string;
  stderr: string;
  toneReport: ToneReportData | null;
}

interface SourceEntry {
  id: string;
  claim: string;
  source: string;
  status: string;
  lineNo: number;
}

interface RosterEntry {
  name: string;
  firstChapter: string;
  status: string;
  note: string;
  lineNo: number;
}

interface DeliverableFileInfo {
  kind: 'docx' | 'epub' | 'html' | 'pdf_sample' | 'pdf' | 'pdf_md';
  label: string;
  exists: boolean;
  fileName?: string;
  path?: string;
  sizeBytes?: number;
  mtime?: string;
}

interface ProjectRegistries {
  projectDir: string;
  sourcesPath: string;
  rosterPath: string;
  sources: SourceEntry[];
  roster: RosterEntry[];
  deliverables: DeliverableFileInfo[];
  coverCandidates: string[];
  defaults: {
    title: string;
    subtitle: string;
    author: string;
    slug: string;
    themes: string;
    filePrefix: string;
    cover: string;
  };
}

interface BuildStepResult {
  step: string;
  ok: boolean;
  exitCode: number;
  outputPath?: string;
  sizeBytes?: number;
  stdout: string;
  stderr: string;
}

interface BuildResult {
  target: string;
  allOk: boolean;
  steps: BuildStepResult[];
  deliverables: DeliverableFileInfo[];
}

interface StudioPayload {
  preferredVersion?: 'v1' | 'v2';
  discoveredProjects?: DiscoveredProject[];
  activeProject?: ProjectOverview | null;
  loadError?: string | null;
}

const STAGES = [
  {
    id: '0',
    code: 'Stage 0',
    name: '选题立项',
    summary: '画读者画像、选题三问自检、3–5 本对标书差评拆解、题材红线评估并输出《选题立项书》。',
    gate: '门禁：用户确认《选题立项书》后进入 Stage 1。',
  },
  {
    id: '1',
    code: 'Stage 1',
    name: '书名命名',
    summary: '输出 3–5 个备选书名（主标题+副标题+一句话卖点），并在豆瓣读书/京东图书查重。',
    gate: '门禁：用户拍板书名后进入 Stage 2。',
  },
  {
    id: '2',
    code: 'Stage 2',
    name: '目录大纲',
    summary: '确定编/章全书结构、每章主旨与预计字数；解释型题材同步输出《全书理论框架说明书》。',
    gate: '门禁：用户确认目录与大纲后进入 Stage 3。',
  },
  {
    id: '3',
    code: 'Stage 3',
    name: '样章试写',
    summary: '写第 1 章 + 另选 1 章样章，确立《写作规范卡》与 terms/banned/ai_flavor/roster/sources/required 词表。',
    gate: '门禁：用户确认口吻与体例后进入 Stage 3.5。',
  },
  {
    id: '3.5',
    code: 'Stage 3.5',
    name: '章节简报',
    summary: '为每章输出一页施工简报（含钩子、论点、案例清单、衔接句，V2 含架构单/QUD/去AI动作）。',
    gate: '门禁：用户抽查 2–3 章确认后冻结简报，进入 Stage 4。',
  },
  {
    id: '4',
    code: 'Stage 4',
    name: '全稿写作',
    summary: '按简报逐章或分编并行写完全稿至 drafts/，同步登记 sources.txt 与 roster.txt，更新 STATUS.md。',
    gate: '门禁：初稿完成后直接进入 Stage 5，写作中途不打扰用户。',
  },
  {
    id: '5',
    code: 'Stage 5',
    name: '审稿质检',
    summary: '运行 check.py 清零 ERROR，全量核对引文标记，按 31 点去 AI 味手艺改前报告→改写→复测并终稿润色。',
    gate: '门禁：ERROR 清零、引文核对闭环与润色完成后进入 Stage 6。',
  },
  {
    id: '6',
    code: 'Stage 6',
    name: '五件交付',
    summary: '确认封面与配图，先出排版样张确认，再交付 DOCX + 铜金 PDF + EPUB + 精装 HTML + 交付说明。',
    gate: '门禁：样张用户确认 + PDF/HTML/EPUB 自检全部通过后交付。',
  },
];

const ARTIFACT_ITEMS: Array<{ key: string; label: string }> = [
  { key: 'hasTopicBrief', label: '选题立项书' },
  { key: 'hasTitleList', label: '书名清单' },
  { key: 'hasOutline', label: '目录大纲' },
  { key: 'hasFramework', label: '理论框架' },
  { key: 'hasStyleCard', label: '写作规范卡' },
  { key: 'hasReviewReport', label: '审稿报告' },
  { key: 'hasDocx', label: '终稿 DOCX' },
  { key: 'hasEpub', label: 'EPUB 电子书' },
  { key: 'hasHtmlEbook', label: '精装 HTML' },
  { key: 'hasPdf', label: '铜金 PDF' },
  { key: 'hasDeliveryNote', label: '交付说明' },
];

const state: {
  version: 'v1' | 'v2';
  activeTab: 'overview' | 'chapters' | 'check' | 'registries' | 'visuals' | 'deliver';
  projects: DiscoveredProject[];
  project: ProjectOverview | null;
  selectedStageId: string | null;
  chapterSearch: string;
  checkResult: CheckResult | null;
  issueFilter: 'all' | 'ERROR' | 'WARNING';
  checking: boolean;
  canMessage: boolean;
  registries: ProjectRegistries | null;
  loadingRegistries: boolean;
  regKind: 'sources' | 'roster';
  regStatusFilter: string;
  regSearch: string;
  regAddOpen: boolean;
  visuals: VisualAssetsData | null;
  loadingVisuals: boolean;
  coverForm: {
    cover: string;
    coverArt: string;
    coverAccent: string;
    sellingPoints: string;
    coverLayout: 'editorial' | 'fullbleed';
  };
  deliverForm: {
    title: string;
    subtitle: string;
    author: string;
    filePrefix: string;
    slug: string;
    htmlPreset: 'song' | 'magazine' | 'business' | 'warm';
    pageSize: 'a4' | 'b5' | '16k';
    cover: string;
    stripCites: boolean;
    regenPdfMd: boolean;
  };
  buildingTarget: string | null;
  buildResult: BuildResult | null;
} = {
  version: 'v2',
  activeTab: 'overview',
  projects: [],
  project: null,
  selectedStageId: null,
  chapterSearch: '',
  checkResult: null,
  issueFilter: 'all',
  checking: false,
  canMessage: false,
  registries: null,
  loadingRegistries: false,
  regKind: 'sources',
  regStatusFilter: 'all',
  regSearch: '',
  regAddOpen: false,
  visuals: null,
  loadingVisuals: false,
  coverForm: {
    cover: '',
    coverArt: '',
    coverAccent: '',
    sellingPoints: '',
    coverLayout: 'editorial',
  },
  deliverForm: {
    title: '',
    subtitle: '',
    author: '',
    filePrefix: '',
    slug: '',
    htmlPreset: 'song',
    pageSize: 'a4',
    cover: '',
    stripCites: true,
    regenPdfMd: false,
  },
  buildingTarget: null,
  buildResult: null,
};

const app = new App({ name: '非虚构畅销书创作工坊', version: '0.2.0' }, {});

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showBanner(msg: string | null) {
  const box = el('bannerMsg');
  const txt = el('bannerText');
  if (!msg) {
    box.classList.add('hidden');
    txt.textContent = '';
    return;
  }
  txt.textContent = msg;
  box.classList.remove('hidden');
}

function toFileUri(winOrPosixPath: string): string {
  const normalized = winOrPosixPath.replace(/\\/g, '/');
  if (/^[A-Za-z]:\//.test(normalized)) {
    return `file:///${normalized}`;
  }
  return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
}

async function openFileInAuxPane(filePath: string) {
  try {
    const res = (await app.request(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri: toFileUri(filePath) },
      } as unknown as Parameters<typeof app.request>[0],
      z.object({ isError: z.boolean().optional() }).passthrough() as unknown as Parameters<typeof app.request>[1],
    )) as { isError?: boolean } | undefined;
    if (res?.isError) {
      showBanner(`当前视图不支持侧边栏打开文件：${filePath}`);
    }
  } catch {
    showBanner(`打开文件失败（当前宿主可能不支持 fileView 侧边栏）：${filePath}`);
  }
}

async function sendPromptToChat(text: string) {
  if (!state.canMessage) {
    showBanner('当前为全局视图，无所属对话；请在会话内打开本面板以直接发送创作指令。');
    return;
  }
  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text }],
    });
    showBanner('已将指令发送至当前对话。');
  } catch (err) {
    showBanner(`发送消息失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/* ==================== 模态框、立项向导与内嵌编辑器 ==================== */
function closeModal() {
  el('modalBackdrop').classList.add('hidden');
  el('modalBody').innerHTML = '';
  el('modalFoot').innerHTML = '';
}

function openModal(title: string, bodyHtml: string, footHtml: string) {
  el('modalTitle').textContent = title;
  el('modalBody').innerHTML = bodyHtml;
  el('modalFoot').innerHTML = footHtml;
  el('modalBackdrop').classList.remove('hidden');
}

async function openInlineEditor(filePath: string, displayTitle: string) {
  if (!state.project) return;
  try {
    const res = await app.callServerTool({
      name: 'read_project_file',
      arguments: { project_dir: state.project.projectDir, file_path: filePath },
    });
    const sc = res.structuredContent as { filePath: string; relPath: string; exists: boolean; content: string } | undefined;
    if (!sc) return;

    openModal(
      `${displayTitle} · ${sc.relPath}`,
      `
        <div class="subbar" style="margin-bottom:0;">
          <span class="badge">${sc.exists ? '已存在文件' : '新建文件 (保存后创建)'}</span>
          <span id="editorCharCount" class="badge">${sc.content.replace(/\s+/g, '').length.toLocaleString('zh-CN')} 字</span>
        </div>
        <textarea id="inlineEditorArea" class="textarea" spellcheck="false">${escapeHtml(sc.content)}</textarea>
      `,
      `
        <button id="btnEditorAux" class="btn" type="button">在侧边栏打开</button>
        <button id="btnEditorCancel" class="btn" type="button">取消</button>
        <button id="btnEditorSave" class="btn btn-primary" type="button">保存修改</button>
      `,
    );

    const area = el<HTMLTextAreaElement>('inlineEditorArea');
    area.addEventListener('input', () => {
      el('editorCharCount').textContent = `${area.value.replace(/\s+/g, '').length.toLocaleString('zh-CN')} 字`;
    });
    el('btnEditorCancel').addEventListener('click', closeModal);
    el('btnEditorAux').addEventListener('click', () => openFileInAuxPane(sc.filePath));
    el('btnEditorSave').addEventListener('click', async () => {
      const btn = el<HTMLButtonElement>('btnEditorSave');
      btn.disabled = true;
      btn.textContent = '保存中...';
      try {
        await app.callServerTool({
          name: 'save_project_file',
          arguments: {
            project_dir: state.project!.projectDir,
            file_path: sc.filePath,
            content: area.value,
          },
        });
        closeModal();
        showBanner(`已保存 ${sc.relPath}`);
        await loadProject(state.project!.projectDir);
      } catch (err) {
        showBanner(`保存失败：${err instanceof Error ? err.message : String(err)}`);
        btn.disabled = false;
        btn.textContent = '保存修改';
      }
    });
  } catch (err) {
    showBanner(`读取文件失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function guessNewBookBaseDir(): string {
  const samplePath = state.project?.projectDir || state.projects[0]?.path || '';
  if (samplePath) {
    const idx = Math.max(samplePath.lastIndexOf('\\'), samplePath.lastIndexOf('/'));
    if (idx > 0) return samplePath.slice(0, idx);
  }
  return 'd:\\玄学\\books';
}

function toAsciiSlug(text: string): string {
  const ascii = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii.length >= 3) return ascii.slice(0, 32);
  return `book-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
}

function openNewBookWizard() {
  let wizardVer: 'v1' | 'v2' = state.version;
  let currentBaseDir = guessNewBookBaseDir();
  let folderName = `book-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
  let folderEdited = false;
  let browserOpen = false;
  let mkdirOpen = false;
  let dirState: { currentDir: string; parentDir: string | null; drives: string[]; subdirs: Array<{ name: string; path: string; isBook: boolean }> } | null = null;

  const joinPath = (base: string, sub: string) => {
    const cleanBase = base.replace(/[\\/]+$/, '');
    const sep = cleanBase.includes('\\') || /^[A-Za-z]:/.test(cleanBase) ? '\\' : '/';
    if (!sub.trim()) return cleanBase || sep;
    return `${cleanBase}${sep}${sub.trim()}`;
  };

  openModal(
    '发起新书创作（版本选择门 + 立项）',
    `
      <div class="field">
        <label>1. 选择创作技能版本（版本选择门，选定后全程锁定）</label>
        <div class="ver-grid">
          <button id="wizVerV2" class="ver-card ${wizardVer === 'v2' ? 'selected' : ''}" type="button">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <strong>V2 四源融合版</strong>
              <span class="badge badge-copper">推荐</span>
            </div>
            <div style="font-size:11px; color:var(--color-text-secondary);">31 点全量去 AI 味、check.py 结构级检测、叙事结构单与终稿润色、严禁自加求助提示。</div>
          </button>
          <button id="wizVerV1" class="ver-card ${wizardVer === 'v1' ? 'selected' : ''}" type="button">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <strong>V1 经典版</strong>
              <span class="badge">2026-11-03</span>
            </div>
            <div style="font-size:11px; color:var(--color-text-secondary);">基础去 AI 味 20 组与传统 Stage 0–6 标准流水线。</div>
          </button>
        </div>
      </div>

      <div class="field">
        <label>2. 创作需求与核心设定（用一段话描述选题方向、目标读者、想解决的问题或核心约束）</label>
        <textarea id="wizBrief" class="textarea-brief" placeholder="例如：我想写一本给 30–40 岁职场人的专注力与精力重建指南，解决“每天很忙却没产出”的焦虑；要求全书不编造虚拟人物，全部基于公开研究与真实方法拆解，体量约 10–12 万字。"></textarea>
      </div>

      <div class="field">
        <label>3. 选择项目存放目录（选定基准文件夹 + 新建子文件夹名；提交时自动创建目录）</label>
        <div class="project-bar">
          <input id="wizBaseDir" class="input input-path" type="text" value="${escapeHtml(currentBaseDir)}" title="上级基准目录" />
          <input id="wizFolderName" class="input" type="text" value="${escapeHtml(folderName)}" style="width:170px;" placeholder="新书文件夹名(可留空)" />
          <button id="wizToggleBrowse" class="btn" type="button">浏览/新建目录</button>
        </div>
        <div style="font-size:11px; color:var(--color-text-secondary); margin-top:2px;">
          将初始化至：<code id="wizFullPreview">${escapeHtml(joinPath(currentBaseDir, folderName))}</code>
        </div>
        <div id="wizDirBrowser" class="dir-browser hidden"></div>
      </div>
    `,
    `
      <button id="wizCancel" class="btn" type="button">取消</button>
      ${
        state.canMessage
          ? `<button id="wizInitOnly" class="btn" type="button">仅创建项目</button>
             <button id="wizStartChat" class="btn btn-primary" type="button">创建并启动 Stage 0 立项</button>`
          : `<button id="wizInitOnly" class="btn btn-primary" type="button">创建新书项目并生成启动指令</button>`
      }
    `,
  );

  const syncVerCards = () => {
    el('wizVerV2').classList.toggle('selected', wizardVer === 'v2');
    el('wizVerV1').classList.toggle('selected', wizardVer === 'v1');
  };
  el('wizVerV2').addEventListener('click', () => { wizardVer = 'v2'; syncVerCards(); });
  el('wizVerV1').addEventListener('click', () => { wizardVer = 'v1'; syncVerCards(); });

  const syncPreview = () => {
    currentBaseDir = el<HTMLInputElement>('wizBaseDir').value.trim() || currentBaseDir;
    folderName = el<HTMLInputElement>('wizFolderName').value.trim();
    el('wizFullPreview').textContent = joinPath(currentBaseDir, folderName);
  };

  el<HTMLInputElement>('wizBaseDir').addEventListener('input', syncPreview);
  el<HTMLInputElement>('wizFolderName').addEventListener('input', () => {
    folderEdited = true;
    syncPreview();
  });
  el<HTMLTextAreaElement>('wizBrief').addEventListener('input', (e) => {
    if (!folderEdited) {
      const val = (e.target as HTMLTextAreaElement).value.trim();
      if (val) {
        const slug = toAsciiSlug(val);
        el<HTMLInputElement>('wizFolderName').value = slug;
        syncPreview();
      }
    }
  });

  const renderDirBrowser = () => {
    const box = el('wizDirBrowser');
    if (!browserOpen) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    if (!dirState) {
      box.innerHTML = `<div style="font-size:11px; color:var(--color-text-secondary);">正在读取本地目录...</div>`;
      return;
    }
    const ds = dirState;
    box.innerHTML = `
      <div class="subbar" style="margin-bottom:0;">
        <div class="controls">
          ${ds.drives.map((d) => `<button class="dir-chip" data-nav-dir="${escapeHtml(d)}" type="button">${escapeHtml(d)}</button>`).join('')}
          ${ds.parentDir ? `<button class="dir-chip" data-nav-dir="${escapeHtml(ds.parentDir)}" type="button">↑ 上一级</button>` : ''}
        </div>
        <div class="controls">
          <button id="wizMkdirToggle" class="btn" type="button" style="min-height:24px; padding:2px 8px;">+ 新建文件夹</button>
          <button id="wizUseCurDir" class="btn btn-primary" type="button" style="min-height:24px; padding:2px 8px;">选定当前目录</button>
        </div>
      </div>
      ${
        mkdirOpen
          ? `
        <div class="project-bar" style="margin-top:2px;">
          <input id="wizNewFolderInput" class="input" type="text" style="flex:1 1 160px;" placeholder="输入要在当前目录新建的文件夹名称" />
          <button id="wizMkdirSubmit" class="btn btn-primary" type="button" style="min-height:26px; padding:3px 9px;">创建并进入</button>
          <button id="wizMkdirCancel" class="btn" type="button" style="min-height:26px; padding:3px 9px;">取消</button>
        </div>
      `
          : ''
      }
      <div style="font-size:11px; color:var(--color-text-secondary); word-break:break-all;">当前：<code>${escapeHtml(ds.currentDir)}</code></div>
      <div class="dir-list">
        ${
          ds.subdirs.length > 0
            ? ds.subdirs
                .map(
                  (s) =>
                    `<button class="dir-chip" data-nav-dir="${escapeHtml(s.path)}" type="button" title="${s.isBook ? '已包含书籍项目' : '点击进入'}">
                      📁 ${escapeHtml(s.name)}${s.isBook ? ' · 书' : ''}
                    </button>`,
                )
                .join('')
            : `<span style="font-size:11px; color:var(--color-text-secondary);">该目录下暂无子文件夹</span>`
        }
      </div>
    `;

    box.querySelectorAll<HTMLButtonElement>('[data-nav-dir]').forEach((btn) => {
      btn.addEventListener('click', () => loadDirListing(btn.dataset.navDir || ''));
    });
    el('wizMkdirToggle').addEventListener('click', () => {
      mkdirOpen = !mkdirOpen;
      renderDirBrowser();
      if (mkdirOpen) {
        const inp = document.getElementById('wizNewFolderInput') as HTMLInputElement | null;
        if (inp) inp.focus();
      }
    });
    if (mkdirOpen) {
      el('wizMkdirCancel').addEventListener('click', () => {
        mkdirOpen = false;
        renderDirBrowser();
      });
      el('wizMkdirSubmit').addEventListener('click', async () => {
        const name = el<HTMLInputElement>('wizNewFolderInput').value.trim();
        if (!name) {
          showBanner('请输入要新建的文件夹名称。');
          return;
        }
        try {
          const res = await app.callServerTool({
            name: 'create_dir',
            arguments: { parent_dir: ds.currentDir, folder_name: name },
          });
          const sc = res.structuredContent as (typeof dirState & { createdDir?: string }) | undefined;
          if (sc) {
            dirState = {
              currentDir: sc.currentDir,
              parentDir: sc.parentDir,
              drives: sc.drives,
              subdirs: sc.subdirs,
            };
            mkdirOpen = false;
            el<HTMLInputElement>('wizBaseDir').value = sc.currentDir;
            syncPreview();
            renderDirBrowser();
            showBanner(`已新建并进入目录：${sc.currentDir}`);
          }
        } catch (err) {
          showBanner(`新建文件夹失败：${err instanceof Error ? err.message : String(err)}`);
        }
      });
    }
    el('wizUseCurDir').addEventListener('click', () => {
      el<HTMLInputElement>('wizBaseDir').value = ds.currentDir;
      syncPreview();
      browserOpen = false;
      renderDirBrowser();
    });
  };

  const loadDirListing = async (target?: string) => {
    try {
      const res = await app.callServerTool({
        name: 'browse_dirs',
        arguments: target ? { target_dir: target } : {},
      });
      const sc = res.structuredContent as typeof dirState | undefined;
      if (sc) {
        dirState = sc;
        el<HTMLInputElement>('wizBaseDir').value = sc.currentDir;
        syncPreview();
        renderDirBrowser();
      }
    } catch (err) {
      showBanner(`读取目录失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  el('wizToggleBrowse').addEventListener('click', () => {
    browserOpen = !browserOpen;
    renderDirBrowser();
    if (browserOpen) loadDirListing(el<HTMLInputElement>('wizBaseDir').value.trim());
  });

  el('wizCancel').addEventListener('click', closeModal);

  const submitWizard = async (sendChat: boolean) => {
    const brief = el<HTMLTextAreaElement>('wizBrief').value.trim();
    const targetDir = joinPath(
      el<HTMLInputElement>('wizBaseDir').value.trim(),
      el<HTMLInputElement>('wizFolderName').value.trim(),
    );

    if (!brief) {
      showBanner('请填写一段创作需求与核心设定。');
      return;
    }
    if (!targetDir) {
      showBanner('请指定有效的项目存放目录。');
      return;
    }

    const btnA = el<HTMLButtonElement>('wizInitOnly');
    const btnB = document.getElementById('wizStartChat') as HTMLButtonElement | null;
    btnA.disabled = true;
    if (btnB) btnB.disabled = true;

    try {
      const res = await app.callServerTool({
        name: 'init_book_project',
        arguments: {
          project_dir: targetDir,
          version: wizardVer,
          brief,
        },
      });
      const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
      if (sc?.activeProject) {
        state.version = wizardVer;
        state.project = sc.activeProject;
        state.registries = null;
        state.visuals = null;
        state.checkResult = null;
        state.selectedStageId = '0';
        if (!state.projects.some((p) => p.path === sc.activeProject!.projectDir)) {
          state.projects.unshift({
            path: sc.activeProject.projectDir,
            name: sc.activeProject.projectName,
            hasStatus: true,
            hasDrafts: false,
            hasBriefs: false,
            draftCount: 0,
            currentStage: 'Stage 0 选题立项',
          });
        }
      }

      const stage0Prompt = [
        `我已选定【${wizardVer.toUpperCase()}】版本并在创作工坊初始化了新书项目（跳过版本选择门，直接按 ${wizardVer.toUpperCase()} 执行 Stage 0 选题立项）：`,
        `- 项目目录：${targetDir}`,
        `- 创作需求与核心设定：${brief}`,
        `请读取该目录下的 STATUS.md 与 topic-brief.md，完成 Stage 0 读者画像、选题三问自检、3–5 本同类书对标（豆瓣/京东差评区拆解）及题材红线判定，并更新 topic-brief.md 与 STATUS.md 供我确认。`,
      ].join('\n');

      renderAll();

      if (sendChat && state.canMessage) {
        closeModal();
        await sendPromptToChat(stage0Prompt);
      } else if (!state.canMessage) {
        // 全局视图没有所属对话：展示创建结果与一键复制指令
        openModal(
          '新书项目骨架已就绪',
          `
            <div class="toast">
              <span>项目已创建于：<code>${escapeHtml(targetDir)}</code>（版本 ${wizardVer.toUpperCase()}）</span>
            </div>
            <div class="field">
              <label>当前为全局面板视图（无绑定对话），可复制下方指令粘贴到任意对话窗口直接开始 Stage 0：</label>
              <textarea id="wizCopyPrompt" class="textarea-brief" readonly>${escapeHtml(stage0Prompt)}</textarea>
            </div>
          `,
          `
            <button id="wizCopyBtn" class="btn btn-primary" type="button">复制启动指令</button>
            <button id="wizDoneClose" class="btn" type="button">完成</button>
          `,
        );
        el('wizCopyBtn').addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(stage0Prompt);
            el('wizCopyBtn').textContent = '已复制到剪贴板 ✓';
          } catch {
            el<HTMLTextAreaElement>('wizCopyPrompt').select();
            document.execCommand('copy');
            el('wizCopyBtn').textContent = '已复制 ✓';
          }
        });
        el('wizDoneClose').addEventListener('click', closeModal);
      } else {
        closeModal();
        showBanner(`已创建新书项目骨架（${targetDir}）`);
      }
    } catch (err) {
      showBanner(`创建新书项目失败：${err instanceof Error ? err.message : String(err)}`);
      btnA.disabled = false;
      if (btnB) btnB.disabled = false;
    }
  };

  el('wizInitOnly').addEventListener('click', () => submitWizard(false));
  const btnChat = document.getElementById('wizStartChat');
  if (btnChat) btnChat.addEventListener('click', () => submitWizard(true));
}

/* ==================== 悬浮 Tooltip 控制 ==================== */
function hideTooltip() {
  el('chartTooltip').classList.remove('visible');
}

function showTooltip(clientX: number, clientY: number, htmlContent: string) {
  const tip = el('chartTooltip');
  tip.innerHTML = htmlContent;
  tip.classList.add('visible');
  const rect = tip.getBoundingClientRect();
  const pad = 12;
  let left = clientX + 12;
  let top = clientY - rect.height - 10;
  if (left + rect.width + pad > window.innerWidth) {
    left = Math.max(pad, clientX - rect.width - 12);
  }
  if (top < pad) {
    top = Math.min(window.innerHeight - rect.height - pad, clientY + 14);
  }
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function bindChartTooltips(root: HTMLElement) {
  root.querySelectorAll<SVGElement | HTMLElement>('[data-tip]').forEach((node) => {
    node.addEventListener('mouseenter', (e) => {
      const me = e as MouseEvent;
      const tipHtml = node.getAttribute('data-tip');
      if (tipHtml) showTooltip(me.clientX, me.clientY, tipHtml);
    });
    node.addEventListener('mousemove', (e) => {
      const me = e as MouseEvent;
      const tipHtml = node.getAttribute('data-tip');
      if (tipHtml) showTooltip(me.clientX, me.clientY, tipHtml);
    });
    node.addEventListener('mouseleave', hideTooltip);
  });
}

/* ==================== SVG 图表生成器 ==================== */
function buildChapterBarsSvg(chapters: ChapterInfo[]): string {
  if (chapters.length === 0) {
    return `<div class="empty-state" style="padding:18px;">暂无 drafts/ 章节数据</div>`;
  }

  const maxChars = Math.max(...chapters.map((c) => c.chars), 1000);
  const avgChars = Math.round(chapters.reduce((acc, c) => acc + c.chars, 0) / chapters.length);
  const width = Math.max(460, chapters.length * 34 + 54);
  const height = 180;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const step = plotW / chapters.length;
  const barW = Math.min(26, Math.max(10, step * 0.62));

  const gridLevels = [0, 0.5, 1];
  const grids = gridLevels
    .map((ratio) => {
      const y = padT + plotH * (1 - ratio);
      const val = Math.round(maxChars * ratio);
      const label = val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(val);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="var(--color-border-primary, #e2e5ea)" stroke-dasharray="3,3" stroke-width="1" />
        <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--color-text-secondary, #57606a)">${label}</text>
      `;
    })
    .join('');

  const avgY = padT + plotH * (1 - avgChars / maxChars);
  const avgLine = `
    <line x1="${padL}" y1="${avgY.toFixed(1)}" x2="${width - padR}" y2="${avgY.toFixed(1)}" stroke="var(--copper)" stroke-dasharray="5,3" stroke-width="1.2" opacity="0.85" />
    <text x="${width - padR}" y="${(avgY - 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--copper)" font-weight="600">均 ${avgChars.toLocaleString('zh-CN')} 字</text>
  `;

  const bars = chapters
    .map((c, idx) => {
      const h = Math.max(4, (c.chars / maxChars) * plotH);
      const x = padL + idx * step + (step - barW) / 2;
      const y = padT + plotH - h;
      const fill = c.hasTodoMark ? 'var(--warn)' : 'var(--copper)';
      const shortLabel = `${idx + 1}`;
      const tipHtml = `
        <strong>${escapeHtml(c.title)}</strong><br/>
        字数：${c.chars.toLocaleString('zh-CN')} 字<br/>
        文件：${escapeHtml(c.file)}${c.hasTodoMark ? '<br/><span style="color:var(--warn)">含 [待核实] 标记</span>' : ''}<br/>
        <span style="opacity:0.75">点击打开文稿</span>
      `;
      return `
        <g>
          <rect
            class="bar-rect"
            data-open-chapter="${idx}"
            data-tip="${escapeHtml(tipHtml)}"
            x="${x.toFixed(1)}"
            y="${y.toFixed(1)}"
            width="${barW.toFixed(1)}"
            height="${h.toFixed(1)}"
            rx="4"
            fill="${fill}"
          />
          <text x="${(x + barW / 2).toFixed(1)}" y="${height - 14}" text-anchor="middle" font-size="10" fill="var(--color-text-secondary, #57606a)">${shortLabel}</text>
        </g>
      `;
    })
    .join('');

  return `
    <div style="width:100%; overflow-x:auto;">
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="min-width:${Math.min(width, 420)}px; height:180px;">
        ${grids}
        ${bars}
        ${avgLine}
      </svg>
    </div>
  `;
}

function buildSourcesDonutSvg(sources: ProjectOverview['wordlists']['sources']): string {
  const total = sources.total;
  const size = 116;
  const r = 42;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;

  if (!sources.exists || total === 0) {
    return `
      <div class="donut-wrap">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--color-border-primary, #e2e5ea)" stroke-width="12" />
          <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" fill="var(--color-text-secondary, #57606a)">0 条</text>
        </svg>
        <div class="donut-legend">
          <div style="font-size:12px; color:var(--color-text-secondary, #57606a);">暂未登记 sources.txt 来源条目。</div>
        </div>
      </div>
    `;
  }

  const segments = [
    { label: '已核实', count: sources.verified, color: 'var(--ok)' },
    { label: '待核实', count: sources.pending, color: 'var(--warn)' },
    { label: '无法核实', count: sources.unverifiable, color: 'var(--err)' },
  ];

  let offset = 0;
  const arcs = segments
    .filter((s) => s.count > 0)
    .map((s) => {
      const len = (s.count / total) * circumference;
      const tip = `${s.label}：${s.count} 条 (${Math.round((s.count / total) * 100)}%)`;
      const arc = `
        <circle
          cx="${cx}" cy="${cy}" r="${r}"
          fill="none"
          stroke="${s.color}"
          stroke-width="12"
          stroke-dasharray="${len.toFixed(2)} ${(circumference - len).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"
          data-tip="${escapeHtml(tip)}"
          style="cursor:default; transition: stroke-dasharray 450ms var(--ease);"
        />
      `;
      offset += len;
      return arc;
    })
    .join('');

  const pct = Math.round((sources.verified / total) * 100);
  return `
    <div class="donut-wrap">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex-shrink:0;">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--color-background-secondary, #eef1f5)" stroke-width="12" />
        ${arcs}
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="16" font-weight="700" fill="var(--color-text-primary, #1f2328)">${pct}%</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="var(--color-text-secondary, #57606a)">已核实</text>
      </svg>
      <div class="donut-legend">
        ${segments
          .map(
            (s) => `
          <div class="legend-row">
            <span class="legend-left"><span class="swatch" style="background:${s.color}"></span>${escapeHtml(s.label)}</span>
            <strong>${s.count}</strong>
          </div>
        `,
          )
          .join('')}
        <div class="legend-row" style="border-top:1px solid var(--color-border-primary, #e2e5ea); padding-top:4px; margin-top:2px;">
          <span class="legend-left">合计登记</span>
          <strong>${total} 条</strong>
        </div>
      </div>
    </div>
  `;
}

function buildToneTotalsSvg(
  current: ToneReportData,
  baseline?: ToneReportData | null,
): string {
  const t = current.totals;
  if (!t) return '';
  const b = baseline?.totals;

  const metrics: Array<{ key: keyof NonNullable<ToneReportData['totals']>; label: string }> = [
    { key: 'fanan', label: '翻案腔' },
    { key: 'concl_colon', label: '结论冒号' },
    { key: 'dense_pause_sents', label: '顿号过密句' },
    { key: 'long_attr_sents', label: '前置定语长句' },
    { key: 'max_link_chain', label: '最长衔接连环' },
    { key: 'synonym_rename_candidates', label: '同义重命名候选' },
  ];

  const maxVal = Math.max(
    1,
    ...metrics.map((m) => Math.max(t[m.key] ?? 0, b ? b[m.key] ?? 0 : 0)),
  );

  const rowH = b ? 36 : 28;
  const width = 460;
  const height = metrics.length * rowH + 14;
  const labelW = 112;
  const rightPad = 56;
  const barMaxW = width - labelW - rightPad;

  const rows = metrics
    .map((m, idx) => {
      const curVal = t[m.key] ?? 0;
      const baseVal = b ? b[m.key] ?? 0 : null;
      const y = idx * rowH + 8;
      const curW = curVal === 0 ? 2 : Math.max(6, (curVal / maxVal) * barMaxW);
      const curColor = curVal === 0 ? 'var(--ok)' : 'var(--copper)';

      if (baseVal !== null) {
        const baseW = baseVal === 0 ? 2 : Math.max(6, (baseVal / maxVal) * barMaxW);
        const delta = curVal - baseVal;
        const deltaText = delta === 0 ? '±0' : delta > 0 ? `+${delta}` : `${delta}`;
        const tip = `${m.label}：改前 ${baseVal} → 改后 ${curVal} (${deltaText})`;
        return `
          <g data-tip="${escapeHtml(tip)}" style="cursor:default;">
            <text x="${labelW - 8}" y="${y + 15}" text-anchor="end" font-size="11" fill="var(--color-text-secondary, #57606a)">${m.label}</text>
            <rect x="${labelW}" y="${y + 2}" width="${baseW.toFixed(1)}" height="9" rx="4" fill="var(--slate)" opacity="0.4" />
            <rect x="${labelW}" y="${y + 14}" width="${curW.toFixed(1)}" height="10" rx="4" fill="${curColor}" />
            <text x="${labelW + Math.max(baseW, curW) + 8}" y="${y + 20}" font-size="11" font-weight="600" fill="var(--color-text-primary, #1f2328)">${baseVal} → ${curVal}</text>
          </g>
        `;
      }

      const tip = `${m.label}：${curVal}`;
      return `
        <g data-tip="${escapeHtml(tip)}" style="cursor:default;">
          <text x="${labelW - 8}" y="${y + 15}" text-anchor="end" font-size="11" fill="var(--color-text-secondary, #57606a)">${m.label}</text>
          <rect x="${labelW}" y="${y + 5}" width="${barMaxW}" height="12" rx="5" fill="var(--color-background-secondary, #eef1f5)" />
          <rect x="${labelW}" y="${y + 5}" width="${curW.toFixed(1)}" height="12" rx="5" fill="${curColor}" />
          <text x="${labelW + curW + 8}" y="${y + 15}" font-size="11" font-weight="600" fill="var(--color-text-primary, #1f2328)">${curVal}</text>
        </g>
      `;
    })
    .join('');

  return `
    <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="height:${height}px;">
      ${rows}
    </svg>
  `;
}

function buildCvSparklineSvg(files: ToneFileMetric[]): string {
  const valid = files.filter((f) => typeof f.sent_len_cv === 'number' && f.sent_len_cv !== null);
  if (valid.length === 0) {
    return `<div class="empty-state" style="padding:16px;">暂无分章句长 CV 数据</div>`;
  }

  const width = Math.max(420, valid.length * 30 + 60);
  const height = 166;
  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxCv = Math.max(0.85, ...valid.map((f) => f.sent_len_cv ?? 0));
  const minCv = 0;

  const yFor = (v: number) => padT + plotH * (1 - (v - minCv) / (maxCv - minCv));
  const xFor = (i: number) => (valid.length === 1 ? padL + plotW / 2 : padL + (i / (valid.length - 1)) * plotW);

  const refY = yFor(0.54);
  const pts = valid.map((f, i) => ({
    x: xFor(i),
    y: yFor(f.sent_len_cv ?? 0),
    f,
    idx: i,
  }));

  const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaD = `${pathD} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  return `
    <div style="width:100%; overflow-x:auto;">
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="min-width:${Math.min(width, 380)}px; height:166px;">
        <line x1="${padL}" y1="${refY.toFixed(1)}" x2="${width - padR}" y2="${refY.toFixed(1)}" stroke="var(--ok)" stroke-dasharray="4,3" stroke-width="1.2" />
        <text x="${width - padR}" y="${(refY - 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--ok)" font-weight="600">人类参考 ≈ 0.54</text>
        <path d="${areaD}" fill="var(--copper-soft)" />
        <path d="${pathD}" fill="none" stroke="var(--copper)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        ${pts
          .map((p) => {
            const cv = (p.f.sent_len_cv ?? 0).toFixed(2);
            const tip = `
              <strong>${escapeHtml(p.f.file)}</strong><br/>
              句长变异系数 CV：${cv}<br/>
              平均句长：${p.f.sent_len_mean ?? '-'} 字<br/>
              小标题密度：${p.f.subhead_per_k ?? '-'} 个/千字
            `;
            return `
              <g data-tip="${escapeHtml(tip)}" style="cursor:pointer;">
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="var(--color-background-primary, #fff)" stroke="var(--copper)" stroke-width="2" />
                <text x="${p.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="10" fill="var(--color-text-secondary, #57606a)">${p.idx + 1}</text>
              </g>
            `;
          })
          .join('')}
      </svg>
    </div>
  `;
}

/* ==================== 流水线与顶部状态 ==================== */
function renderPipeline() {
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

function renderStageDetail() {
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

  box.classList.remove('hidden');
  box.innerHTML = `
    <div style="flex:1 1 280px; min-width:0;">
      <div style="font-weight:600; margin-bottom:2px;">${escapeHtml(st.code)} · ${escapeHtml(st.name)}</div>
      <div style="font-size:12px; color:var(--color-text-secondary, #57606a);">${escapeHtml(st.summary)}</div>
      <div style="font-size:11px; color:var(--copper); margin-top:3px; font-weight:500;">${escapeHtml(st.gate)}</div>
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
    </div>
    <div class="controls">
      ${
        state.canMessage && state.project
          ? `<button id="btnConfirmGate" class="btn btn-primary" type="button">确认本阶段通过</button>
             <button id="btnAskStage" class="btn" type="button">让 AI 推进/核对</button>`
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

  const btnAsk = document.getElementById('btnAskStage');
  if (btnAsk && state.project) {
    btnAsk.addEventListener('click', () => {
      sendPromptToChat(
        `请针对书籍项目 ${state.project!.projectDir}（${state.version.toUpperCase()}）检查或推进 ${st.code}（${st.name}）。`,
      );
    });
  }

  const btnGate = document.getElementById('btnConfirmGate');
  if (btnGate && state.project) {
    btnGate.addEventListener('click', () => {
      sendPromptToChat(
        `我已在创作工坊确认 ${state.project!.projectDir} 的 ${st.code}（${st.name}）门禁通过，请更新 STATUS.md 并进入下一阶段。`,
      );
    });
  }
}

function renderTopState() {
  el('btnV1').classList.toggle('active', state.version === 'v1');
  el('btnV2').classList.toggle('active', state.version === 'v2');

  const btnNew = el<HTMLButtonElement>('btnNewBook');
  btnNew.disabled = false;
  btnNew.title = '在工作台内填写立项信息并初始化新书项目';

  const badge = el('stageBadge');
  if (state.project) {
    badge.textContent = `${state.project.projectName} · Stage ${state.project.currentStageId}`;
    badge.className = 'badge badge-copper';
    el<HTMLInputElement>('projectPathInput').value = state.project.projectDir;
  } else {
    badge.textContent = '未加载项目';
    badge.className = 'badge';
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
function renderOverviewTab() {
  const root = el('tab-overview');
  const p = state.project;
  if (!p) {
    root.innerHTML = `
      <div class="empty-state">
        <div style="font-size: 14px; font-weight: 600; margin-bottom: 6px;">暂未检测到书籍项目</div>
        <div>请在上方输入已有书籍目录路径加载，或点击右上角“发起新书创作”启动选题立项。</div>
      </div>
    `;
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
    <div class="kpi-grid">
      <div class="kpi-box">
        <div class="kpi-label">初稿 / 简报章节</div>
        <div class="kpi-val">${p.stats.chapterCount} <span style="font-size:13px; font-weight:500; color:var(--color-text-secondary);">/ ${p.stats.briefCount}</span></div>
        <div class="kpi-sub">章均 ${avgChars.toLocaleString('zh-CN')} 字</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">全书累计字数</div>
        <div class="kpi-val">${p.stats.totalChars.toLocaleString('zh-CN')}</div>
        <div class="kpi-sub">约 ${(p.stats.totalChars / 10000).toFixed(2)} 万字</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">待核实 / 配图数</div>
        <div class="kpi-val">${p.stats.todoChapters} <span style="font-size:13px; font-weight:500; color:var(--color-text-secondary);">/ ${p.stats.figCount}</span></div>
        <div class="kpi-sub">${p.stats.todoChapters > 0 ? '有章节含 [待核实]' : '正文无 [待核实] 残留'}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">产物完备度</div>
        <div class="kpi-val">${readyCount} <span style="font-size:13px; font-weight:500; color:var(--color-text-secondary);">/ ${ARTIFACT_ITEMS.length}</span></div>
        <div class="kpi-sub">${Math.round((readyCount / ARTIFACT_ITEMS.length) * 100)}% 已落盘</div>
      </div>
    </div>

    <div class="dash-grid">
      <div class="subcard">
        <div class="subcard-title">
          <span>分章字数分布（点击柱条打开文稿）</span>
          <span class="badge">${p.chapters.length} 篇</span>
        </div>
        ${buildChapterBarsSvg(p.chapters)}
      </div>

      <div class="subcard">
        <div class="subcard-title">
          <span>来源核实闭环 (sources.txt)</span>
          <span class="badge">${wl.sources.total} 条</span>
        </div>
        ${buildSourcesDonutSvg(wl.sources)}
      </div>
    </div>

    <div class="subcard" style="margin-bottom: 12px;">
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

    <div class="subbar" style="margin-bottom:8px;">
      <strong>STATUS.md 状态摘要</strong>
      ${
        p.status.exists
          ? `<button class="btn" id="btnOpenStatus" type="button">打开 STATUS.md</button>`
          : `<span class="badge badge-warn">项目根目录暂无 STATUS.md</span>`
      }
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
  `;

  if (p.status.exists) {
    el('btnOpenStatus').addEventListener('click', () => openFileInAuxPane(p.status.path));
  }

  root.querySelectorAll<SVGElement>('[data-open-chapter]').forEach((rect) => {
    rect.addEventListener('click', () => {
      const idx = Number(rect.getAttribute('data-open-chapter'));
      const ch = p.chapters[idx];
      if (ch) openFileInAuxPane(ch.path);
    });
  });

  bindChartTooltips(root);
}

/* ==================== Tab 2: 章节与简报 ==================== */
function renderChaptersTab() {
  const root = el('tab-chapters');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目。</div>`;
    return;
  }

  if (p.chapters.length === 0 && p.extraBriefs.length === 0) {
    root.innerHTML = `<div class="empty-state">当前项目的 drafts/ 与 briefs/ 目录暂无文稿。</div>`;
    return;
  }

  const maxChars = Math.max(1, ...p.chapters.map((c) => c.chars));
  const q = state.chapterSearch.trim().toLowerCase();
  const filteredChapters = p.chapters.filter(
    (c) => !q || `${c.title} ${c.file}`.toLowerCase().includes(q),
  );

  const chapterRows = filteredChapters
    .map((c) => {
      const origIdx = p.chapters.indexOf(c);
      const pct = Math.max(3, Math.round((c.chars / maxChars) * 100));
      return `
      <div class="chapter-row">
        <div class="chapter-main">
          <div class="chapter-title">${escapeHtml(c.title)}</div>
          <div class="chapter-sub">${escapeHtml(c.file)} · ${c.chars.toLocaleString('zh-CN')} 字${c.briefFile ? ` · 简报 ${escapeHtml(c.briefFile)}` : ''}</div>
          <div class="chapter-bar-track"><div class="chapter-bar-fill" style="width:${pct}%"></div></div>
        </div>
        <div class="controls">
          ${c.hasTodoMark ? '<span class="badge badge-warn">含 [待核实]</span>' : ''}
          ${c.briefPath ? `<button class="btn" data-inline-idx="${origIdx}" data-kind="brief" type="button">简报</button>` : ''}
          <button class="btn" data-inline-idx="${origIdx}" data-kind="draft" type="button">阅读/编辑</button>
          <button class="btn" data-open-idx="${origIdx}" data-kind="draft" type="button">侧边栏</button>
        </div>
      </div>
    `;
    })
    .join('');

  const extraBriefRows = p.extraBriefs
    .filter((b) => !q || `${b.title} ${b.file}`.toLowerCase().includes(q))
    .map((b) => {
      const origIdx = p.extraBriefs.indexOf(b);
      return `
      <div class="chapter-row">
        <div class="chapter-main">
          <div class="chapter-title">[仅简报] ${escapeHtml(b.title)}</div>
          <div class="chapter-sub">${escapeHtml(b.file)}</div>
        </div>
        <div class="controls">
          <button class="btn" data-extra-brief="${origIdx}" type="button">打开简报</button>
        </div>
      </div>
    `;
    })
    .join('');

  root.innerHTML = `
    <div class="subbar">
      <div class="controls">
        <input id="chapterSearchInput" class="input" type="text" placeholder="筛选章节标题或文件名..." value="${escapeHtml(state.chapterSearch)}" />
        <span class="badge">显示 ${filteredChapters.length} / ${p.chapters.length} 章</span>
      </div>
      <span class="badge badge-copper">总计 ${p.stats.totalChars.toLocaleString('zh-CN')} 字</span>
    </div>
    <div class="chapter-list">${chapterRows}${extraBriefRows}</div>
  `;

  el<HTMLInputElement>('chapterSearchInput').addEventListener('input', (e) => {
    state.chapterSearch = (e.target as HTMLInputElement).value;
    renderChaptersTab();
    const inp = document.getElementById('chapterSearchInput') as HTMLInputElement | null;
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  });

  root.querySelectorAll<HTMLButtonElement>('[data-inline-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.inlineIdx);
      const kind = btn.dataset.kind;
      const item = p.chapters[idx];
      if (!item) return;
      const target = kind === 'brief' ? item.briefPath : item.path;
      const label = kind === 'brief' ? `写作简报 · ${item.file}` : item.title;
      if (target) openInlineEditor(target, label);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-open-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.openIdx);
      const kind = btn.dataset.kind;
      const item = p.chapters[idx];
      if (!item) return;
      const target = kind === 'brief' ? item.briefPath : item.path;
      if (target) openFileInAuxPane(target);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-extra-brief]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.extraBrief);
      const item = p.extraBriefs[idx];
      if (item) openFileInAuxPane(item.path);
    });
  });
}

/* ==================== Tab 3: 脚本审稿 + 去 AI 味图表 ==================== */
function renderCheckTab() {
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

  const filteredIssues = r
    ? r.issues.filter((i) => state.issueFilter === 'all' || i.level === state.issueFilter)
    : [];

  root.innerHTML = `
    <div class="subbar">
      <div class="controls">
        <button id="btnRunCheck" class="btn btn-primary" type="button" ${state.checking ? 'disabled' : ''}>
          ${state.checking ? '正在运行 check.py...' : `运行 ${state.version.toUpperCase()} 脚本审稿 (check.py)`}
        </button>
        ${
          r
            ? `<span class="badge ${r.passed ? 'badge-ok' : 'badge-err'}">${r.passed ? '退出码 0 (无 ERROR)' : `退出码 ${r.exitCode}`}</span>
               <button class="badge badge-err" data-filter-issue="ERROR" style="cursor:pointer;">ERROR: ${r.errorCount}</button>
               <button class="badge badge-warn" data-filter-issue="WARNING" style="cursor:pointer;">WARNING: ${r.warningCount}</button>
               ${state.issueFilter !== 'all' ? `<button class="btn" data-filter-issue="all" type="button">显示全部</button>` : ''}`
            : ''
        }
      </div>
      ${
        r && state.canMessage && (r.errorCount > 0 || r.warningCount > 0)
          ? `<button id="btnAskFix" class="btn" type="button">发送问题摘要给 AI 处理</button>`
          : ''
      }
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
            <span>分章句长变异系数 (CV) 曲线</span>
            <span class="badge">${activeTone.files?.length ?? 0} 章</span>
          </div>
          ${buildCvSparklineSvg(activeTone.files ?? [])}
        </div>
      </div>
    `
        : ''
    }

    ${
      r
        ? `
      <div class="issue-list">
        ${
          filteredIssues.length > 0
            ? filteredIssues
                .map(
                  (issue) => `
              <div class="issue-row">
                <span>${escapeHtml(issue.text)}</span>
                <span class="badge ${issue.level === 'ERROR' ? 'badge-err' : 'badge-warn'}">${issue.level}</span>
              </div>
            `,
                )
                .join('')
            : '<div class="empty-state" style="padding:14px;">当前筛选下暂无 ERROR 或 WARNING 条目。</div>'
        }
      </div>
      <details style="margin-top:10px;">
        <summary style="cursor:pointer; font-size:12px; color:var(--color-text-secondary, #57606a);">查看脚本完整输出</summary>
        <pre class="pre-log">${escapeHtml((r.stdout || '') + (r.stderr ? '\n[STDERR]\n' + r.stderr : ''))}</pre>
      </details>
    `
        : `<div class="empty-state" style="padding:18px;">点击上方按钮运行 <code>bin/check.py --dir drafts/</code>，查看实时缺陷明细与最新结构指标。</div>`
    }
  `;

  el('btnRunCheck').addEventListener('click', runScriptCheck);
  root.querySelectorAll<HTMLElement>('[data-filter-issue]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.issueFilter = (btn.dataset.filterIssue as 'all' | 'ERROR' | 'WARNING') || 'all';
      renderCheckTab();
    });
  });

  const btnAskFix = document.getElementById('btnAskFix');
  if (btnAskFix && r) {
    btnAskFix.addEventListener('click', () => {
      const sample = r.issues
        .slice(0, 15)
        .map((i) => `- ${i.text}`)
        .join('\n');
      sendPromptToChat(
        `请根据 ${r.version.toUpperCase()} 的 check.py 审稿结果（ERROR ${r.errorCount} 条，WARNING ${r.warningCount} 条），逐条核查并修复项目 ${p.projectDir} 的 drafts/ 文稿：\n${sample}`,
      );
    });
  }

  bindChartTooltips(root);
}

/* ==================== Tab 4: 登记簿 ==================== */
function renderRegistriesTab() {
  const root = el('tab-registries');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目。</div>`;
    return;
  }
  if (state.loadingRegistries && (!state.registries || state.registries.projectDir !== p.projectDir)) {
    root.innerHTML = `<div class="empty-state">正在读取 sources.txt 与 roster.txt...</div>`;
    return;
  }
  if (!state.registries || state.registries.projectDir !== p.projectDir) {
    root.innerHTML = `<div class="empty-state">暂无登记簿数据。<button id="btnReloadReg" class="btn" type="button">立即读取</button></div>`;
    el('btnReloadReg').addEventListener('click', () => fetchRegistries());
    return;
  }

  const reg = state.registries;
  const isSources = state.regKind === 'sources';
  const query = state.regSearch.trim().toLowerCase();

  const statusOptions = isSources
    ? [
        { val: 'all', label: '全部状态' },
        { val: '已核实', label: '已核实' },
        { val: '待核实', label: '待核实' },
        { val: '无法核实', label: '无法核实' },
      ]
    : [
        { val: 'all', label: '全部状态' },
        { val: '公开案例', label: '公开案例' },
        { val: '已脱敏', label: '已脱敏' },
        { val: '虚构', label: '虚构(高风险)' },
      ];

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
  } else if (!isSources && reg.roster.length > 0) {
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
              <tr><th>编号</th><th>事实陈述</th><th>来源</th><th>状态</th></tr>
            </thead>
            <tbody>
              ${filtered
                .map((s) => {
                  const badgeCls = s.status.includes('已核实')
                    ? 'badge-ok'
                    : s.status.includes('无法核实')
                      ? 'badge-err'
                      : 'badge-warn';
                  return `
                  <tr>
                    <td><code>${escapeHtml(s.id)}</code></td>
                    <td>${escapeHtml(s.claim)}</td>
                    <td>${escapeHtml(s.source)}</td>
                    <td>
                      <select class="select" data-source-status-idx="${s.lineNo}" style="padding:3px 6px; min-height:26px; font-size:11px;">
                        ${['已核实', '待核实', '无法核实']
                          .map((st) => `<option value="${st}" ${s.status === st ? 'selected' : ''}>${st}</option>`)
                          .join('')}
                      </select>
                    </td>
                  </tr>
                `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `
        : `<div class="empty-state">没有匹配的来源记录。</div>`;
  } else {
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
              <tr><th>人物 / 案例名</th><th>首次出现</th><th>脱敏状态</th><th>备注</th></tr>
            </thead>
            <tbody>
              ${filtered
                .map((r) => {
                  const badgeCls = r.status.includes('虚构')
                    ? 'badge-err'
                    : r.status.includes('公开') || r.status.includes('脱敏')
                      ? 'badge-ok'
                      : 'badge-warn';
                  return `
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
                  </tr>
                `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `
        : `<div class="empty-state">没有匹配的人物或案例记录。</div>`;
  }

  root.innerHTML = `
    <div class="subbar">
      <div class="controls">
        <div class="seg-group">
          <button id="btnRegSources" class="seg-btn ${isSources ? 'active' : ''}" type="button">sources.txt (${reg.sources.length})</button>
          <button id="btnRegRoster" class="seg-btn ${!isSources ? 'active' : ''}" type="button">roster.txt (${reg.roster.length})</button>
        </div>
        <select id="regStatusSelect" class="select">
          ${statusOptions
            .map(
              (o) =>
                `<option value="${escapeHtml(o.val)}" ${state.regStatusFilter === o.val ? 'selected' : ''}>${escapeHtml(o.label)}</option>`,
            )
            .join('')}
        </select>
        <input id="regSearchInput" class="input" type="text" placeholder="搜索编号/人物/来源..." value="${escapeHtml(state.regSearch)}" />
      </div>
      <div class="controls">
        <button id="btnToggleAddReg" class="btn" type="button">${state.regAddOpen ? '收起新增' : '+ 新增记录'}</button>
        <button id="btnOpenRegFile" class="btn" type="button">打开原文件</button>
        <button id="btnRefreshReg" class="btn" type="button">刷新</button>
        ${
          isSources && state.canMessage && pendingSources.length > 0
            ? `<button id="btnVerifyPending" class="btn btn-primary" type="button">让 AI 核实待确认条目 (${pendingSources.length})</button>`
            : ''
        }
      </div>
    </div>
    ${
      state.regAddOpen
        ? `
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
          <button id="btnRegAddSubmit" class="btn btn-primary" type="button">保存至 ${isSources ? 'sources.txt' : 'roster.txt'}</button>
        </div>
      </div>
    `
        : ''
    }
    ${summaryBarHtml}
    ${tableHtml}
  `;

  el('btnToggleAddReg').addEventListener('click', () => {
    state.regAddOpen = !state.regAddOpen;
    renderRegistriesTab();
  });

  if (state.regAddOpen) {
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
            kind: state.regKind,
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
        showBanner(`已追加记录到 ${isSources ? 'sources.txt' : 'roster.txt'}`);
        renderRegistriesTab();
      } catch (err) {
        showBanner(`新增失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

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

  el('btnRegSources').addEventListener('click', () => {
    state.regKind = 'sources';
    state.regStatusFilter = 'all';
    renderRegistriesTab();
  });
  el('btnRegRoster').addEventListener('click', () => {
    state.regKind = 'roster';
    state.regStatusFilter = 'all';
    renderRegistriesTab();
  });
  el<HTMLSelectElement>('regStatusSelect').addEventListener('change', (e) => {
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
    openFileInAuxPane(isSources ? reg.sourcesPath : reg.rosterPath);
  });
  el('btnRefreshReg').addEventListener('click', () => fetchRegistries());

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
function syncCoverFormFromVisuals(v: VisualAssetsData) {
  state.coverForm = {
    cover: v.coverMeta.cover || '',
    coverArt: v.coverMeta.coverArt || '',
    coverAccent: v.coverMeta.coverAccent || '',
    sellingPoints: v.coverMeta.sellingPoints || '',
    coverLayout: v.coverMeta.coverLayout || 'editorial',
  };
}

async function fetchVisualAssets(forceReset = false) {
  if (!state.project || state.loadingVisuals) return;
  state.loadingVisuals = true;
  if (state.activeTab === 'visuals') renderVisualsTab();
  try {
    const res = await app.callServerTool({
      name: 'get_visual_assets',
      arguments: { project_dir: state.project.projectDir },
    });
    const sc = res.structuredContent as { visuals?: VisualAssetsData } | undefined;
    if (sc?.visuals) {
      const changed = state.visuals?.projectDir !== sc.visuals.projectDir;
      state.visuals = sc.visuals;
      if (forceReset || changed || (!state.coverForm.coverArt && !state.coverForm.cover)) {
        syncCoverFormFromVisuals(sc.visuals);
      }
    }
  } catch (err) {
    showBanner(`加载视觉资产失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.loadingVisuals = false;
    renderAll();
  }
}

async function openImagePreviewModal(img: VisualImageItem) {
  if (!state.project) return;
  openModal(
    `图片预览 · ${img.name}`,
    `<div class="empty-state">正在生成高清预览...</div>`,
    `<button id="btnImgClose" class="btn" type="button">关闭</button>`,
  );
  el('btnImgClose').addEventListener('click', closeModal);

  try {
    const res = await app.callServerTool({
      name: 'get_image_preview',
      arguments: { project_dir: state.project.projectDir, image_path: img.path },
    });
    const sc = res.structuredContent as { dataUrl?: string | null; width?: number; height?: number; sizeBytes?: number; error?: string } | undefined;
    const chapters = state.project.chapters;
    const bodyHtml = `
      <div style="background:#f5f3ef; border:1px solid var(--color-border-primary); border-radius:8px; padding:10px; text-align:center;">
        ${
          sc?.dataUrl
            ? `<img src="${sc.dataUrl}" alt="${escapeHtml(img.name)}" style="max-width:100%; max-height:46vh; object-fit:contain; border-radius:4px;" />`
            : `<div class="empty-state">${escapeHtml(sc?.error || '预览生成失败')}</div>`
        }
      </div>
      <div class="chips" style="margin-top:0;">
        <span class="badge">${img.width ?? sc?.width ?? '?'} × ${img.height ?? sc?.height ?? '?'}</span>
        <span class="badge">${formatBytes(img.sizeBytes)}</span>
        <span class="badge">${escapeHtml(img.relToDrafts)}</span>
        <span class="badge ${img.usedInChapters.length > 0 ? 'badge-ok' : 'badge-warn'}">
          ${img.usedInChapters.length > 0 ? `已插入 ${img.usedInChapters.length} 章` : '未在正文引用'}
        </span>
      </div>
      ${
        chapters.length > 0
          ? `
        <div class="subcard" style="margin-top:4px;">
          <div class="subcard-title"><span>插入到章节文稿</span></div>
          <div class="form-grid" style="margin-bottom:6px;">
            <div class="field">
              <label>目标章节</label>
              <select id="insTargetChap" class="select" style="max-width:none;">
                ${chapters.map((c) => `<option value="${escapeHtml(c.path)}">${escapeHtml(c.title)} (${escapeHtml(c.file)})</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>图注说明 (alt 文本)</label>
              <input id="insCaption" class="input" type="text" value="${escapeHtml(img.name.replace(/\.[^.]+$/, ''))}" />
            </div>
          </div>
          <div class="controls" style="justify-content:flex-end;">
            <button id="btnDoInsertFig" class="btn btn-primary" type="button">追加 ![图注](${escapeHtml(img.relToDrafts)}) 到章末</button>
          </div>
        </div>
      `
          : ''
      }
    `;
    el('modalBody').innerHTML = bodyHtml;
    const btnInsert = document.getElementById('btnDoInsertFig');
    if (btnInsert) {
      btnInsert.addEventListener('click', async () => {
        const chapPath = el<HTMLSelectElement>('insTargetChap').value;
        const caption = el<HTMLInputElement>('insCaption').value.trim();
        if (!caption) {
          showBanner('请填写图注说明。');
          return;
        }
        try {
          await app.callServerTool({
            name: 'insert_figure_to_chapter',
            arguments: {
              project_dir: state.project!.projectDir,
              chapter_path: chapPath,
              image_rel_path: img.relToDrafts,
              caption,
            },
          });
          closeModal();
          showBanner(`已将图片 ${img.name} 插入所选章节。`);
          await fetchVisualAssets();
        } catch (err) {
          showBanner(`插入失败：${err instanceof Error ? err.message : String(err)}`);
        }
      });
    }
  } catch (err) {
    el('modalBody').innerHTML = `<div class="empty-state">加载预览失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

function renderCoverMockupHtml(v: VisualAssetsData): string {
  const cf = state.coverForm;
  const title = v.coverMeta.title || state.project?.projectName || '未命名书稿';
  const sub = v.coverMeta.subtitle || '';
  const author = v.coverMeta.author || '作者署名';
  const accent = cf.coverAccent.trim();
  const titleHtml =
    accent && title.includes(accent)
      ? escapeHtml(title).replace(escapeHtml(accent), `<span class="cover-vert-accent">${escapeHtml(accent)}</span>`)
      : escapeHtml(title);

  const selectedArtImg = v.images.find(
    (img) => img.relToDrafts === cf.coverArt || img.relToRoot === cf.coverArt || img.path === cf.coverArt,
  );
  const sellingLines = cf.sellingPoints
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 2);

  return `
    <div class="cover-mockup">
      ${selectedArtImg?.thumbUrl ? `<img class="cover-art-layer" src="${selectedArtImg.thumbUrl}" alt="cover_art" />` : `<div class="cover-art-layer" style="background:linear-gradient(135deg,#e7dfd3 0%,#f7f4ee 65%,#ffffff 100%);"></div>`}
      ${cf.coverLayout === 'editorial' ? '<div class="cover-fade"></div>' : ''}
      <div class="cover-right-col">
        <div style="display:flex; gap:6px; align-items:flex-start; justify-content:center; max-height:62%; width:100%;">
          ${sub ? `<div class="cover-vert-sub">${escapeHtml(sub)}</div>` : ''}
          <div class="cover-vert-title">${titleHtml}</div>
        </div>
        ${
          sellingLines.length > 0
            ? `<div class="cover-sp-bar">${sellingLines.map((l) => escapeHtml(l)).join('<br/>')}</div>`
            : ''
        }
        <div class="cover-author-tag">${escapeHtml(author)} · 著</div>
      </div>
    </div>
  `;
}

function openChapterFigPromptModal(chapterFile: string, chapterTitle: string) {
  if (!state.project) return;
  const stem = chapterFile.replace(/\.(md|txt)$/i, '');
  const defaultOut = `drafts/figs/${stem}-concept.png`;
  openModal(
    `为章节生成纯白底概念图 · ${chapterFile}`,
    `
      <div class="field">
        <label>目标章节</label>
        <input class="input" type="text" value="${escapeHtml(chapterTitle)} (${escapeHtml(chapterFile)})" readonly />
      </div>
      <div class="field">
        <label>核心概念词（3–6 个简洁中文词，避免长段文字导致错字）</label>
        <input id="figConceptWords" class="input" type="text" placeholder="例如：听懂 → 闭卷提取 → 独立做对" />
      </div>
      <div class="field">
        <label>视觉画面构思（可选）</label>
        <input id="figSceneDesc" class="input" type="text" placeholder="例如：铜金与炭墨极简线条阶梯示意图，纯白底" />
      </div>
      <div class="field">
        <label>保存文件名</label>
        <input id="figTargetPath" class="input input-path" type="text" value="${escapeHtml(defaultOut)}" />
      </div>
    `,
    `
      <button id="figPromptCancel" class="btn" type="button">取消</button>
      <button id="figPromptSend" class="btn btn-primary" type="button" ${state.canMessage ? '' : 'disabled'}>发送生图指令到对话</button>
    `,
  );
  el('figPromptCancel').addEventListener('click', closeModal);
  el('figPromptSend').addEventListener('click', async () => {
    const words = el<HTMLInputElement>('figConceptWords').value.trim();
    const desc = el<HTMLInputElement>('figSceneDesc').value.trim();
    const outPath = el<HTMLInputElement>('figTargetPath').value.trim() || defaultOut;
    if (!words && !desc) {
      showBanner('请填写核心概念词或画面构思。');
      return;
    }
    const prompt = [
      `请按 typesetting.md 的 AI 配图规范调用 image-generator 为项目 ${state.project!.projectDir} 的章节「${chapterTitle}」（${chapterFile}）生成一张章节概念信息图：`,
      `- 保存路径：${state.project!.projectDir}/${outPath}`,
      `- 构图与配色：4:3 横版、纯白背景 #FFFFFF（无外框与灰底），铜金 #A77638 + 炭墨 #232323 极简线描信息图风格`,
      words ? `- 图中大字核心词（严禁额外长句）：${words}` : '',
      desc ? `- 视觉元素：${desc}` : '',
      `- 生成后请先读图目视核验无错字与裁切，然后帮我以 ![${words || chapterTitle}](${outPath.replace(/^drafts\//, '')}) 插入对应章节合适位置。`,
    ]
      .filter(Boolean)
      .join('\n');
    closeModal();
    await sendPromptToChat(prompt);
  });
}

function renderVisualsTab() {
  const root = el('tab-visuals');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目。</div>`;
    return;
  }
  if (state.loadingVisuals && (!state.visuals || state.visuals.projectDir !== p.projectDir)) {
    root.innerHTML = `<div class="empty-state">正在扫描 drafts/figs/ 与双层封面配置...</div>`;
    return;
  }
  if (!state.visuals || state.visuals.projectDir !== p.projectDir) {
    root.innerHTML = `<div class="empty-state">尚未加载视觉资产。<button id="btnLoadVisuals" class="btn" type="button">立即扫描</button></div>`;
    el('btnLoadVisuals').addEventListener('click', () => fetchVisualAssets(true));
    return;
  }

  const v = state.visuals;
  const cf = state.coverForm;
  const coveredCount = v.chapterCoverage.filter((c) => c.refs.length > 0).length;

  root.innerHTML = `
    <div class="subcard" style="margin-bottom:12px;">
      <div class="subcard-title">
        <span>出版级双层精装封面工作台（AI 无字底画 + PDF 矢量竖排）</span>
        <div class="controls">
          <button id="btnRefreshVisuals" class="btn" type="button">刷新图库</button>
          ${
            state.canMessage
              ? `<button id="btnGenCoverArt" class="btn" type="button">AI 生成 3:4 无字底画</button>`
              : ''
          }
        </div>
      </div>

      <div class="cover-studio">
        <div id="coverMockupBox">${renderCoverMockupHtml(v)}</div>
        <div>
          <div class="form-grid" style="margin-bottom:10px;">
            <div class="field">
              <label>无字底画 (cover_art，推荐 figs/cover_art.jpg)</label>
              <select id="visCoverArt" class="select" style="max-width:none;">
                <option value="">-- 不使用底画（极简纯白铜金） --</option>
                ${v.images
                  .map((img) => {
                    const val = img.relToDrafts;
                    const sel = cf.coverArt === val || cf.coverArt === img.relToRoot || cf.coverArt === img.path;
                    return `<option value="${escapeHtml(val)}" ${sel ? 'selected' : ''}>${escapeHtml(img.name)} (${img.width ?? '?'}×${img.height ?? '?'})</option>`;
                  })
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label>封面版式 (cover_layout)</label>
              <select id="visCoverLayout" class="select" style="max-width:none;">
                <option value="editorial" ${cf.coverLayout === 'editorial' ? 'selected' : ''}>editorial（右 38% 羽化留白竖排）</option>
                <option value="fullbleed" ${cf.coverLayout === 'fullbleed' ? 'selected' : ''}>fullbleed（全幅满铺）</option>
              </select>
            </div>
            <div class="field">
              <label>主标题铜金高亮词 (--cover-accent)</label>
              <input id="visCoverAccent" class="input" type="text" value="${escapeHtml(cf.coverAccent)}" placeholder="例如：能学会" />
            </div>
            <div class="field">
              <label>完整成品封面 (EPUB/DOCX 用)</label>
              <select id="visCoverFull" class="select" style="max-width:none;">
                <option value="">-- 无独立成品封面 --</option>
                ${v.images
                  .map((img) => {
                    const sel = cf.cover === img.path || cf.cover === img.relToRoot || cf.cover === img.relToDrafts;
                    return `<option value="${escapeHtml(img.path)}" ${sel ? 'selected' : ''}>${escapeHtml(img.name)}</option>`;
                  })
                  .join('')}
              </select>
            </div>
            <div class="field" style="grid-column:1 / -1;">
              <label>封面竖排核心卖点（最多 2 行，以 | 分隔）</label>
              <input id="visSellingPoints" class="input" type="text" value="${escapeHtml(cf.sellingPoints)}" placeholder="例如：从听懂到做对的自学闭环 | 16堂全科可迁移方法" />
            </div>
          </div>
          <div class="controls">
            <button id="btnSaveCoverMeta" class="btn btn-primary" type="button" ${v.coverMeta.hasBookSource ? '' : 'disabled'}>
              保存封面参数至 book_source.md
            </button>
            <button id="btnSyncCoverToDeliver" class="btn" type="button">同步至 Stage 6 交付中心</button>
          </div>
        </div>
      </div>
    </div>

    <div class="two-col">
      <div class="subcard">
        <div class="subcard-title">
          <span>章节插图覆盖矩阵</span>
          <span class="badge ${coveredCount === v.chapterCoverage.length && coveredCount > 0 ? 'badge-ok' : 'badge-copper'}">${coveredCount} / ${v.chapterCoverage.length} 章已配图</span>
        </div>
        ${
          v.missingRefs.length > 0
            ? `<div class="toast" style="margin-bottom:8px;">发现 ${v.missingRefs.length} 处正文引用图片不存在：${v.missingRefs.map((m) => `${escapeHtml(m.chapter)}→${escapeHtml(m.src)}`).join('，')}</div>`
            : ''
        }
        <div class="chapter-list" style="max-height:300px; overflow-y:auto;">
          ${v.chapterCoverage
            .map(
              (c, idx) => `
            <div class="chapter-row" style="padding:7px 9px;">
              <div class="chapter-main">
                <div class="chapter-title" style="font-size:12px;">${escapeHtml(c.title)}</div>
                <div class="chapter-sub">
                  ${c.refs.length > 0 ? c.refs.map((r) => `${r.exists ? '✓' : '✗'} ${escapeHtml(r.src)}`).join(' · ') : '尚未插入插图'}
                </div>
              </div>
              <button class="btn" data-gen-chap-fig="${idx}" type="button" style="min-height:26px; padding:3px 8px;">AI 配图</button>
            </div>
          `,
            )
            .join('')}
        </div>
      </div>

      <div class="subcard">
        <div class="subcard-title">
          <span>图库资产画廊（点击缩略图放大或插入章节）</span>
          <span class="badge">${v.images.length} 张</span>
        </div>
        ${
          v.images.length > 0
            ? `
          <div class="fig-gallery">
            ${v.images
              .map(
                (img, idx) => `
              <div class="fig-card">
                <div class="fig-thumb-box" data-preview-img="${idx}">
                  ${img.thumbUrl ? `<img src="${img.thumbUrl}" alt="${escapeHtml(img.name)}" />` : `<span class="badge">${escapeHtml(img.name.split('.').pop() || 'IMG')}</span>`}
                </div>
                <div class="fig-body">
                  <div class="fig-name" title="${escapeHtml(img.name)}">${escapeHtml(img.name)}</div>
                  <div style="color:var(--color-text-secondary);">${img.width ?? '?'}×${img.height ?? '?'} · ${formatBytes(img.sizeBytes)}</div>
                  <div style="margin-top:auto; display:flex; justify-content:space-between; align-items:center;">
                    <span class="badge ${img.usedInChapters.length > 0 ? 'badge-ok' : ''}">
                      ${img.usedInChapters.length > 0 ? `已引用 ${img.usedInChapters.length} 处` : '未引用'}
                    </span>
                    <button class="btn" data-preview-img="${idx}" type="button" style="min-height:24px; padding:2px 7px;">预览/插入</button>
                  </div>
                </div>
              </div>
            `,
              )
              .join('')}
          </div>
        `
            : `<div class="empty-state">drafts/figs/ 目录下暂无图片，点击左侧“AI 配图”或上方“AI 生成 3:4 无字底画”即可生成。</div>`
        }
      </div>
    </div>
  `;

  el('btnRefreshVisuals').addEventListener('click', () => fetchVisualAssets());
  const btnGenCover = document.getElementById('btnGenCoverArt');
  if (btnGenCover) {
    btnGenCover.addEventListener('click', () => {
      const bookTitle = v.coverMeta.title || state.project?.projectName || '本书';
      sendPromptToChat(
        [
          `请按 references/typesetting.md 的「出版级双层精装封面」规范，调用 image-generator 为《${bookTitle}》（${v.projectDir}）生成一张 3:4 竖版无字封面底画：`,
          `- 保存路径：${v.projectDir}/drafts/figs/cover_art.jpg`,
          `- 严格要求：画面禁止出现任何文字、字母或水印；左 62% 具视觉纵深（铜金 #A77638 光影焦点 + 炭墨/暖调环境），右 38% 平滑羽化至纯白 #FFFFFF 以便叠加矢量竖排书名与卖点。`,
        ].join('\n'),
      );
    });
  }

  const refreshMockup = () => {
    el('coverMockupBox').innerHTML = renderCoverMockupHtml(v);
  };

  el<HTMLSelectElement>('visCoverArt').addEventListener('change', (e) => {
    state.coverForm.coverArt = (e.target as HTMLSelectElement).value;
    refreshMockup();
  });
  el<HTMLSelectElement>('visCoverLayout').addEventListener('change', (e) => {
    state.coverForm.coverLayout = (e.target as HTMLSelectElement).value as 'editorial' | 'fullbleed';
    refreshMockup();
  });
  el<HTMLInputElement>('visCoverAccent').addEventListener('input', (e) => {
    state.coverForm.coverAccent = (e.target as HTMLInputElement).value;
    refreshMockup();
  });
  el<HTMLSelectElement>('visCoverFull').addEventListener('change', (e) => {
    state.coverForm.cover = (e.target as HTMLSelectElement).value;
  });
  el<HTMLInputElement>('visSellingPoints').addEventListener('input', (e) => {
    state.coverForm.sellingPoints = (e.target as HTMLInputElement).value;
    refreshMockup();
  });

  el('btnSaveCoverMeta').addEventListener('click', async () => {
    try {
      await app.callServerTool({
        name: 'update_cover_metadata',
        arguments: {
          project_dir: v.projectDir,
          cover: state.coverForm.cover || undefined,
          cover_art: state.coverForm.coverArt || undefined,
          cover_accent: state.coverForm.coverAccent || undefined,
          selling_points: state.coverForm.sellingPoints || undefined,
          cover_layout: state.coverForm.coverLayout,
        },
      });
      showBanner('双层封面参数已保存至 book_source.md。');
      await fetchVisualAssets();
    } catch (err) {
      showBanner(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    }
  });

  el('btnSyncCoverToDeliver').addEventListener('click', () => {
    if (state.coverForm.cover) {
      state.deliverForm.cover = state.coverForm.cover;
    }
    state.activeTab = 'deliver';
    renderAll();
    if (!state.registries || state.registries.projectDir !== v.projectDir) {
      fetchRegistries(true);
    }
    showBanner('封面配置已同步至 Stage 6 交付中心。');
  });

  root.querySelectorAll<HTMLElement>('[data-preview-img]').forEach((node) => {
    node.addEventListener('click', () => {
      const idx = Number(node.getAttribute('data-preview-img'));
      const img = v.images[idx];
      if (img) openImagePreviewModal(img);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-gen-chap-fig]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.genChapFig);
      const chap = v.chapterCoverage[idx];
      if (chap) openChapterFigPromptModal(chap.file, chap.title);
    });
  });
}

/* ==================== Tab 6: Stage 6 交付中心 ==================== */
function syncDeliverFormFromRegistries(reg: ProjectRegistries) {
  state.deliverForm = {
    title: reg.defaults.title || '',
    subtitle: reg.defaults.subtitle || '',
    author: reg.defaults.author || '',
    filePrefix: reg.defaults.filePrefix || '',
    slug: reg.defaults.slug || '',
    htmlPreset: state.deliverForm.htmlPreset || 'song',
    pageSize: state.deliverForm.pageSize || 'a4',
    cover: reg.defaults.cover || '',
    stripCites: true,
    regenPdfMd: false,
  };
}

function renderDeliverTab() {
  const root = el('tab-deliver');
  const p = state.project;
  if (!p) {
    root.innerHTML = `<div class="empty-state">请先选择一个书籍项目。</div>`;
    return;
  }
  if (state.loadingRegistries && (!state.registries || state.registries.projectDir !== p.projectDir)) {
    root.innerHTML = `<div class="empty-state">正在扫描 Stage 6 交付物状态...</div>`;
    return;
  }
  if (!state.registries || state.registries.projectDir !== p.projectDir) {
    root.innerHTML = `<div class="empty-state">尚未加载交付配置。<button id="btnLoadDeliver" class="btn" type="button">立即加载</button></div>`;
    el('btnLoadDeliver').addEventListener('click', () => fetchRegistries(true));
    return;
  }

  const reg = state.registries;
  const f = state.deliverForm;
  const busy = Boolean(state.buildingTarget);
  const br = state.buildResult;

  root.innerHTML = `
    <div class="subbar">
      <strong>构建参数设置（输出至项目根目录）</strong>
      <div class="controls">
        <button id="btnResetDeliver" class="btn" type="button" ${busy ? 'disabled' : ''}>重置为项目默认值</button>
        <button id="btnBuildAll" class="btn btn-primary" type="button" ${busy ? 'disabled' : ''}>
          ${state.buildingTarget === 'all' ? '正在构建全套...' : '一键构建全套交付物'}
        </button>
      </div>
    </div>

    <div class="form-grid">
      <div class="field">
        <label>书名 (必填)</label>
        <input id="dfTitle" class="input" type="text" value="${escapeHtml(f.title)}" />
      </div>
      <div class="field">
        <label>副标题</label>
        <input id="dfSubtitle" class="input" type="text" value="${escapeHtml(f.subtitle)}" />
      </div>
      <div class="field">
        <label>作者署名</label>
        <input id="dfAuthor" class="input" type="text" value="${escapeHtml(f.author)}" />
      </div>
      <div class="field">
        <label>输出文件名前缀</label>
        <input id="dfPrefix" class="input" type="text" value="${escapeHtml(f.filePrefix)}" />
      </div>
      <div class="field">
        <label>HTML 纸色版式预设</label>
        <select id="dfHtmlPreset" class="select" style="max-width:none;">
          ${(['song', 'magazine', 'business', 'warm'] as const)
            .map((opt) => `<option value="${opt}" ${f.htmlPreset === opt ? 'selected' : ''}>${opt}</option>`)
            .join('')}
        </select>
      </div>
      <div class="field">
        <label>铜金 PDF 开本</label>
        <select id="dfPageSize" class="select" style="max-width:none;">
          ${(['a4', '16k', 'b5'] as const)
            .map((opt) => `<option value="${opt}" ${f.pageSize === opt ? 'selected' : ''}>${opt.toUpperCase()}</option>`)
            .join('')}
        </select>
      </div>
      <div class="field" style="grid-column: 1 / -1;">
        <label>封面图路径（可选；留空则使用极简铜金封面）</label>
        <div class="project-bar">
          ${
            reg.coverCandidates.length > 0
              ? `<select id="dfCoverPick" class="select" aria-label="选择候选封面图">
                  <option value="">-- 无封面 (极简铜金) --</option>
                  ${reg.coverCandidates
                    .map((cp) => {
                      const label = cp.split(/[\\/]/).slice(-2).join('/');
                      return `<option value="${escapeHtml(cp)}" ${f.cover === cp ? 'selected' : ''}>${escapeHtml(label)}</option>`;
                    })
                    .join('')}
                </select>`
              : ''
          }
          <input id="dfCover" class="input input-path" type="text" value="${escapeHtml(f.cover)}" placeholder="可选：输入或从左侧选择封面图路径" />
        </div>
      </div>
    </div>

    <div class="controls" style="margin-bottom: 12px;">
      <label class="check-inline">
        <input id="dfStripCites" type="checkbox" ${f.stripCites ? 'checked' : ''} />
        清除编辑引用标记（--strip-cites，终稿交付必选）
      </label>
      <label class="check-inline">
        <input id="dfRegenPdfMd" type="checkbox" ${f.regenPdfMd ? 'checked' : ''} />
        强制重生成 book_source.md（若已手工插入 @part 分编请勿勾选）
      </label>
    </div>

    <div class="deliver-grid">
      ${reg.deliverables
        .map((d) => {
          const actionTarget = d.kind === 'pdf_md' ? null : d.kind;
          return `
          <div class="deliver-card">
            <div class="deliver-head">
              <strong>${escapeHtml(d.label)}</strong>
              <span class="badge ${d.exists ? 'badge-ok' : ''}">${d.exists ? formatBytes(d.sizeBytes) || '已存在' : '未生成'}</span>
            </div>
            <div class="deliver-meta">${d.exists && d.fileName ? escapeHtml(d.fileName) : '尚未在根目录检测到对应产物'}</div>
            <div class="controls" style="margin-top:auto;">
              ${
                actionTarget
                  ? `<button class="btn" data-build-target="${actionTarget}" type="button" ${busy ? 'disabled' : ''}>
                      ${state.buildingTarget === actionTarget ? '构建中...' : d.exists ? '重新生成' : '立即生成'}
                    </button>`
                  : ''
              }
              ${
                d.exists && d.path
                  ? `<button class="btn" data-open-deliver="${escapeHtml(d.path)}" type="button">打开</button>`
                  : ''
              }
            </div>
          </div>
        `;
        })
        .join('')}
    </div>

    ${
      br
        ? `
      <div style="margin-top: 8px;">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
          <strong>最近一次构建结果</strong>
          <span class="badge ${br.allOk ? 'badge-ok' : 'badge-err'}">${br.allOk ? '全部通过' : '存在失败步骤'}</span>
        </div>
        <div class="chapter-list">
          ${br.steps
            .map(
              (st) => `
            <div class="issue-row" style="flex-direction:column; gap:4px;">
              <div style="display:flex; width:100%; justify-content:space-between; align-items:center;">
                <strong>${escapeHtml(st.step)}</strong>
                <span class="badge ${st.ok ? 'badge-ok' : 'badge-err'}">${st.ok ? `成功 ${formatBytes(st.sizeBytes)}` : `失败 (退出码 ${st.exitCode})`}</span>
              </div>
              ${st.stdout || st.stderr ? `<pre class="pre-log" style="width:100%; margin:0;">${escapeHtml((st.stdout || '') + (st.stderr ? '\n[STDERR]\n' + st.stderr : ''))}</pre>` : ''}
            </div>
          `,
            )
            .join('')}
        </div>
      </div>
    `
        : ''
    }
  `;

  el<HTMLInputElement>('dfTitle').addEventListener('input', (e) => {
    state.deliverForm.title = (e.target as HTMLInputElement).value;
  });
  el<HTMLInputElement>('dfSubtitle').addEventListener('input', (e) => {
    state.deliverForm.subtitle = (e.target as HTMLInputElement).value;
  });
  el<HTMLInputElement>('dfAuthor').addEventListener('input', (e) => {
    state.deliverForm.author = (e.target as HTMLInputElement).value;
  });
  el<HTMLInputElement>('dfPrefix').addEventListener('input', (e) => {
    state.deliverForm.filePrefix = (e.target as HTMLInputElement).value;
  });
  el<HTMLSelectElement>('dfHtmlPreset').addEventListener('change', (e) => {
    state.deliverForm.htmlPreset = (e.target as HTMLSelectElement).value as 'song' | 'magazine' | 'business' | 'warm';
  });
  el<HTMLSelectElement>('dfPageSize').addEventListener('change', (e) => {
    state.deliverForm.pageSize = (e.target as HTMLSelectElement).value as 'a4' | 'b5' | '16k';
  });

  const coverPick = document.getElementById('dfCoverPick') as HTMLSelectElement | null;
  if (coverPick) {
    coverPick.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      state.deliverForm.cover = val;
      el<HTMLInputElement>('dfCover').value = val;
    });
  }
  el<HTMLInputElement>('dfCover').addEventListener('input', (e) => {
    const val = (e.target as HTMLInputElement).value;
    state.deliverForm.cover = val;
    if (coverPick) {
      coverPick.value = reg.coverCandidates.includes(val) ? val : '';
    }
  });
  el<HTMLInputElement>('dfStripCites').addEventListener('change', (e) => {
    state.deliverForm.stripCites = (e.target as HTMLInputElement).checked;
  });
  el<HTMLInputElement>('dfRegenPdfMd').addEventListener('change', (e) => {
    state.deliverForm.regenPdfMd = (e.target as HTMLInputElement).checked;
  });

  el('btnResetDeliver').addEventListener('click', () => {
    syncDeliverFormFromRegistries(reg);
    renderDeliverTab();
  });
  el('btnBuildAll').addEventListener('click', () => runDeliverableBuild('all'));

  root.querySelectorAll<HTMLButtonElement>('[data-build-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.buildTarget as 'docx' | 'epub' | 'html' | 'pdf_sample' | 'pdf';
      runDeliverableBuild(target);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-open-deliver]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pth = btn.dataset.openDeliver;
      if (pth) openFileInAuxPane(pth);
    });
  });
}

/* ==================== 调度与数据请求 ==================== */
function renderAll() {
  hideTooltip();
  renderTopState();
  renderPipeline();

  el('tab-overview').classList.toggle('hidden', state.activeTab !== 'overview');
  el('tab-chapters').classList.toggle('hidden', state.activeTab !== 'chapters');
  el('tab-check').classList.toggle('hidden', state.activeTab !== 'check');
  el('tab-registries').classList.toggle('hidden', state.activeTab !== 'registries');
  el('tab-visuals').classList.toggle('hidden', state.activeTab !== 'visuals');
  el('tab-deliver').classList.toggle('hidden', state.activeTab !== 'deliver');

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  renderOverviewTab();
  renderChaptersTab();
  renderCheckTab();
  renderRegistriesTab();
  renderVisualsTab();
  renderDeliverTab();
}

async function fetchRegistries(forceResetForm = false) {
  if (!state.project || state.loadingRegistries) return;
  state.loadingRegistries = true;
  if (state.activeTab === 'registries') renderRegistriesTab();
  if (state.activeTab === 'deliver') renderDeliverTab();
  try {
    const res = await app.callServerTool({
      name: 'get_registries',
      arguments: { project_dir: state.project.projectDir },
    });
    const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
    if (sc?.registries) {
      const changedProject = state.registries?.projectDir !== sc.registries.projectDir;
      state.registries = sc.registries;
      if (forceResetForm || changedProject || !state.deliverForm.title) {
        syncDeliverFormFromRegistries(sc.registries);
      }
    }
  } catch (err) {
    showBanner(`读取登记簿失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.loadingRegistries = false;
    renderAll();
  }
}

async function runDeliverableBuild(target: 'docx' | 'epub' | 'html' | 'pdf_sample' | 'pdf' | 'all') {
  if (!state.project || state.buildingTarget) return;
  if (!state.deliverForm.title.trim()) {
    showBanner('请先填写书名后再开始构建。');
    return;
  }
  state.buildingTarget = target;
  showBanner(null);
  renderDeliverTab();

  try {
    const res = await app.callServerTool({
      name: 'build_deliverable',
      arguments: {
        project_dir: state.project.projectDir,
        version: state.version,
        target,
        title: state.deliverForm.title.trim(),
        subtitle: state.deliverForm.subtitle.trim() || undefined,
        author: state.deliverForm.author.trim() || undefined,
        slug: state.deliverForm.slug.trim() || undefined,
        file_prefix: state.deliverForm.filePrefix.trim() || undefined,
        html_preset: state.deliverForm.htmlPreset,
        page_size: state.deliverForm.pageSize,
        cover: state.deliverForm.cover.trim() || undefined,
        cover_art: state.coverForm.coverArt.trim() || undefined,
        cover_accent: state.coverForm.coverAccent.trim() || undefined,
        selling_points: state.coverForm.sellingPoints.trim() || undefined,
        cover_layout: state.coverForm.coverLayout,
        strip_cites: state.deliverForm.stripCites,
        regen_pdf_md: state.deliverForm.regenPdfMd,
      },
    });
    const sc = res.structuredContent as { buildResult?: BuildResult } | undefined;
    if (sc?.buildResult) {
      state.buildResult = sc.buildResult;
      if (state.registries) {
        state.registries.deliverables = sc.buildResult.deliverables;
      }
      showBanner(
        sc.buildResult.allOk
          ? `交付物构建完成（${target}），所有步骤均已通过！`
          : `构建完成（${target}），部分步骤未通过，请查看下方日志。`,
      );
    }
  } catch (err) {
    showBanner(`构建失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.buildingTarget = null;
    renderAll();
  }
}

async function loadProject(projectDir: string) {
  if (!projectDir.trim()) return;
  showBanner(null);
  try {
    const res = await app.callServerTool({
      name: 'get_project_overview',
      arguments: { project_dir: projectDir.trim(), version: state.version },
    });
    const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
    if (sc?.activeProject) {
      state.project = sc.activeProject;
      state.selectedStageId = null;
      state.checkResult = null;
      state.registries = null;
      state.visuals = null;
      state.buildResult = null;
      if (!state.projects.some((p) => p.path === sc.activeProject!.projectDir)) {
        state.projects.unshift({
          path: sc.activeProject.projectDir,
          name: sc.activeProject.projectName,
          hasStatus: sc.activeProject.status.exists,
          hasDrafts: sc.activeProject.stats.chapterCount > 0,
          hasBriefs: sc.activeProject.stats.briefCount > 0,
          draftCount: sc.activeProject.stats.chapterCount,
          currentStage: `Stage ${sc.activeProject.currentStageId}`,
        });
      }
      renderAll();
      if (state.activeTab === 'registries' || state.activeTab === 'deliver') {
        fetchRegistries(true);
      } else if (state.activeTab === 'visuals') {
        fetchVisualAssets(true);
      }
    }
  } catch (err) {
    showBanner(`加载目录失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

async function rescanProjects() {
  showBanner(null);
  try {
    const res = await app.callServerTool({
      name: 'scan_projects',
      arguments: {},
    });
    const sc = res.structuredContent as { projects?: DiscoveredProject[] } | undefined;
    state.projects = sc?.projects ?? [];
    if (!state.project && state.projects.length > 0) {
      await loadProject(state.projects[0].path);
    } else {
      renderAll();
    }
    showBanner(`扫描完成，共发现 ${state.projects.length} 个书籍项目。`);
  } catch (err) {
    showBanner(`扫描失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

async function runScriptCheck() {
  if (!state.project || state.checking) return;
  state.checking = true;
  showBanner(null);
  renderCheckTab();
  try {
    const res = await app.callServerTool({
      name: 'run_check',
      arguments: {
        project_dir: state.project.projectDir,
        version: state.version,
      },
    });
    const sc = res.structuredContent as { checkResult?: CheckResult } | undefined;
    if (sc?.checkResult) {
      state.checkResult = sc.checkResult;
      state.issueFilter = 'all';
    }
  } catch (err) {
    showBanner(`运行 check.py 失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.checking = false;
    renderAll();
  }
}

function applyPayload(payload: StudioPayload | undefined) {
  if (!payload) return;
  if (payload.preferredVersion === 'v1' || payload.preferredVersion === 'v2') {
    state.version = payload.preferredVersion;
  }
  if (Array.isArray(payload.discoveredProjects)) {
    state.projects = payload.discoveredProjects;
  }
  if (payload.activeProject !== undefined) {
    state.project = payload.activeProject;
  }
  if (payload.loadError) {
    showBanner(payload.loadError);
  }
  renderAll();
}

function wireEvents() {
  el('bannerClose').addEventListener('click', () => showBanner(null));
  el('btnV1').addEventListener('click', () => {
    state.version = 'v1';
    renderAll();
  });
  el('btnV2').addEventListener('click', () => {
    state.version = 'v2';
    renderAll();
  });
  el('btnRefresh').addEventListener('click', () => {
    if (state.project) loadProject(state.project.projectDir);
    else rescanProjects();
  });
  el('btnScan').addEventListener('click', rescanProjects);
  el('btnLoadPath').addEventListener('click', () => {
    loadProject(el<HTMLInputElement>('projectPathInput').value);
  });
  el<HTMLSelectElement>('projectSelect').addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (val) loadProject(val);
  });
  el('modalClose').addEventListener('click', closeModal);
  el('modalBackdrop').addEventListener('click', (e) => {
    if (e.target === el('modalBackdrop')) closeModal();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el('modalBackdrop').classList.contains('hidden')) {
      closeModal();
    }
  });
  el('btnNewBook').addEventListener('click', openNewBookWizard);

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab as 'overview' | 'chapters' | 'check' | 'registries' | 'visuals' | 'deliver';
      state.activeTab = tab;
      renderAll();
      if (
        (tab === 'registries' || tab === 'deliver') &&
        state.project &&
        (!state.registries || state.registries.projectDir !== state.project.projectDir)
      ) {
        fetchRegistries(true);
      } else if (tab === 'visuals' && state.project && (!state.visuals || state.visuals.projectDir !== state.project.projectDir)) {
        fetchVisualAssets(true);
      }
    });
  });
}

async function bootstrap() {
  wireEvents();

  app.ontoolresult = (result) => {
    applyPayload(result.structuredContent as StudioPayload | undefined);
  };

  app.onhostcontextchanged = (ctx) => {
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  };

  await app.connect();

  const caps = app.getHostCapabilities() as Record<string, unknown> | undefined;
  state.canMessage = Boolean(caps?.message);

  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  renderAll();
}

bootstrap().catch((err) => {
  showBanner(`界面初始化异常：${err instanceof Error ? err.message : String(err)}`);
});
