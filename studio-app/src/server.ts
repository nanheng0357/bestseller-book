import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://bestseller-book/studio.html';

function parseArgs(argv: string[]) {
  let pluginRoot = path.resolve(__dirname, '../..');
  let dataDir = path.join(pluginRoot, '.studio-data');
  for (const arg of argv) {
    if (arg.startsWith('--plugin-root=')) {
      pluginRoot = path.resolve(arg.slice('--plugin-root='.length));
    } else if (arg.startsWith('--data-dir=')) {
      dataDir = path.resolve(arg.slice('--data-dir='.length));
    }
  }
  return { pluginRoot, dataDir };
}

const { pluginRoot: PLUGIN_ROOT, dataDir: DATA_DIR } = parseArgs(process.argv.slice(2));
const RECENT_FILE = path.join(DATA_DIR, 'recent.json');

interface BookVersionInfo {
  version: 'v1' | 'v2';
}

interface RecentState {
  lastProjectDir?: string;
  recentProjects: string[];
  preferredVersion?: 'v1' | 'v2';
}

async function loadRecentState(): Promise<RecentState> {
  try {
    const raw = await fs.readFile(RECENT_FILE, 'utf8');
    const parsed = JSON.parse(raw) as RecentState;
    return {
      lastProjectDir: parsed.lastProjectDir,
      recentProjects: Array.isArray(parsed.recentProjects) ? parsed.recentProjects : [],
      preferredVersion: parsed.preferredVersion === 'v1' ? 'v1' : 'v2',
    };
  } catch {
    return { recentProjects: [], preferredVersion: 'v2' };
  }
}

async function saveRecentProject(projectDir: string, version?: 'v1' | 'v2'): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const state = await loadRecentState();
    const normalized = path.resolve(projectDir);
    const list = [normalized, ...state.recentProjects.filter((p) => path.resolve(p) !== normalized)].slice(0, 12);
    const next: RecentState = {
      lastProjectDir: normalized,
      recentProjects: list,
      preferredVersion: version ?? state.preferredVersion ?? 'v2',
    };
    await fs.writeFile(RECENT_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // 忽略持久化失败，不阻塞主流程
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function isDir(target: string): Promise<boolean> {
  try {
    const st = await fs.stat(target);
    return st.isDirectory();
  } catch {
    return false;
  }
}

async function isBookProjectDir(dirPath: string): Promise<boolean> {
  if (!(await isDir(dirPath))) return false;
  const markers = ['STATUS.md', 'drafts', 'briefs', 'sources.txt', 'terms.txt'];
  for (const m of markers) {
    if (await exists(path.join(dirPath, m))) return true;
  }
  return false;
}

export interface DiscoveredProject {
  path: string;
  name: string;
  hasStatus: boolean;
  hasDrafts: boolean;
  hasBriefs: boolean;
  draftCount: number;
  currentStage: string;
}

function parseStatusMarkdown(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);
  const fieldMap: Array<[string, RegExp]> = [
    ['project', /^[-*]\s*项目[：:]\s*(.+)$/],
    ['stage', /^[-*]\s*当前阶段[：:]\s*(.+)$/],
    ['updatedAt', /^[-*]\s*最后更新[：:]\s*(.+)$/],
    ['completedChapters', /^[-*]\s*已完成章节[：:]\s*(.+)$/],
    ['reworkItems', /^[-*]\s*待返工事项[：:]\s*(.+)$/],
    ['blockers', /^[-*]\s*阻塞问题[：:]\s*(.+)$/],
    ['pendingConfirmations', /^[-*]\s*待用户确认事项[：:]\s*(.+)$/],
    ['nextSteps', /^[-*]\s*下一步[：:]\s*(.+)$/],
    ['notes', /^[-*]\s*备注[：:]\s*(.+)$/],
  ];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    for (const [key, regex] of fieldMap) {
      const m = line.match(regex);
      if (m && m[1]) {
        result[key] = m[1].trim();
      }
    }
  }
  return result;
}

function inferStageId(stageText: string, artifacts: Record<string, boolean>, draftCount: number, briefCount: number): string {
  const s = stageText || '';
  if (/Stage\s*6|交付/i.test(s)) return '6';
  if (/Stage\s*5|审稿/i.test(s)) return '5';
  if (/Stage\s*4|全稿/i.test(s)) return '4';
  if (/Stage\s*3\.5|简报/i.test(s)) return '3.5';
  if (/Stage\s*3(?!\.)|样章/i.test(s)) return '3';
  if (/Stage\s*2|大纲/i.test(s)) return '2';
  if (/Stage\s*1|书名|命名/i.test(s)) return '1';
  if (/Stage\s*0|立项/i.test(s)) return '0';

  if (artifacts.hasDeliveryNote || artifacts.hasHtmlEbook || artifacts.hasDocx || artifacts.hasEpub) return '6';
  if (artifacts.hasReviewReport) return '5';
  if (draftCount > 2) return '4';
  if (briefCount > 0) return '3.5';
  if (draftCount > 0 || artifacts.hasStyleCard) return '3';
  if (artifacts.hasOutline) return '2';
  if (artifacts.hasTitleList) return '1';
  if (artifacts.hasTopicBrief) return '0';
  return '0';
}

function countEffectiveChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

function extractFirstHeading(text: string, fallbackName: string): string {
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    return line.replace(/^#+\s*/, '').trim();
  }
  return fallbackName;
}

async function scanProjects(extraRoots: string[] = []): Promise<DiscoveredProject[]> {
  const recent = await loadRecentState();
  const candidates = new Set<string>();

  const roots = [
    ...extraRoots,
    process.cwd(),
    path.join(process.cwd(), 'books'),
    path.join(os.homedir(), '.gemini', 'antigravity', 'scratch'),
  ];

  for (const p of recent.recentProjects) {
    candidates.add(path.resolve(p));
  }

  for (const root of roots) {
    const resolved = path.resolve(root);
    if (!(await isDir(resolved))) continue;
    if (await isBookProjectDir(resolved)) {
      candidates.add(resolved);
    }
    try {
      const entries = await fs.readdir(resolved, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
        const sub = path.join(resolved, ent.name);
        if (await isBookProjectDir(sub)) {
          candidates.add(sub);
        }
        const subBooks = path.join(sub, 'books');
        if (await isDir(subBooks)) {
          const bookEntries = await fs.readdir(subBooks, { withFileTypes: true });
          for (const b of bookEntries) {
            if (b.isDirectory()) {
              const bp = path.join(subBooks, b.name);
              if (await isBookProjectDir(bp)) candidates.add(bp);
            }
          }
        }
      }
    } catch {
      // 忽略无权限目录
    }
  }

  const projects: DiscoveredProject[] = [];
  for (const dir of candidates) {
    if (!(await isBookProjectDir(dir))) continue;
    const statusPath = path.join(dir, 'STATUS.md');
    const draftsPath = path.join(dir, 'drafts');
    const briefsPath = path.join(dir, 'briefs');
    const hasStatus = await exists(statusPath);
    const hasDrafts = await isDir(draftsPath);
    const hasBriefs = await isDir(briefsPath);

    let draftCount = 0;
    if (hasDrafts) {
      const files = await fs.readdir(draftsPath);
      draftCount = files.filter((f) => /\.(md|txt)$/i.test(f)).length;
    }

    let name = path.basename(dir);
    let currentStage = '未记录';
    if (hasStatus) {
      const raw = await fs.readFile(statusPath, 'utf8');
      const parsed = parseStatusMarkdown(raw);
      if (parsed.project && !/^（.*）$/.test(parsed.project)) name = parsed.project;
      if (parsed.stage) currentStage = parsed.stage;
    }

    projects.push({
      path: dir,
      name,
      hasStatus,
      hasDrafts,
      hasBriefs,
      draftCount,
      currentStage,
    });
  }

  return projects.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

async function countWordlistEntries(filePath: string): Promise<{ exists: boolean; count: number }> {
  if (!(await exists(filePath))) return { exists: false, count: 0 };
  const content = await fs.readFile(filePath, 'utf8');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  return { exists: true, count: lines.length };
}

async function summarizeSources(filePath: string) {
  if (!(await exists(filePath))) {
    return { exists: false, total: 0, verified: 0, pending: 0, unverifiable: 0 };
  }
  const content = await fs.readFile(filePath, 'utf8');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  let verified = 0;
  let pending = 0;
  let unverifiable = 0;
  for (const line of lines) {
    if (line.includes('已核实')) verified++;
    else if (line.includes('无法核实')) unverifiable++;
    else pending++;
  }
  return { exists: true, total: lines.length, verified, pending, unverifiable };
}

async function buildProjectOverview(projectDir: string) {
  const resolved = path.resolve(projectDir);
  if (!(await isDir(resolved))) {
    throw new Error(`项目目录不存在: ${resolved}`);
  }

  const rootFiles = await fs.readdir(resolved).catch(() => [] as string[]);
  const artifacts = {
    hasTopicBrief: rootFiles.some((f) => /选题|立项|topic/i.test(f)),
    hasTitleList: rootFiles.some((f) => /书名|naming|title/i.test(f)),
    hasOutline: rootFiles.some((f) => /大纲|目录|outline/i.test(f)),
    hasFramework: rootFiles.includes('framework.md') || (await exists(path.join(resolved, 'references', 'framework.md'))),
    hasStyleCard: rootFiles.some((f) => /规范卡|style/i.test(f)),
    hasReviewReport: rootFiles.some((f) => /审稿报告|review/i.test(f)),
    hasDeliveryNote: rootFiles.some((f) => /交付说明|delivery/i.test(f)),
    hasDocx: rootFiles.some((f) => /\.docx$/i.test(f)),
    hasEpub: rootFiles.some((f) => /\.epub$/i.test(f)),
    hasPdf: rootFiles.some((f) => /\.pdf$/i.test(f)),
    hasHtmlEbook: rootFiles.some((f) => /手机精装版.*\.html$/i.test(f)),
  };

  let statusRaw = '';
  let statusParsed: Record<string, string> = {};
  const statusPath = path.join(resolved, 'STATUS.md');
  if (await exists(statusPath)) {
    statusRaw = await fs.readFile(statusPath, 'utf8');
    statusParsed = parseStatusMarkdown(statusRaw);
  }

  const briefsDir = path.join(resolved, 'briefs');
  const briefMap = new Map<string, { file: string; path: string; title: string }>();
  if (await isDir(briefsDir)) {
    const bFiles = (await fs.readdir(briefsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort();
    for (const f of bFiles) {
      const fp = path.join(briefsDir, f);
      const txt = await fs.readFile(fp, 'utf8').catch(() => '');
      const key = f.replace(/\.(md|txt)$/i, '');
      briefMap.set(key, {
        file: f,
        path: fp,
        title: extractFirstHeading(txt, key),
      });
    }
  }

  const draftsDir = path.join(resolved, 'drafts');
  const chapters: Array<{
    file: string;
    path: string;
    title: string;
    chars: number;
    hasTodoMark: boolean;
    briefPath?: string;
    briefFile?: string;
  }> = [];
  let totalChars = 0;

  if (await isDir(draftsDir)) {
    const dFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort();
    for (const f of dFiles) {
      const fp = path.join(draftsDir, f);
      const txt = await fs.readFile(fp, 'utf8').catch(() => '');
      const chars = countEffectiveChars(txt);
      totalChars += chars;
      const stem = f.replace(/\.(md|txt)$/i, '');
      const matchedBrief = briefMap.get(stem);
      chapters.push({
        file: f,
        path: fp,
        title: extractFirstHeading(txt, stem),
        chars,
        hasTodoMark: txt.includes('[待核实]'),
        briefPath: matchedBrief?.path,
        briefFile: matchedBrief?.file,
      });
    }
  }

  const extraBriefs = Array.from(briefMap.values()).filter(
    (b) => !chapters.some((c) => c.briefPath === b.path),
  );

  const figsDir = path.join(draftsDir, 'figs');
  let figCount = 0;
  if (await isDir(figsDir)) {
    const figFiles = await fs.readdir(figsDir);
    figCount = figFiles.filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f)).length;
  }

  const wordlists = {
    terms: await countWordlistEntries(path.join(resolved, 'terms.txt')),
    banned: await countWordlistEntries(path.join(resolved, 'banned.txt')),
    roster: await countWordlistEntries(path.join(resolved, 'roster.txt')),
    required: await countWordlistEntries(path.join(resolved, 'required.txt')),
    aiFlavor: await countWordlistEntries(path.join(resolved, 'ai_flavor.txt')),
    jargon: await countWordlistEntries(path.join(resolved, 'jargon.txt')),
    sources: await summarizeSources(path.join(resolved, 'sources.txt')),
  };

  const currentStageId = inferStageId(statusParsed.stage ?? '', artifacts, chapters.length, briefMap.size);

  async function readOptionalJson(fileName: string): Promise<unknown> {
    const fp = path.join(resolved, fileName);
    if (!(await exists(fp))) return null;
    try {
      return JSON.parse(await fs.readFile(fp, 'utf8'));
    } catch {
      return null;
    }
  }

  const toneSnapshots = {
    before: await readOptionalJson('tone-before.json'),
    after: await readOptionalJson('tone-after.json'),
  };

  const findStageFile = (pattern: RegExp) => {
    const match = rootFiles.find((f) => pattern.test(f));
    return match ? path.join(resolved, match) : null;
  };
  const stageFiles: Record<string, Array<{ label: string; path: string; exists: boolean }>> = {
    '0': [{ label: '选题立项书', path: findStageFile(/选题|立项|topic/i) || path.join(resolved, 'topic-brief.md'), exists: artifacts.hasTopicBrief }],
    '1': [{ label: '书名备选清单', path: findStageFile(/书名|naming|title/i) || path.join(resolved, 'naming-candidates.md'), exists: artifacts.hasTitleList }],
    '2': [
      { label: '目录与大纲', path: findStageFile(/大纲|目录|outline/i) || path.join(resolved, 'outline.md'), exists: artifacts.hasOutline },
      { label: '理论框架说明书', path: path.join(resolved, 'framework.md'), exists: artifacts.hasFramework },
    ],
    '3': [{ label: '写作规范卡', path: findStageFile(/规范卡|style/i) || path.join(resolved, 'style-card.md'), exists: artifacts.hasStyleCard }],
    '3.5': [{ label: '项目状态 (STATUS.md)', path: statusPath, exists: Boolean(statusRaw) }],
    '4': [{ label: '项目状态 (STATUS.md)', path: statusPath, exists: Boolean(statusRaw) }],
    '5': [{ label: '审稿报告', path: findStageFile(/审稿报告|review/i) || path.join(resolved, 'review-report.md'), exists: artifacts.hasReviewReport }],
    '6': [
      { label: '交付说明', path: findStageFile(/交付说明|delivery/i) || path.join(resolved, '交付说明.md'), exists: artifacts.hasDeliveryNote },
      { label: 'PDF 排版源 (book_source.md)', path: path.join(resolved, 'book_source.md'), exists: rootFiles.includes('book_source.md') },
    ],
  };

  return {
    projectDir: resolved,
    projectName: statusParsed.project || path.basename(resolved),
    currentStageId,
    status: {
      exists: Boolean(statusRaw),
      path: statusPath,
      parsed: statusParsed,
      raw: statusRaw,
    },
    artifacts,
    stageFiles,
    stats: {
      chapterCount: chapters.length,
      briefCount: briefMap.size,
      totalChars,
      figCount,
      todoChapters: chapters.filter((c) => c.hasTodoMark).length,
    },
    chapters,
    extraBriefs,
    wordlists,
    toneSnapshots,
  };
}

interface CheckIssue {
  level: 'ERROR' | 'WARNING' | 'INFO';
  text: string;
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

function runPythonScript(scriptPath: string, args: string[], cwd: string) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn('python', [scriptPath, ...args], {
      cwd,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function parseSourcesFile(filePath: string): Promise<SourceEntry[]> {
  if (!(await exists(filePath))) return [];
  const content = await fs.readFile(filePath, 'utf8');
  const entries: SourceEntry[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    const parts = raw.split('|').map((s) => s.trim());
    entries.push({
      id: parts[0] || `L${i + 1}`,
      claim: parts[1] || '',
      source: parts[2] || '',
      status: parts[3] || '待核实',
      lineNo: i + 1,
    });
  }
  return entries;
}

async function parseRosterFile(filePath: string): Promise<RosterEntry[]> {
  if (!(await exists(filePath))) return [];
  const content = await fs.readFile(filePath, 'utf8');
  const entries: RosterEntry[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    const parts = raw.split('|').map((s) => s.trim());
    entries.push({
      name: parts[0] || '',
      firstChapter: parts[1] || '',
      status: parts[2] || '',
      note: parts.slice(3).join(' | '),
      lineNo: i + 1,
    });
  }
  return entries;
}

function parseBookSourceFrontMatter(content: string): Record<string, string> {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    if (v) meta[k] = v;
  }
  return meta;
}

async function collectDeliverables(resolved: string): Promise<DeliverableFileInfo[]> {
  const entries = await fs.readdir(resolved, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);

  async function pick(
    kind: DeliverableFileInfo['kind'],
    label: string,
    matcher: (name: string) => boolean,
  ): Promise<DeliverableFileInfo> {
    const matched = files.filter(matcher);
    if (matched.length === 0) return { kind, label, exists: false };
    const name = matched[0];
    const fp = path.join(resolved, name);
    const st = await fs.stat(fp).catch(() => null);
    return {
      kind,
      label,
      exists: true,
      fileName: name,
      path: fp,
      sizeBytes: st?.size,
      mtime: st?.mtime.toISOString(),
    };
  }

  return [
    await pick('docx', '终稿 DOCX', (n) => /\.docx$/i.test(n) && !n.startsWith('~$')),
    await pick('epub', 'EPUB 电子书', (n) => /\.epub$/i.test(n)),
    await pick('html', '精装 HTML 电子书', (n) => /手机精装版.*\.html$/i.test(n) || /\.html$/i.test(n)),
    await pick('pdf_sample', '排版样张 PDF', (n) => /样张.*\.pdf$/i.test(n)),
    await pick('pdf', '铜金排版 PDF', (n) => /\.pdf$/i.test(n) && !/样张/i.test(n)),
    await pick('pdf_md', 'PDF 排版源 MD', (n) => n === 'book_source.md' || /稿件\.md$/i.test(n)),
  ];
}

async function getProjectRegistries(projectDir: string) {
  const resolved = path.resolve(projectDir);
  if (!(await isDir(resolved))) {
    throw new Error(`项目目录不存在: ${resolved}`);
  }

  const sourcesPath = path.join(resolved, 'sources.txt');
  const rosterPath = path.join(resolved, 'roster.txt');
  const sources = await parseSourcesFile(sourcesPath);
  const roster = await parseRosterFile(rosterPath);

  const statusPath = path.join(resolved, 'STATUS.md');
  const statusParsed = (await exists(statusPath))
    ? parseStatusMarkdown(await fs.readFile(statusPath, 'utf8'))
    : {};

  const bookSourcePath = path.join(resolved, 'book_source.md');
  const frontMeta = (await exists(bookSourcePath))
    ? parseBookSourceFrontMatter(await fs.readFile(bookSourcePath, 'utf8'))
    : {};

  const rootFiles = await fs.readdir(resolved).catch(() => [] as string[]);
  const coverCandidates: string[] = [];
  const coverRegex = /(?:^|[-_\s])(cover|封面)(?:[-_.\s]|$)/i;
  for (const f of rootFiles) {
    if (/\.(png|jpe?g|webp)$/i.test(f) && coverRegex.test(f)) {
      coverCandidates.push(path.join(resolved, f));
    }
  }
  const figsDir = path.join(resolved, 'drafts', 'figs');
  if (await isDir(figsDir)) {
    const figFiles = await fs.readdir(figsDir).catch(() => [] as string[]);
    for (const f of figFiles) {
      if (/\.(png|jpe?g|webp)$/i.test(f) && coverRegex.test(f)) {
        coverCandidates.push(path.join(figsDir, f));
      }
    }
  }

  const coverWeight = (p: string) => {
    const base = path.basename(p).toLowerCase();
    if (/cover_full|完整封面/.test(base)) return 0;
    if (/cover_art|底画/.test(base)) return 2;
    return 1;
  };
  coverCandidates.sort((a, b) => coverWeight(a) - coverWeight(b) || a.localeCompare(b));

  const rawTitle = frontMeta.title || statusParsed.project || path.basename(resolved);
  const cleanTitle = rawTitle.replace(/^[《「]|[》」]$/g, '').trim();

  return {
    projectDir: resolved,
    sourcesPath,
    rosterPath,
    sources,
    roster,
    deliverables: await collectDeliverables(resolved),
    coverCandidates,
    defaults: {
      title: cleanTitle,
      subtitle: frontMeta.subtitle || '',
      author: frontMeta.author || '',
      slug: frontMeta.slug || path.basename(resolved),
      themes: frontMeta.themes || '',
      filePrefix: cleanTitle.replace(/[\\/:*?"<>|]/g, '').slice(0, 24) || path.basename(resolved),
      cover: coverCandidates[0] || '',
    },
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

async function buildDeliverable(params: {
  projectDir: string;
  version: 'v1' | 'v2';
  target: 'docx' | 'epub' | 'html' | 'pdf_sample' | 'pdf' | 'all';
  title: string;
  subtitle?: string;
  author?: string;
  slug?: string;
  filePrefix?: string;
  htmlPreset?: 'song' | 'magazine' | 'business' | 'warm';
  pageSize?: 'a4' | 'b5' | '16k';
  cover?: string;
  coverArt?: string;
  coverAccent?: string;
  sellingPoints?: string;
  coverLayout?: string;
  stripCites?: boolean;
  regenPdfMd?: boolean;
}) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  if (!(await isDir(draftsDir))) {
    throw new Error(`未找到 drafts/ 目录: ${draftsDir}`);
  }

  const skillFolder = params.version === 'v1' ? 'local-bestseller-book' : 'local-bestseller-book-v2';
  const skillBinDir = path.join(PLUGIN_ROOT, 'skills', skillFolder, 'bin');
  const pdfSkillDir = path.resolve(PLUGIN_ROOT, '..', 'book-pdf-style', 'skills', 'local-book-pdf-style');

  const safePrefix = (params.filePrefix || params.title || path.basename(resolved))
    .replace(/[\\/:*?"<>|]/g, '')
    .trim() || 'book';
  const stripFlag = params.stripCites !== false;
  const coverPath = params.cover?.trim() || '';
  const steps: BuildStepResult[] = [];

  async function runStep(stepName: string, scriptPath: string, args: string[], outputPath?: string) {
    if (!(await exists(scriptPath))) {
      steps.push({
        step: stepName,
        ok: false,
        exitCode: 1,
        outputPath,
        stdout: '',
        stderr: `脚本不存在: ${scriptPath}`,
      });
      return false;
    }
    const res = await runPythonScript(scriptPath, args, resolved);
    let sizeBytes: number | undefined;
    if (outputPath && (await exists(outputPath))) {
      sizeBytes = (await fs.stat(outputPath)).size;
    }
    steps.push({
      step: stepName,
      ok: res.code === 0,
      exitCode: res.code,
      outputPath,
      sizeBytes,
      stdout: res.stdout,
      stderr: res.stderr,
    });
    return res.code === 0;
  }

  const want = (t: string) => params.target === 'all' || params.target === t;

  if (want('docx')) {
    const outDocx = path.join(resolved, `${safePrefix}.docx`);
    const args = ['--dir', 'drafts/', '--title', params.title, '--output', outDocx];
    if (params.subtitle) args.push('--subtitle', params.subtitle);
    if (params.author) args.push('--author', params.author);
    if (coverPath) args.push('--cover', coverPath);
    if (stripFlag) args.push('--strip-cites');
    await runStep('生成终稿 DOCX', path.join(skillBinDir, 'make_docx.py'), args, outDocx);
  }

  if (want('epub')) {
    const outEpub = path.join(resolved, `${safePrefix}.epub`);
    const args = ['--dir', 'drafts/', '--title', params.title, '--output', outEpub];
    if (params.author) args.push('--author', params.author);
    if (coverPath) args.push('--cover', coverPath);
    if (stripFlag) args.push('--strip-cites');
    await runStep('生成 EPUB 电子书', path.join(skillBinDir, 'make_epub.py'), args, outEpub);
  }

  if (want('html')) {
    const outHtml = path.join(resolved, `${safePrefix}-手机精装版.html`);
    const args = [
      '--dir',
      'drafts/',
      '--title',
      params.title,
      '--output',
      outHtml,
      '--preset',
      params.htmlPreset || 'song',
    ];
    if (params.subtitle) args.push('--subtitle', params.subtitle);
    if (params.author) args.push('--author', params.author);
    if (params.slug) args.push('--slug', params.slug);
    if (stripFlag) args.push('--strip-cites');
    await runStep('生成精装 HTML 电子书', path.join(skillBinDir, 'make_html.py'), args, outHtml);
  }

  const needPdfSample = params.target === 'pdf_sample';
  const needFullPdf = want('pdf');
  if (needPdfSample || needFullPdf) {
    const pdfMdPath = path.join(resolved, 'book_source.md');
    let mdReady = await exists(pdfMdPath);
    if (!mdReady || params.regenPdfMd) {
      const mdArgs = ['--dir', 'drafts/', '--title', params.title, '--output', pdfMdPath];
      if (params.subtitle) mdArgs.push('--subtitle', params.subtitle);
      if (params.author) mdArgs.push('--author', params.author);
      if (params.slug) mdArgs.push('--slug', params.slug);
      if (coverPath) mdArgs.push('--cover', coverPath);
      if (params.coverArt?.trim()) mdArgs.push('--cover-art', params.coverArt.trim());
      if (params.coverAccent?.trim()) mdArgs.push('--cover-accent', params.coverAccent.trim());
      if (params.sellingPoints?.trim()) mdArgs.push('--selling-points', params.sellingPoints.trim());
      if (params.coverLayout?.trim()) mdArgs.push('--cover-layout', params.coverLayout.trim());
      if (stripFlag) mdArgs.push('--strip-cites');
      mdReady = await runStep('生成 PDF 排版源 Markdown', path.join(skillBinDir, 'make_pdf_md.py'), mdArgs, pdfMdPath);
    }

    if (mdReady) {
      const buildPy = path.join(pdfSkillDir, 'build.py');
      const checkPdfPy = path.join(pdfSkillDir, 'bin', 'check.py');
      const pageSize = params.pageSize || 'a4';

      if (needPdfSample) {
        const outSample = path.join(resolved, `${safePrefix}-排版样张.pdf`);
        const args = [
          pdfMdPath,
          '-o',
          outSample,
          '--page-size',
          pageSize,
          '--sample',
          '--asset-dir',
          draftsDir,
        ];
        if (stripFlag) args.push('--strip-cites');
        const built = await runStep('构建铜金排版样张 PDF', buildPy, args, outSample);
        if (built) {
          await runStep('验收样张 PDF', checkPdfPy, [outSample], outSample);
        }
      }

      if (needFullPdf) {
        const outPdf = path.join(resolved, `${safePrefix}.pdf`);
        const args = [pdfMdPath, '-o', outPdf, '--page-size', pageSize, '--asset-dir', draftsDir];
        if (stripFlag) args.push('--strip-cites');
        const built = await runStep('构建铜金全书 PDF', buildPy, args, outPdf);
        if (built) {
          await runStep('验收全书 PDF', checkPdfPy, [outPdf], outPdf);
        }
      }
    }
  }

  return {
    target: params.target,
    allOk: steps.length > 0 && steps.every((s) => s.ok),
    steps,
    deliverables: await collectDeliverables(resolved),
  };
}

async function runCheckScript(params: {
  projectDir: string;
  version: 'v1' | 'v2';
  maxSentence?: number;
  noHookCheck?: boolean;
}) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  if (!(await isDir(draftsDir))) {
    throw new Error(`未找到 drafts/ 目录: ${draftsDir}`);
  }

  const skillFolder = params.version === 'v1' ? 'local-bestseller-book' : 'local-bestseller-book-v2';
  const scriptPath = path.join(PLUGIN_ROOT, 'skills', skillFolder, 'bin', 'check.py');
  if (!(await exists(scriptPath))) {
    throw new Error(`找不到检查脚本: ${scriptPath}`);
  }

  const args = [scriptPath, '--dir', 'drafts/'];
  if (typeof params.maxSentence === 'number' && params.maxSentence > 0) {
    args.push('--max-sentence', String(params.maxSentence));
  }
  if (params.noHookCheck) {
    args.push('--no-hook-check');
  }

  let toneJsonPath: string | null = null;
  if (params.version === 'v2') {
    await fs.mkdir(DATA_DIR, { recursive: true });
    toneJsonPath = path.join(DATA_DIR, `tone-report-${Date.now()}.json`);
    args.push('--tone-json', toneJsonPath);
  }

  const runResult = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn('python', args, {
      cwd: resolved,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });

  let toneReport: unknown = null;
  if (toneJsonPath) {
    try {
      const rawTone = await fs.readFile(toneJsonPath, 'utf8');
      toneReport = JSON.parse(rawTone);
    } catch {
      toneReport = null;
    } finally {
      await fs.unlink(toneJsonPath).catch(() => undefined);
    }
  }

  const issues: CheckIssue[] = [];
  let section: 'ERROR' | 'WARNING' | null = null;
  let parsedErrorCount: number | null = null;
  let parsedWarningCount: number | null = null;

  for (const rawLine of runResult.stdout.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const errHeader = trimmed.match(/^\[ERROR\]\s*(\d+)\s*处[：:]/);
    if (errHeader) {
      section = 'ERROR';
      parsedErrorCount = Number(errHeader[1]);
      continue;
    }

    const warnHeader = trimmed.match(/^\[WARNING\]\s*(\d+)\s*处[：:]/);
    if (warnHeader) {
      section = 'WARNING';
      parsedWarningCount = Number(warnHeader[1]);
      continue;
    }

    if (/^检查结果[：:]/.test(trimmed)) {
      section = null;
      continue;
    }

    if (section && /^\s{2,}/.test(rawLine)) {
      issues.push({ level: section, text: trimmed });
    }
  }

  return {
    version: params.version,
    exitCode: runResult.code,
    passed: runResult.code === 0,
    errorCount: parsedErrorCount ?? issues.filter((i) => i.level === 'ERROR').length,
    warningCount: parsedWarningCount ?? issues.filter((i) => i.level === 'WARNING').length,
    issues: issues.slice(0, 200),
    stdout: runResult.stdout,
    stderr: runResult.stderr,
    toneReport,
  };
}

async function readAppHtml(): Promise<string> {
  const overridePath = process.env.BESTSELLER_APP_HTML;
  const htmlPath = overridePath
    ? path.resolve(overridePath)
    : path.join(PLUGIN_ROOT, 'studio-app', 'dist', 'app.html');
  return fs.readFile(htmlPath, 'utf8');
}

const server = new McpServer({
  name: 'bestseller-book-studio',
  version: '0.1.0',
});

registerAppResource(
  server,
  'Bestseller Book Studio UI',
  APP_URI,
  {
    description: '非虚构畅销书创作工坊可视化面板',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = await readAppHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
        },
      ],
    };
  },
);

registerAppTool(
  server,
  'open_studio',
  {
    title: '畅销书创作工坊',
    description: '打开非虚构畅销书创作工坊可视化面板，查看阶段进度、章节字数与审稿状态',
    inputSchema: {
      project_dir: z.string().optional().describe('可选：书籍项目根目录路径'),
      workspace_dirs: z.array(z.string()).optional().describe('可选：额外扫描的工作区目录列表'),
      version: z.enum(['v1', 'v2']).optional().describe('可选：默认使用的技能版本 v1 或 v2'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '畅销书创作工坊' },
          { type: 'global', title: '畅销书创作工坊' },
        ],
      },
    },
  },
  async ({ project_dir, workspace_dirs, version }) => {
    const recent = await loadRecentState();
    const discovered = await scanProjects(workspace_dirs ?? []);
    const activeVersion = version ?? recent.preferredVersion ?? 'v2';

    let targetDir = project_dir ? path.resolve(project_dir) : undefined;
    if (!targetDir && recent.lastProjectDir && (await isBookProjectDir(recent.lastProjectDir))) {
      targetDir = recent.lastProjectDir;
    }
    if (!targetDir && discovered.length > 0) {
      targetDir = discovered[0].path;
    }

    let overview: Awaited<ReturnType<typeof buildProjectOverview>> | null = null;
    let loadError: string | null = null;
    if (targetDir) {
      try {
        overview = await buildProjectOverview(targetDir);
        await saveRecentProject(targetDir, activeVersion);
      } catch (err) {
        loadError = err instanceof Error ? err.message : String(err);
      }
    }

    const summaryText = overview
      ? `已打开《${overview.projectName}》（${overview.projectDir}），当前 Stage ${overview.currentStageId}，已有初稿 ${overview.stats.chapterCount} 章（${overview.stats.totalChars} 字）。`
      : `已打开非虚构畅销书创作工坊，共发现 ${discovered.length} 个书籍项目。`;

    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent: {
        pluginRoot: PLUGIN_ROOT,
        preferredVersion: activeVersion,
        discoveredProjects: discovered,
        activeProject: overview,
        loadError,
      },
    };
  },
);

server.registerTool(
  'scan_projects',
  {
    title: '扫描书籍项目',
    description: '扫描指定工作区或默认目录下的非虚构畅销书项目',
    inputSchema: {
      workspace_dirs: z.array(z.string()).optional().describe('待扫描的目录列表'),
    },
  },
  async ({ workspace_dirs }) => {
    const projects = await scanProjects(workspace_dirs ?? []);
    return {
      content: [
        {
          type: 'text',
          text:
            projects.length > 0
              ? `发现 ${projects.length} 个书籍项目：\n` +
                projects.map((p) => `- ${p.name} (${p.path}) [${p.currentStage}]`).join('\n')
              : '未在默认目录或指定目录中发现包含 STATUS.md / drafts/ 的书籍项目。',
        },
      ],
      structuredContent: {
        projects,
      },
    };
  },
);

server.registerTool(
  'get_project_overview',
  {
    title: '读取书籍项目概览',
    description: '仅供 UI 调用：读取指定书籍目录的阶段、章节与词表状态',
    inputSchema: {
      project_dir: z.string().describe('书籍项目目录路径'),
      version: z.enum(['v1', 'v2']).optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ project_dir, version }) => {
    const overview = await buildProjectOverview(project_dir);
    await saveRecentProject(project_dir, version);
    return {
      content: [{ type: 'text', text: `已加载《${overview.projectName}》` }],
      structuredContent: {
        activeProject: overview,
      },
    };
  },
);

server.registerTool(
  'run_check',
  {
    title: '运行书稿检查脚本',
    description: '仅供 UI 调用：对当前项目 drafts/ 运行 V1 或 V2 的 bin/check.py',
    inputSchema: {
      project_dir: z.string().describe('书籍项目目录路径'),
      version: z.enum(['v1', 'v2']).default('v2'),
      max_sentence: z.number().optional(),
      no_hook_check: z.boolean().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ project_dir, version, max_sentence, no_hook_check }) => {
    const result = await runCheckScript({
      projectDir: project_dir,
      version,
      maxSentence: max_sentence,
      noHookCheck: no_hook_check,
    });
    return {
      content: [
        {
          type: 'text',
          text: `check.py (${version.toUpperCase()}) 执行完成：退出码 ${result.exitCode}，ERROR ${result.errorCount}，WARNING ${result.warningCount}`,
        },
      ],
      structuredContent: {
        checkResult: result,
      },
    };
  },
);

server.registerTool(
  'get_registries',
  {
    title: '读取登记簿与交付物状态',
    description: '仅供 UI 调用：读取 sources.txt、roster.txt 与 Stage 6 交付物清单',
    inputSchema: {
      project_dir: z.string().describe('书籍项目目录路径'),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ project_dir }) => {
    const registries = await getProjectRegistries(project_dir);
    return {
      content: [
        {
          type: 'text',
          text: `已读取登记簿：来源 ${registries.sources.length} 条，人物/案例 ${registries.roster.length} 条`,
        },
      ],
      structuredContent: {
        registries,
      },
    };
  },
);

server.registerTool(
  'build_deliverable',
  {
    title: '构建 Stage 6 交付物',
    description: '仅供 UI 调用：一键导出 DOCX / EPUB / 精装 HTML / 铜金排版 PDF 并执行验收',
    inputSchema: {
      project_dir: z.string().describe('书籍项目目录路径'),
      version: z.enum(['v1', 'v2']).default('v2'),
      target: z.enum(['docx', 'epub', 'html', 'pdf_sample', 'pdf', 'all']),
      title: z.string().min(1),
      subtitle: z.string().optional(),
      author: z.string().optional(),
      slug: z.string().optional(),
      file_prefix: z.string().optional(),
      html_preset: z.enum(['song', 'magazine', 'business', 'warm']).optional(),
      page_size: z.enum(['a4', 'b5', '16k']).optional(),
      cover: z.string().optional(),
      cover_art: z.string().optional(),
      cover_accent: z.string().optional(),
      selling_points: z.string().optional(),
      cover_layout: z.enum(['editorial', 'fullbleed']).optional(),
      strip_cites: z.boolean().optional(),
      regen_pdf_md: z.boolean().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args) => {
    const result = await buildDeliverable({
      projectDir: args.project_dir,
      version: args.version,
      target: args.target,
      title: args.title,
      subtitle: args.subtitle,
      author: args.author,
      slug: args.slug,
      filePrefix: args.file_prefix,
      htmlPreset: args.html_preset,
      pageSize: args.page_size,
      cover: args.cover,
      coverArt: args.cover_art,
      coverAccent: args.cover_accent,
      sellingPoints: args.selling_points,
      coverLayout: args.cover_layout,
      stripCites: args.strip_cites,
      regenPdfMd: args.regen_pdf_md,
    });
    const okCount = result.steps.filter((s) => s.ok).length;
    return {
      content: [
        {
          type: 'text',
          text: `构建完成 (${args.target})：${okCount}/${result.steps.length} 步成功`,
        },
      ],
      structuredContent: {
        buildResult: result,
      },
    };
  },
);

/* ==================== 三期闭环：安全读写、立项、登记簿编辑与视觉资产 ==================== */
function assertInsideProject(projectDir: string, targetPath: string): string {
  const root = path.resolve(projectDir);
  const resolvedTarget = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(root, targetPath);
  const rel = path.relative(root, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`拒绝访问项目目录之外的路径: ${targetPath}`);
  }
  return resolvedTarget;
}

async function generateThumbnailsBatch(imagePaths: string[], maxSide: number): Promise<Record<string, { dataUrl?: string; width?: number; height?: number; error?: string }>> {
  if (imagePaths.length === 0) return {};
  const pyCode = [
    'import base64, io, json, os, sys',
    'from PIL import Image',
    'payload = json.loads(sys.stdin.read())',
    'max_side = int(payload["max_side"])',
    'out = {}',
    'for p in payload["paths"]:',
    '    try:',
    '        with Image.open(p) as im:',
    '            w, h = im.size',
    '            fmt = "PNG" if p.lower().endswith(".png") and im.mode in ("RGBA", "LA") else "JPEG"',
    '            if fmt == "JPEG" and im.mode != "RGB":',
    '                im = im.convert("RGB")',
    '            im.thumbnail((max_side, max_side))',
    '            buf = io.BytesIO()',
    '            if fmt == "JPEG":',
    '                im.save(buf, format="JPEG", quality=78, optimize=True)',
    '                mime = "image/jpeg"',
    '            else:',
    '                im.save(buf, format="PNG", optimize=True)',
    '                mime = "image/png"',
    '            b64 = base64.b64encode(buf.getvalue()).decode("ascii")',
    '            out[p] = {"width": w, "height": h, "dataUrl": f"data:{mime};base64,{b64}"}',
    '    except Exception as e:',
    '        out[p] = {"error": str(e)}',
    'print(json.dumps(out, ensure_ascii=False))',
  ].join('\n');

  const res = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn('python', ['-c', pyCode], {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', (err) => resolve({ code: 1, stdout: '', stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.write(JSON.stringify({ paths: imagePaths, max_side: maxSide }));
    child.stdin.end();
  });

  if (res.code === 0 && res.stdout.trim()) {
    try {
      return JSON.parse(res.stdout) as Record<string, { dataUrl?: string; width?: number; height?: number; error?: string }>;
    } catch {
      return {};
    }
  }
  return {};
}

async function listDirInfo(targetDir?: string) {
  const drives: string[] = [];
  if (process.platform === 'win32') {
    for (const letter of 'CDEFGHIJKL'.split('')) {
      const dp = `${letter}:\\`;
      if (await isDir(dp)) drives.push(dp);
    }
  } else {
    drives.push('/');
  }

  const fallback = process.cwd();
  const current = targetDir?.trim() ? path.resolve(targetDir.trim()) : fallback;
  const validCurrent = (await isDir(current)) ? current : fallback;
  const parent = path.dirname(validCurrent);
  const parentDir = parent !== validCurrent ? parent : null;

  const subdirs: Array<{ name: string; path: string; isBook: boolean }> = [];
  try {
    const entries = await fs.readdir(validCurrent, { withFileTypes: true });
    for (const ent of entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === '$RECYCLE.BIN' || ent.name === 'System Volume Information') continue;
      const full = path.join(validCurrent, ent.name);
      subdirs.push({
        name: ent.name,
        path: full,
        isBook: await isBookProjectDir(full),
      });
    }
  } catch {
    // 忽略无权限目录
  }

  return {
    currentDir: validCurrent,
    parentDir,
    drives,
    subdirs: subdirs.slice(0, 80),
  };
}

server.registerTool(
  'browse_dirs',
  {
    title: '浏览本地子目录',
    description: '仅供 UI 调用：列举盘符或指定目录下的直属子文件夹，用于选择新书存放目录',
    inputSchema: {
      target_dir: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ target_dir }) => {
    const info = await listDirInfo(target_dir);
    return {
      content: [{ type: 'text', text: `当前目录 ${info.currentDir}，含 ${info.subdirs.length} 个子文件夹` }],
      structuredContent: info,
    };
  },
);

server.registerTool(
  'create_dir',
  {
    title: '新建本地文件夹',
    description: '仅供 UI 调用：在指定父目录下创建新文件夹并返回最新目录列表',
    inputSchema: {
      parent_dir: z.string().min(1),
      folder_name: z.string().min(1),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ parent_dir, folder_name }) => {
    const cleanName = folder_name.trim();
    if (!cleanName || /[\\/:*?"<>|]/.test(cleanName) || cleanName === '.' || cleanName === '..') {
      throw new Error(`文件夹名称不合法: ${folder_name}`);
    }
    const parentResolved = path.resolve(parent_dir);
    if (!(await isDir(parentResolved))) {
      throw new Error(`父目录不存在: ${parentResolved}`);
    }
    const targetPath = path.join(parentResolved, cleanName);
    await fs.mkdir(targetPath, { recursive: true });
    const info = await listDirInfo(targetPath);
    return {
      content: [{ type: 'text', text: `已新建文件夹 ${targetPath}` }],
      structuredContent: {
        createdDir: targetPath,
        ...info,
      },
    };
  },
);

server.registerTool(
  'init_book_project',
  {
    title: '初始化新书项目骨架',
    description: '仅供 UI 调用：在工作台内创建新书目录、STATUS.md、立项草稿与初始词表',
    inputSchema: {
      project_dir: z.string().min(1),
      version: z.enum(['v1', 'v2']).default('v2'),
      brief: z.string().min(1),
      title: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const resolved = path.resolve(args.project_dir);
    if (await exists(path.join(resolved, 'STATUS.md')) || await exists(path.join(resolved, 'drafts'))) {
      throw new Error(`目标目录已包含书籍项目文件（STATUS.md 或 drafts/），请换一个目录名：${resolved}`);
    }

    await fs.mkdir(path.join(resolved, 'drafts', 'figs'), { recursive: true });
    await fs.mkdir(path.join(resolved, 'briefs'), { recursive: true });

    const briefClean = args.brief.trim();
    const inferredTitle =
      args.title?.trim() ||
      briefClean.split(/[。！？\n]/)[0].trim().slice(0, 24) ||
      path.basename(resolved);

    const today = new Date().toISOString().slice(0, 10);
    const statusMd = [
      `# 项目状态（STATUS.md）`,
      ``,
      `- 项目：${inferredTitle}`,
      `- 当前阶段：Stage 0 选题立项（${args.version.toUpperCase()}）`,
      `- 最后更新：${today} 在创作工坊初始化项目骨架`,
      `- 已完成章节：暂无`,
      `- 待返工事项：无`,
      `- 阻塞问题：无`,
      `- 待用户确认事项：Stage 0《选题立项书》待生成与确认`,
      `- 下一步：根据用户核心设定完成读者画像、选题三问自检、3–5 本对标书拆解并输出 topic-brief.md`,
      `- 备注：版本锁定 ${args.version.toUpperCase()}`,
      ``,
    ].join('\n');

    const topicMd = [
      `# 选题立项原始设定（Stage 0）`,
      ``,
      `- 选定版本：${args.version.toUpperCase()}`,
      `- 暂定主题：${inferredTitle}`,
      `- 用户原始需求与核心设定：`,
      ``,
      briefClean,
      ``,
    ].join('\n');

    await fs.writeFile(path.join(resolved, 'STATUS.md'), statusMd, 'utf8');
    await fs.writeFile(path.join(resolved, 'topic-brief.md'), topicMd, 'utf8');
    await fs.writeFile(path.join(resolved, 'sources.txt'), '# 来源登记表（格式：S001 | 事实陈述 | 来源 | 已核实/待核实/无法核实）\n', 'utf8');
    await fs.writeFile(path.join(resolved, 'roster.txt'), '# 人物/案例登记表（格式：名字 | 首次出现章节 | 脱敏状态 | 备注）\n', 'utf8');
    await fs.writeFile(path.join(resolved, 'terms.txt'), '# 术语口径表（格式：标准词=别名1,别名2）\n', 'utf8');
    await fs.writeFile(path.join(resolved, 'banned.txt'), '# 禁用词表（每行一个，re: 开头为正则）\n', 'utf8');

    await saveRecentProject(resolved, args.version);
    const overview = await buildProjectOverview(resolved);
    return {
      content: [{ type: 'text', text: `已初始化新书项目《${inferredTitle}》(${resolved})` }],
      structuredContent: { activeProject: overview },
    };
  },
);

server.registerTool(
  'read_project_file',
  {
    title: '读取项目文本文件',
    description: '仅供 UI 调用：读取当前书籍项目内指定文本文件用于内嵌预览或编辑',
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_path }) => {
    const resolvedRoot = path.resolve(project_dir);
    const target = assertInsideProject(resolvedRoot, file_path);
    const fileExists = await exists(target);
    let content = '';
    if (fileExists) {
      const st = await fs.stat(target);
      if (st.size > 1024 * 1024) {
        throw new Error(`文件超过 1 MB，请在外部编辑器中打开：${target}`);
      }
      content = await fs.readFile(target, 'utf8');
    }
    return {
      content: [{ type: 'text', text: `已读取 ${path.relative(resolvedRoot, target)}` }],
      structuredContent: {
        filePath: target,
        relPath: path.relative(resolvedRoot, target).replace(/\\/g, '/'),
        exists: fileExists,
        content,
      },
    };
  },
);

server.registerTool(
  'save_project_file',
  {
    title: '保存项目文本文件',
    description: '仅供 UI 调用：把工作台编辑的内容写回当前书籍项目内的文件',
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string(),
      content: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_path, content }) => {
    const resolvedRoot = path.resolve(project_dir);
    const target = assertInsideProject(resolvedRoot, file_path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
    return {
      content: [{ type: 'text', text: `已保存 ${path.relative(resolvedRoot, target)}` }],
      structuredContent: {
        saved: true,
        filePath: target,
        relPath: path.relative(resolvedRoot, target).replace(/\\/g, '/'),
      },
    };
  },
);

server.registerTool(
  'update_registry_entry',
  {
    title: '更新或追加登记簿条目',
    description: '仅供 UI 调用：安全更新或追加 sources.txt / roster.txt 中的单行记录并保留原有注释',
    inputSchema: {
      project_dir: z.string(),
      kind: z.enum(['sources', 'roster']),
      action: z.enum(['update', 'add']),
      line_no: z.number().optional(),
      col1: z.string(),
      col2: z.string(),
      col3: z.string(),
      col4: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, kind, action, line_no, col1, col2, col3, col4 }) => {
    const resolved = path.resolve(project_dir);
    const fileName = kind === 'sources' ? 'sources.txt' : 'roster.txt';
    const target = path.join(resolved, fileName);

    let raw = '';
    if (await exists(target)) {
      raw = await fs.readFile(target, 'utf8');
    } else {
      raw =
        kind === 'sources'
          ? '# 来源登记表（格式：S001 | 事实陈述 | 来源 | 已核实/待核实/无法核实）\n'
          : '# 人物/案例登记表（格式：名字 | 首次出现章节 | 脱敏状态 | 备注）\n';
    }

    const lines = raw.split(/\r?\n/);
    const clean = (s: string) => s.replace(/\|/g, '｜').replace(/\r?\n/g, ' ').trim();

    if (action === 'update') {
      if (!line_no || line_no < 1 || line_no > lines.length) {
        throw new Error(`无效行号: ${line_no}`);
      }
      const newLine = [clean(col1), clean(col2), clean(col3), clean(col4 || '')].join(' | ');
      lines[line_no - 1] = newLine;
    } else {
      let idOrName = clean(col1);
      if (kind === 'sources' && !idOrName) {
        let maxNum = 0;
        for (const l of lines) {
          const m = l.trim().match(/^S(\d+)\s*\|/);
          if (m) maxNum = Math.max(maxNum, Number(m[1]));
        }
        idOrName = `S${String(maxNum + 1).padStart(3, '0')}`;
      }
      const newLine = [idOrName, clean(col2), clean(col3), clean(col4 || (kind === 'sources' ? '待核实' : ''))].join(' | ');
      while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
      lines.push(newLine, '');
    }

    await fs.writeFile(target, lines.join('\n'), 'utf8');
    const registries = await getProjectRegistries(resolved);
    return {
      content: [{ type: 'text', text: `已更新 ${fileName}` }],
      structuredContent: { registries },
    };
  },
);

server.registerTool(
  'get_visual_assets',
  {
    title: '扫描封面与章节插图资产',
    description: '仅供 UI 调用：扫描 drafts/figs 与封面图、解析章图引用关系与双层封面参数',
    inputSchema: {
      project_dir: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);

    const draftsDir = path.join(resolved, 'drafts');
    const figsDir = path.join(draftsDir, 'figs');
    const foundImages: Array<{ path: string; relToDrafts: string; relToRoot: string; name: string; location: 'figs' | 'root'; sizeBytes: number }> = [];

    if (await isDir(figsDir)) {
      const files = (await fs.readdir(figsDir)).sort();
      for (const f of files) {
        if (!/\.(png|jpe?g|webp|svg)$/i.test(f)) continue;
        const fp = path.join(figsDir, f);
        const st = await fs.stat(fp).catch(() => null);
        if (!st || !st.isFile()) continue;
        foundImages.push({
          path: fp,
          relToDrafts: `figs/${f}`,
          relToRoot: `drafts/figs/${f}`,
          name: f,
          location: 'figs',
          sizeBytes: st.size,
        });
      }
    }

    const rootEntries = await fs.readdir(resolved).catch(() => [] as string[]);
    for (const f of rootEntries.sort()) {
      if (!/\.(png|jpe?g|webp|svg)$/i.test(f)) continue;
      const fp = path.join(resolved, f);
      const st = await fs.stat(fp).catch(() => null);
      if (!st || !st.isFile()) continue;
      foundImages.push({
        path: fp,
        relToDrafts: f,
        relToRoot: f,
        name: f,
        location: 'root',
        sizeBytes: st.size,
      });
    }

    // 解析 drafts/ 中每章引用的图片
    const chapterCoverage: Array<{
      file: string;
      path: string;
      title: string;
      refs: Array<{ alt: string; src: string; exists: boolean }>;
    }> = [];
    const usedByMap = new Map<string, string[]>();
    const missingRefs: Array<{ chapter: string; alt: string; src: string }> = [];

    if (await isDir(draftsDir)) {
      const chFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort();
      for (const cf of chFiles) {
        const fp = path.join(draftsDir, cf);
        const content = await fs.readFile(fp, 'utf8').catch(() => '');
        const title = extractFirstHeading(content, cf.replace(/\.(md|txt)$/i, ''));
        const refs: Array<{ alt: string; src: string; exists: boolean }> = [];
        const imgRe = /!\[(.*?)\]\((.*?)\)/g;
        let m: RegExpExecArray | null;
        while ((m = imgRe.exec(content)) !== null) {
          const alt = m[1].trim();
          const src = m[2].trim();
          const absRef = path.isAbsolute(src) ? path.resolve(src) : path.resolve(draftsDir, src);
          const ok = await exists(absRef);
          refs.push({ alt, src, exists: ok });
          if (ok) {
            const arr = usedByMap.get(absRef) ?? [];
            arr.push(cf);
            usedByMap.set(absRef, arr);
          } else {
            missingRefs.push({ chapter: cf, alt, src });
          }
        }
        chapterCoverage.push({ file: cf, path: fp, title, refs });
      }
    }

    const rasterPaths = foundImages.filter((i) => !i.name.toLowerCase().endsWith('.svg')).map((i) => i.path);
    const thumbs = await generateThumbnailsBatch(rasterPaths, 240);

    const images = foundImages.map((img) => {
      const th = thumbs[img.path];
      return {
        ...img,
        width: th?.width,
        height: th?.height,
        thumbUrl: th?.dataUrl || null,
        usedInChapters: usedByMap.get(path.resolve(img.path)) ?? [],
      };
    });

    const bookSourcePath = path.join(resolved, 'book_source.md');
    const frontMeta = (await exists(bookSourcePath))
      ? parseBookSourceFrontMatter(await fs.readFile(bookSourcePath, 'utf8'))
      : {};
    const statusPath = path.join(resolved, 'STATUS.md');
    const statusParsed = (await exists(statusPath))
      ? parseStatusMarkdown(await fs.readFile(statusPath, 'utf8'))
      : {};

    return {
      content: [{ type: 'text', text: `已扫描视觉资产：${images.length} 张图片，${chapterCoverage.length} 章节` }],
      structuredContent: {
        visuals: {
          projectDir: resolved,
          images,
          chapterCoverage,
          missingRefs,
          coverMeta: {
            hasBookSource: await exists(bookSourcePath),
            title: (frontMeta.title || statusParsed.project || path.basename(resolved)).replace(/^[《「]|[》」]$/g, '').trim(),
            subtitle: frontMeta.subtitle || '',
            author: frontMeta.author || '',
            cover: frontMeta.cover || '',
            coverArt: frontMeta.cover_art || '',
            coverAccent: frontMeta.cover_accent || '',
            sellingPoints: frontMeta.selling_points || '',
            coverLayout: frontMeta.cover_layout || 'editorial',
          },
        },
      },
    };
  },
);

server.registerTool(
  'get_image_preview',
  {
    title: '获取单张图片高清预览',
    description: '仅供 UI 调用：压缩返回单张封面或插图的清晰预览 Data URI',
    inputSchema: {
      project_dir: z.string(),
      image_path: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, image_path }) => {
    const target = assertInsideProject(project_dir, image_path);
    if (!(await exists(target))) throw new Error(`图片不存在: ${target}`);
    const st = await fs.stat(target);
    if (target.toLowerCase().endsWith('.svg')) {
      const svgText = await fs.readFile(target, 'utf8');
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svgText, 'utf8').toString('base64')}`;
      return {
        content: [{ type: 'text', text: '已生成 SVG 预览' }],
        structuredContent: { imagePath: target, sizeBytes: st.size, dataUrl },
      };
    }
    const res = await generateThumbnailsBatch([target], 960);
    const item = res[target];
    return {
      content: [{ type: 'text', text: '已生成图片预览' }],
      structuredContent: {
        imagePath: target,
        sizeBytes: st.size,
        width: item?.width,
        height: item?.height,
        dataUrl: item?.dataUrl || null,
        error: item?.error,
      },
    };
  },
);

server.registerTool(
  'insert_figure_to_chapter',
  {
    title: '将插图写入指定章节',
    description: '仅供 UI 调用：在指定章节文稿末尾追加 ![图注](figs/...) 块',
    inputSchema: {
      project_dir: z.string(),
      chapter_path: z.string(),
      image_rel_path: z.string(),
      caption: z.string().min(1),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, chapter_path, image_rel_path, caption }) => {
    const targetChapter = assertInsideProject(project_dir, chapter_path);
    if (!(await exists(targetChapter))) throw new Error(`章节文件不存在: ${targetChapter}`);
    const content = await fs.readFile(targetChapter, 'utf8');
    const cleanCaption = caption.replace(/[\[\]\r\n]/g, ' ').trim();
    const cleanSrc = image_rel_path.replace(/\\/g, '/').trim();
    if (content.includes(`(${cleanSrc})`)) {
      throw new Error(`该章节已引用图片 ${cleanSrc}，未重复插入。`);
    }
    const snippet = `\n\n![${cleanCaption}](${cleanSrc})\n`;
    await fs.writeFile(targetChapter, content.replace(/\s*$/, '') + snippet, 'utf8');
    return {
      content: [{ type: 'text', text: `已将 ![${cleanCaption}](${cleanSrc}) 写入 ${path.basename(targetChapter)}` }],
      structuredContent: { inserted: true },
    };
  },
);

server.registerTool(
  'update_cover_metadata',
  {
    title: '保存双层封面参数至 book_source.md',
    description: '仅供 UI 调用：更新 book_source.md 顶部 YAML Front Matter 的封面与卖点参数',
    inputSchema: {
      project_dir: z.string(),
      cover: z.string().optional(),
      cover_art: z.string().optional(),
      cover_accent: z.string().optional(),
      selling_points: z.string().optional(),
      cover_layout: z.enum(['editorial', 'fullbleed']).optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, cover, cover_art, cover_accent, selling_points, cover_layout }) => {
    const resolved = path.resolve(project_dir);
    const bookSourcePath = path.join(resolved, 'book_source.md');
    if (!(await exists(bookSourcePath))) {
      throw new Error('当前项目尚未生成 book_source.md，请先在 Stage 6 生成排版源 Markdown 后再写入，或直接在交付中心传参构建。');
    }

    const raw = await fs.readFile(bookSourcePath, 'utf8');
    const fmMatch = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
    if (!fmMatch) {
      throw new Error('book_source.md 缺少 YAML Front Matter (--- ... ---)，无法自动更新封面字段。');
    }

    const updates: Array<[string, string | undefined]> = [
      ['cover', cover?.trim()],
      ['cover_art', cover_art?.trim()],
      ['cover_accent', cover_accent?.trim()],
      ['selling_points', selling_points?.trim()],
      ['cover_layout', cover_layout?.trim()],
    ];

    const lines = fmMatch[2].split(/\r?\n/);
    for (const [key, val] of updates) {
      const idx = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l));
      if (val) {
        const lineText = `${key}: ${JSON.stringify(val)}`;
        if (idx >= 0) lines[idx] = lineText;
        else lines.push(lineText);
      } else if (idx >= 0) {
        lines.splice(idx, 1);
      }
    }

    const nextContent = fmMatch[1] + lines.join('\n') + fmMatch[3] + raw.slice(fmMatch[0].length);
    await fs.writeFile(bookSourcePath, nextContent, 'utf8');
    return {
      content: [{ type: 'text', text: '已保存双层封面参数至 book_source.md' }],
      structuredContent: { saved: true },
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Fatal error in bestseller-book studio server:', err);
  process.exit(1);
});
