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
  toneSnapshots?: {
    before: ToneReportData | null;
    after: ToneReportData | null;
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
  activeTab: 'overview' | 'chapters' | 'check' | 'registries' | 'deliver';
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

  box.classList.remove('hidden');
  box.innerHTML = `
    <div style="flex:1 1 260px; min-width:0;">
      <div style="font-weight:600; margin-bottom:2px;">${escapeHtml(st.code)} · ${escapeHtml(st.name)}</div>
      <div style="font-size:12px; color:var(--color-text-secondary, #57606a);">${escapeHtml(st.summary)}</div>
      <div style="font-size:11px; color:var(--copper); margin-top:3px; font-weight:500;">${escapeHtml(st.gate)}</div>
    </div>
    <div class="controls">
      ${
        state.canMessage && state.project
          ? `<button id="btnAskStage" class="btn" type="button">让 AI 推进/核对本阶段</button>`
          : ''
      }
      <button id="btnCloseStage" class="btn" type="button">收起</button>
    </div>
  `;

  el('btnCloseStage').addEventListener('click', () => {
    state.selectedStageId = null;
    renderPipeline();
  });
  const btnAsk = document.getElementById('btnAskStage');
  if (btnAsk && state.project) {
    btnAsk.addEventListener('click', () => {
      sendPromptToChat(
        `请针对书籍项目 ${state.project!.projectDir}（${state.version.toUpperCase()}）检查或推进 ${st.code}（${st.name}）。`,
      );
    });
  }
}

function renderTopState() {
  el('btnV1').classList.toggle('active', state.version === 'v1');
  el('btnV2').classList.toggle('active', state.version === 'v2');

  const btnNew = el<HTMLButtonElement>('btnNewBook');
  btnNew.disabled = !state.canMessage;
  btnNew.title = state.canMessage ? '在当前对话启动新书创作流程' : '全局视图无所属对话';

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
          ${c.briefPath ? `<button class="btn" data-open-idx="${origIdx}" data-kind="brief" type="button">看简报</button>` : ''}
          <button class="btn" data-open-idx="${origIdx}" data-kind="draft" type="button">打开文稿</button>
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
                    <td><span class="badge ${badgeCls}">${escapeHtml(s.status)}</span></td>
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
                    <td><span class="badge ${badgeCls}">${escapeHtml(r.status)}</span></td>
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
        <button id="btnOpenRegFile" class="btn" type="button">打开原文件</button>
        <button id="btnRefreshReg" class="btn" type="button">刷新</button>
        ${
          isSources && state.canMessage && pendingSources.length > 0
            ? `<button id="btnVerifyPending" class="btn btn-primary" type="button">让 AI 核实待确认条目 (${pendingSources.length})</button>`
            : ''
        }
      </div>
    </div>
    ${summaryBarHtml}
    ${tableHtml}
  `;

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

/* ==================== Tab 5: Stage 6 交付中心 ==================== */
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
  el('tab-deliver').classList.toggle('hidden', state.activeTab !== 'deliver');

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  renderOverviewTab();
  renderChaptersTab();
  renderCheckTab();
  renderRegistriesTab();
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
  el('btnNewBook').addEventListener('click', () => {
    sendPromptToChat('写一本书：请启动非虚构畅销书创作工坊的版本选择门（V1/V2）与 Stage 0 选题立项。');
  });

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab as 'overview' | 'chapters' | 'check' | 'registries' | 'deliver';
      state.activeTab = tab;
      renderAll();
      if (
        (tab === 'registries' || tab === 'deliver') &&
        state.project &&
        (!state.registries || state.registries.projectDir !== state.project.projectDir)
      ) {
        fetchRegistries(true);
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
