import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadRecentState } from './context.js';
import {
  compareChapterNames,
  countEffectiveChars,
  extractFirstHeading,
  getChapterSemanticKey,
  getChapterShortLabel,
  inferLockedVersion,
  inferStageId,
  loadBookMeta,
  parseBookSourceFrontMatter,
  parseNamingCandidates,
  parseStatusMarkdown,
  sortToneReportFiles,
} from './metadata.js';
import type {
  BannedEntry,
  DeliverableFileInfo,
  DiscoveredProject,
  OutlineChapterPlan,
  OutlineComparisonResult,
  RequiredEntry,
  RosterEntry,
  SourceEntry,
  TermEntry,
} from './types.js';
import { checkRuntimeEnvironment, exists, isBookProjectDir, isDir } from './utils.js';

export async function scanProjects(extraRoots: string[] = []): Promise<DiscoveredProject[]> {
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

export async function countWordlistEntries(filePath: string): Promise<{ exists: boolean; count: number }> {
  if (!(await exists(filePath))) return { exists: false, count: 0 };
  const content = await fs.readFile(filePath, 'utf8');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  return { exists: true, count: lines.length };
}

export async function summarizeSources(filePath: string) {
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

export async function summarizeRoster(filePath: string) {
  if (!(await exists(filePath))) {
    return { exists: false, total: 0, publicCase: 0, masked: 0, fictional: 0, pending: 0 };
  }
  const content = await fs.readFile(filePath, 'utf8');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  let publicCase = 0;
  let masked = 0;
  let fictional = 0;
  let pending = 0;
  for (const line of lines) {
    const parts = line.split('|').map((s) => s.trim());
    const status = parts[2] || '';
    if (status.includes('虚构')) fictional++;
    else if (status.includes('脱敏')) masked++;
    else if (status.includes('公开')) publicCase++;
    else pending++;
  }
  return { exists: true, total: lines.length, publicCase, masked, fictional, pending };
}

function parseTargetCharsHint(text: string): number | undefined {
  const mWan = text.match(/(?:约|目标|预计|篇幅)?\s*(\d+(?:\.\d+)?)\s*(?:-|~|–|至)?\s*(\d+(?:\.\d+)?)?\s*万字/);
  if (mWan) {
    const a = Number(mWan[1]);
    const b = mWan[2] ? Number(mWan[2]) : a;
    return Math.round(((a + b) / 2) * 10000);
  }
  const mK = text.match(/(?:约|目标|预计|篇幅)?\s*(\d+(?:\.\d+)?)\s*[kK]\s*字?/);
  if (mK) {
    return Math.round(Number(mK[1]) * 1000);
  }
  const mZi = text.match(/(?:约|目标|预计|篇幅)?\s*(\d{3,5})\s*(?:-|~|–|至)?\s*(\d{3,5})?\s*字/);
  if (mZi) {
    const a = Number(mZi[1]);
    const b = mZi[2] ? Number(mZi[2]) : a;
    if (a >= 300) return Math.round((a + b) / 2);
  }
  return undefined;
}

function normalizeChapterHeadingKey(s: string): string {
  return s
    .replace(/^#+\s*/, '')
    .replace(/^[第\s]*\d+\s*[章讲课节回][：:\s.-]*/, '')
    .replace(/^(?:序言?|自序|前言|引言|导言|后记|结语|尾声|附录)[：:\s.-]*/, '')
    .replace(/[（(\[【][^）)\]】]*(?:字|万|k)[^）)\]】]*[）)\]】]/gi, '')
    .replace(/[^\p{Script=Han}a-zA-Z0-9]+/gu, '')
    .toLowerCase();
}

function findOutlineFileName(rootFiles: string[]): string | undefined {
  return (
    rootFiles.find((f) => /^(?:outline\.md|目录与大纲\.md|大纲\.md)$/i.test(f)) ||
    rootFiles.find((f) => /大纲|outline/i.test(f) && /\.(md|txt)$/i.test(f))
  );
}

interface ParsedChapterPlan {
  chapterTitle: string;
  targetChars?: number;
  chapterNum?: number;
  isPreface?: boolean;
  isEpilogue?: boolean;
}

function parseOutlineChapterPlan(rawLine: string, nextRawLine?: string): ParsedChapterPlan | null {
  const line = rawLine.trim();
  if (!line || /^#+\s*(?:目录|全书大纲|出版|定位|核心卖点|分部|第[一二三四五六七八九十\d]+编|第[一二三四五六七八九十\d]+部)\b/i.test(line)) {
    return null;
  }
  const clean = line.replace(/^#{1,4}\s+/, '').replace(/^[-*]\s+/, '').trim();
  const isChapterLine =
    /^#{2,4}\s+(?:第\s*\d+\s*[章讲课节]|序言?|自序|前言|引言|后记|结语|尾声|Chapter\s+\d+)/i.test(line)
    || /^(?:第\s*\d+\s*[章讲课节]|Chapter\s+\d+)[：:\s]/i.test(clean)
    || /^(?:序言?|自序|前言|引言|后记|结语|尾声)(?:[：:\s（(]|$)/.test(clean);
  if (!isChapterLine) return null;

  let targetChars = parseTargetCharsHint(clean);
  if (!targetChars && nextRawLine) {
    const nextLine = nextRawLine.trim();
    if (!/^#{1,4}\s+/.test(nextLine)) {
      targetChars = parseTargetCharsHint(nextLine);
    }
  }
  const numMatch = clean.match(/第\s*(\d+)\s*[章讲课节]|Chapter\s+(\d+)/i);
  const chapterNum = numMatch ? Number(numMatch[1] || numMatch[2]) : undefined;
  const isPreface = /^(?:序言?|自序|前言|引言)/.test(clean);
  const isEpilogue = /^(?:后记|结语|尾声)/.test(clean);
  const displayTitle = clean.replace(/[（(\[【]\s*(?:约|目标|预计|篇幅)?\s*\d+[^）)\]】]*字[^）)\]】]*[）)\]】]/g, '').trim();
  if (!displayTitle) return null;
  return { chapterTitle: displayTitle, targetChars, chapterNum, isPreface, isEpilogue };
}

function matchChapterPlanToFile<T extends { file: string; title: string }>(
  plan: ParsedChapterPlan,
  chapters: T[],
  usedFiles: Set<string>,
): T | undefined {
  let matched = chapters.find((c) => {
    if (usedFiles.has(c.file)) return false;
    const sem = getChapterSemanticKey(c.file);
    if (plan.isPreface && sem === 'preface') return true;
    if (plan.isEpilogue && sem === 'epilogue') return true;
    if (plan.chapterNum && sem === `ch:${plan.chapterNum}`) return true;
    return false;
  });

  const planKey = normalizeChapterHeadingKey(plan.chapterTitle);
  if (!matched && planKey.length >= 2) {
    matched = chapters.find((c) => {
      if (usedFiles.has(c.file)) return false;
      const cKey = normalizeChapterHeadingKey(c.title);
      return Boolean(cKey && (cKey.includes(planKey) || planKey.includes(cKey)));
    });
  }

  if (matched) usedFiles.add(matched.file);
  return matched;
}

export async function parseOutlineComparison(
  projectDir: string,
  rootFiles: string[],
  chapters: Array<{ file: string; title: string; chars: number }>,
): Promise<OutlineComparisonResult> {
  const outlineName = findOutlineFileName(rootFiles);
  if (!outlineName) {
    return { hasOutline: false, totalPlanned: 0, matchedCount: 0, missingCount: 0, warningCount: 0, items: [] };
  }
  const outlinePath = path.join(projectDir, outlineName);
  const raw = await fs.readFile(outlinePath, 'utf8').catch(() => '');
  if (!raw.trim()) {
    return { outlinePath, hasOutline: false, totalPlanned: 0, matchedCount: 0, missingCount: 0, warningCount: 0, items: [] };
  }

  const lines = raw.split(/\r?\n/);
  const rawPlans: ParsedChapterPlan[] = [];

  for (let i = 0; i < lines.length; i++) {
    const plan = parseOutlineChapterPlan(lines[i], lines[i + 1]);
    if (plan) rawPlans.push(plan);
  }

  const usedFiles = new Set<string>();
  const items: OutlineChapterPlan[] = rawPlans.map((plan) => {
    const matched = matchChapterPlanToFile(plan, chapters, usedFiles);

    const actualChars = matched ? matched.chars : 0;
    let status: OutlineChapterPlan['status'] = matched ? 'matched' : 'missing';
    let diffRatio: number | undefined;
    if (matched && plan.targetChars && plan.targetChars > 0) {
      diffRatio = Number((actualChars / plan.targetChars).toFixed(2));
      if (diffRatio < 0.7) status = 'under';
      else if (diffRatio > 1.3) status = 'over';
    }

    return {
      chapterTitle: plan.chapterTitle,
      targetChars: plan.targetChars,
      matchedFile: matched?.file,
      matchedTitle: matched?.title,
      actualChars,
      status,
      diffRatio,
    };
  });

  return {
    outlinePath,
    hasOutline: true,
    totalPlanned: items.length,
    matchedCount: items.filter((it) => it.status !== 'missing').length,
    missingCount: items.filter((it) => it.status === 'missing').length,
    warningCount: items.filter((it) => it.status === 'under' || it.status === 'over').length,
    items,
  };
}

export async function buildProjectOverview(projectDir: string) {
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
    hasReviewReport: rootFiles.some((f) => /审稿报告|review[-_ ]?report/i.test(f)),
    hasReaderReport: rootFiles.some((f) => /试读报告|reader[-_ ]?report/i.test(f)),
    hasClaims: rootFiles.includes('claims.txt'),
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
  const briefSemanticMap = new Map<string, { file: string; path: string; title: string }>();
  if (await isDir(briefsDir)) {
    const bFiles = (await fs.readdir(briefsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (const f of bFiles) {
      const fp = path.join(briefsDir, f);
      const txt = await fs.readFile(fp, 'utf8').catch(() => '');
      const key = f.replace(/\.(md|txt)$/i, '');
      const item = {
        file: f,
        path: fp,
        title: extractFirstHeading(txt, key),
      };
      briefMap.set(key, item);
      const semKey = getChapterSemanticKey(f);
      if (semKey && !briefSemanticMap.has(semKey)) {
        briefSemanticMap.set(semKey, item);
      }
    }
  }

  const draftsDir = path.join(resolved, 'drafts');
  const chapters: Array<{
    file: string;
    path: string;
    title: string;
    shortLabel: string;
    chars: number;
    hasTodoMark: boolean;
    imageCount: number;
    briefPath?: string;
    briefFile?: string;
  }> = [];
  let totalChars = 0;

  if (await isDir(draftsDir)) {
    const dFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (let i = 0; i < dFiles.length; i++) {
      const f = dFiles[i];
      const fp = path.join(draftsDir, f);
      const txt = await fs.readFile(fp, 'utf8').catch(() => '');
      const chars = countEffectiveChars(txt);
      totalChars += chars;
      const stem = f.replace(/\.(md|txt)$/i, '');
      const semKey = getChapterSemanticKey(f);
      const matchedBrief = briefMap.get(stem) ?? (semKey ? briefSemanticMap.get(semKey) : undefined);
      const imgMatches = txt.match(/!\[[^\]]*\]\([^)]+\)/g);
      chapters.push({
        file: f,
        path: fp,
        title: extractFirstHeading(txt, stem),
        shortLabel: getChapterShortLabel(f, i),
        chars,
        hasTodoMark: txt.includes('[待核实]'),
        imageCount: imgMatches ? imgMatches.length : 0,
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
  const figSigParts: string[] = [];
  if (await isDir(figsDir)) {
    const figFiles = (await fs.readdir(figsDir)).filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f)).sort();
    figCount = figFiles.length;
    for (const f of figFiles) {
      const st = await fs.stat(path.join(figsDir, f)).catch(() => null);
      if (st) figSigParts.push(`${f}:${st.size}:${Math.round(st.mtimeMs)}`);
    }
  }
  const figsSig = figSigParts.join('|');

  const wordlists = {
    terms: await countWordlistEntries(path.join(resolved, 'terms.txt')),
    banned: await countWordlistEntries(path.join(resolved, 'banned.txt')),
    roster: await countWordlistEntries(path.join(resolved, 'roster.txt')),
    required: await countWordlistEntries(path.join(resolved, 'required.txt')),
    aiFlavor: await countWordlistEntries(path.join(resolved, 'ai_flavor.txt')),
    jargon: await countWordlistEntries(path.join(resolved, 'jargon.txt')),
    sources: await summarizeSources(path.join(resolved, 'sources.txt')),
    rosterSummary: await summarizeRoster(path.join(resolved, 'roster.txt')),
  };

  const currentStageId = inferStageId(statusParsed.stage ?? '', artifacts, chapters.length, briefMap.size);
  const lockedVersion = inferLockedVersion(statusParsed, statusRaw);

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
    before: sortToneReportFiles(await readOptionalJson('tone-before.json')),
    after: sortToneReportFiles(await readOptionalJson('tone-after.json')),
  };

  const deliverables = await collectDeliverables(resolved);

  const findStageFile = (pattern: RegExp) => {
    const match = rootFiles.find((f) => pattern.test(f));
    return match ? path.join(resolved, match) : null;
  };
  const stageBriefFiles = Array.from(briefMap.values())
    .slice(0, 12)
    .map((b) => ({
      label: `简报：${b.title.slice(0, 14)}`,
      path: b.path,
      exists: true,
    }));
  const stageSampleDrafts = chapters.slice(0, 2).map((c) => ({
    label: `样章：${c.shortLabel || c.file}`,
    path: c.path,
    exists: true,
  }));
  const stageDraftLinks = chapters.slice(0, 8).map((c) => ({
    label: `${c.shortLabel ? `${c.shortLabel} ` : ''}${c.title.slice(0, 12)}`,
    path: c.path,
    exists: true,
  }));

  const stageFiles: Record<string, Array<{ label: string; path: string; exists: boolean }>> = {
    '0': [{ label: '选题立项书', path: findStageFile(/选题|立项|topic/i) || path.join(resolved, 'topic-brief.md'), exists: artifacts.hasTopicBrief }],
    '1': [{ label: '书名备选清单', path: findStageFile(/书名|naming|title/i) || path.join(resolved, 'naming-candidates.md'), exists: artifacts.hasTitleList }],
    '2': [
      { label: '目录与大纲', path: findStageFile(/大纲|目录|outline/i) || path.join(resolved, 'outline.md'), exists: artifacts.hasOutline },
      { label: '理论框架说明书', path: path.join(resolved, 'framework.md'), exists: artifacts.hasFramework },
    ],
    '3': [
      { label: '写作规范卡', path: findStageFile(/规范卡|style/i) || path.join(resolved, 'style-card.md'), exists: artifacts.hasStyleCard },
      ...stageSampleDrafts,
    ],
    '3.5': [
      { label: '项目状态 (STATUS.md)', path: statusPath, exists: Boolean(statusRaw) },
      ...stageBriefFiles,
    ],
    '4': [
      { label: '项目状态 (STATUS.md)', path: statusPath, exists: Boolean(statusRaw) },
      ...stageDraftLinks,
    ],
    '5': [
      { label: '审稿报告', path: findStageFile(/审稿报告|review[-_ ]?report/i) || path.join(resolved, 'review-report.md'), exists: artifacts.hasReviewReport },
      { label: '试读报告', path: findStageFile(/试读报告|reader[-_ ]?report/i) || path.join(resolved, 'reader-report.md'), exists: artifacts.hasReaderReport },
      { label: '核心论点清单 (claims.txt)', path: path.join(resolved, 'claims.txt'), exists: artifacts.hasClaims },
    ],
    '6': [
      { label: '交付说明', path: findStageFile(/交付说明|delivery/i) || path.join(resolved, '交付说明.md'), exists: artifacts.hasDeliveryNote },
      { label: 'PDF 排版源 (book_source.md)', path: path.join(resolved, 'book_source.md'), exists: rootFiles.includes('book_source.md') },
    ],
  };

  const bookMeta = await loadBookMeta(resolved);
  const namingCandidates = await parseNamingCandidates(resolved, rootFiles);
  const outlineComparison = await parseOutlineComparison(resolved, rootFiles, chapters);

  return {
    projectDir: resolved,
    projectName: bookMeta.title
      ? bookMeta.subtitle
        ? `《${bookMeta.title}：${bookMeta.subtitle}》`
        : `《${bookMeta.title}》`
      : statusParsed.project || path.basename(resolved),
    currentStageId,
    lockedVersion,
    bookMeta,
    namingCandidates,
    outlineComparison,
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
      briefCoveredChapters: chapters.filter((c) => Boolean(c.briefPath)).length,
      illustratedChapters: chapters.filter((c) => c.imageCount > 0).length,
      totalChars,
      figCount,
      figsSig,
      todoChapters: chapters.filter((c) => c.hasTodoMark).length,
    },
    chapters,
    extraBriefs,
    wordlists,
    toneSnapshots,
    deliverables,
  };
}


export async function parseSourcesFile(filePath: string): Promise<SourceEntry[]> {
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

export async function parseRosterFile(filePath: string): Promise<RosterEntry[]> {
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


export async function parseTermsFile(filePath: string): Promise<TermEntry[]> {
  if (!(await exists(filePath))) return [];
  const content = await fs.readFile(filePath, 'utf8');
  const entries: TermEntry[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    const eq = raw.indexOf('=');
    const standard = (eq >= 0 ? raw.slice(0, eq) : raw).trim();
    const aliases = eq >= 0 ? raw.slice(eq + 1).trim() : '';
    if (standard) {
      entries.push({ standard, aliases, lineNo: i + 1 });
    }
  }
  return entries;
}

export async function parseBannedFile(filePath: string): Promise<BannedEntry[]> {
  if (!(await exists(filePath))) return [];
  const content = await fs.readFile(filePath, 'utf8');
  const entries: BannedEntry[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    const isRegex = raw.startsWith('re:');
    const pattern = (isRegex ? raw.slice(3) : raw).trim();
    if (pattern) {
      entries.push({ pattern, isRegex, lineNo: i + 1 });
    }
  }
  return entries;
}

export async function parseRequiredFile(filePath: string): Promise<RequiredEntry[]> {
  if (!(await exists(filePath))) return [];
  const content = await fs.readFile(filePath, 'utf8');
  const entries: RequiredEntry[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    const parts = raw.split('|');
    let trigger = (parts[0] || '').trim();
    const isRegex = trigger.startsWith('re:');
    if (isRegex) trigger = trigger.slice(3).trim();
    const items = parts.slice(1).join(' | ').trim();
    if (trigger) {
      entries.push({ trigger, isRegex, items, lineNo: i + 1 });
    }
  }
  return entries;
}


export async function collectDeliverables(resolved: string): Promise<DeliverableFileInfo[]> {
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
    await pick('epub', 'EPUB 电子书', (n) => /\.epub$/i.test(n) && !/试读样章/i.test(n)),
    await pick('html', '精装 HTML 电子书', (n) => (/手机精装版.*\.html$/i.test(n) || /\.html$/i.test(n)) && !/试读样章/i.test(n)),
    await pick('pdf_sample', '排版样张 PDF', (n) => n === 'sample_typesetting.pdf' || /样张.*\.pdf$/i.test(n)),
    await pick('pdf', '铜金排版 PDF', (n) => /\.pdf$/i.test(n) && !/样张/i.test(n)),
    await pick('pdf_md', 'PDF 排版源 MD', (n) => n === 'book_source.md' || /稿件\.md$/i.test(n)),
  ];
}

export async function getProjectRegistries(projectDir: string) {
  const resolved = path.resolve(projectDir);
  if (!(await isDir(resolved))) {
    throw new Error(`项目目录不存在: ${resolved}`);
  }

  const sourcesPath = path.join(resolved, 'sources.txt');
  const rosterPath = path.join(resolved, 'roster.txt');
  const termsPath = path.join(resolved, 'terms.txt');
  const bannedPath = path.join(resolved, 'banned.txt');
  const requiredPath = path.join(resolved, 'required.txt');
  const aiFlavorPath = path.join(resolved, 'ai_flavor.txt');
  const jargonPath = path.join(resolved, 'jargon.txt');
  const sources = await parseSourcesFile(sourcesPath);
  const roster = await parseRosterFile(rosterPath);
  const terms = await parseTermsFile(termsPath);
  const banned = await parseBannedFile(bannedPath);
  const required = await parseRequiredFile(requiredPath);
  const aiFlavor = await parseBannedFile(aiFlavorPath);
  const jargon = await parseBannedFile(jargonPath);

  // 为 sources.txt 计算每条信源在 drafts/ 中的引用反向索引
  const draftsDir = path.join(resolved, 'drafts');
  if (sources.length > 0 && (await isDir(draftsDir))) {
    const chFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    const backlinkMap = new Map<string, Map<string, { file: string; path: string; lineNo: number; count: number }>>();
    for (const cf of chFiles) {
      const fp = path.join(draftsDir, cf);
      const txt = await fs.readFile(fp, 'utf8').catch(() => '');
      const lines = txt.split(/\r?\n/);
      for (let idx = 0; idx < lines.length; idx++) {
        const re = /【[Ss](\d+)】/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(lines[idx])) !== null) {
          const sid = `S${String(Number(m[1])).padStart(3, '0')}`;
          let perFile = backlinkMap.get(sid);
          if (!perFile) {
            perFile = new Map();
            backlinkMap.set(sid, perFile);
          }
          const existing = perFile.get(cf);
          if (existing) {
            existing.count += 1;
          } else {
            perFile.set(cf, { file: cf, path: fp, lineNo: idx + 1, count: 1 });
          }
        }
      }
    }
    for (const s of sources) {
      const norm = s.id.trim().match(/(\d+)/);
      const key = norm ? `S${String(Number(norm[1])).padStart(3, '0')}` : s.id.trim();
      const mapForId = backlinkMap.get(key);
      s.citedIn = mapForId ? Array.from(mapForId.values()) : [];
    }
  }

  const statusPath = path.join(resolved, 'STATUS.md');
  const statusParsed = (await exists(statusPath))
    ? parseStatusMarkdown(await fs.readFile(statusPath, 'utf8'))
    : {};

  const bookSourcePath = path.join(resolved, 'book_source.md');
  const frontMeta = (await exists(bookSourcePath))
    ? parseBookSourceFrontMatter(await fs.readFile(bookSourcePath, 'utf8'))
    : {};
  const bookMeta = await loadBookMeta(resolved);

  const rootFiles = await fs.readdir(resolved).catch(() => [] as string[]);
  const coverCandidates: string[] = [];
  const flyleafCandidates: string[] = [];
  const coverRegex = /(?:^|[-_\s])(cover|封面)(?:[-_.\s]|$)/i;
  for (const f of rootFiles) {
    if (/\.(png|jpe?g|webp|gif)$/i.test(f)) {
      const fp = path.join(resolved, f);
      flyleafCandidates.push(fp);
      if (coverRegex.test(f)) coverCandidates.push(fp);
    }
  }
  const figsDir = path.join(resolved, 'drafts', 'figs');
  if (await isDir(figsDir)) {
    const figFiles = await fs.readdir(figsDir).catch(() => [] as string[]);
    for (const f of figFiles) {
      if (/\.(png|jpe?g|webp|gif)$/i.test(f)) {
        const fp = path.join(figsDir, f);
        flyleafCandidates.push(fp);
        if (coverRegex.test(f)) coverCandidates.push(fp);
      }
    }
  }

  const coverWeight = (p: string) => {
    const base = path.basename(p).toLowerCase();
    if (/cover_full|完整封面/.test(base)) return 0;
    return 1;
  };
  coverCandidates.sort((a, b) => coverWeight(a) - coverWeight(b) || a.localeCompare(b));

  const flyleafWeight = (p: string) => {
    const base = path.basename(p).toLowerCase();
    if (/flyleaf|qr|qrcode|brand|guide|二维码|微信|公众号|扉页/.test(base)) return 0;
    if (coverRegex.test(base)) return 2;
    return 1;
  };
  flyleafCandidates.sort((a, b) => flyleafWeight(a) - flyleafWeight(b) || a.localeCompare(b));

  let resolvedFlyleaf = frontMeta.flyleaf_image || bookMeta.flyleafImage || '';
  if (resolvedFlyleaf && !path.isAbsolute(resolvedFlyleaf)) {
    const fromRoot = path.resolve(resolved, resolvedFlyleaf);
    const fromDrafts = path.resolve(resolved, 'drafts', resolvedFlyleaf);
    if (await exists(fromRoot)) resolvedFlyleaf = fromRoot;
    else if (await exists(fromDrafts)) resolvedFlyleaf = fromDrafts;
  }

  const rawTitle = frontMeta.title || bookMeta.title || statusParsed.project || path.basename(resolved);
  const cleanTitle = rawTitle.replace(/^[《「]|[》」]$/g, '').trim();
  const cleanSub = frontMeta.subtitle || bookMeta.subtitle || '';

  const deliveryNotePath = (await exists(path.join(resolved, 'delivery-note.md'))) && !(await exists(path.join(resolved, '交付说明.md')))
    ? path.join(resolved, 'delivery-note.md')
    : path.join(resolved, '交付说明.md');

  const hasBookSource = await exists(bookSourcePath);
  const metaJsonPath = path.join(resolved, 'book-meta.json');
  let bookMetaNewer = false;
  let missingPartLead = false;
  if (hasBookSource) {
    const bsRaw = await fs.readFile(bookSourcePath, 'utf8').catch(() => '');
    const parts = bookMeta.parts ?? [];
    for (const pt of parts) {
      if (!bsRaw.includes(`@part ${pt.title}`)) {
        missingPartLead = true;
        break;
      }
      if (pt.lead && pt.lead.length > 0 && !bsRaw.includes(pt.lead[0].slice(0, 16))) {
        missingPartLead = true;
        break;
      }
    }
    if (await exists(metaJsonPath)) {
      const [bsStat, metaStat] = await Promise.all([
        fs.stat(bookSourcePath).catch(() => null),
        fs.stat(metaJsonPath).catch(() => null),
      ]);
      if (bsStat && metaStat && metaStat.mtimeMs > bsStat.mtimeMs + 1000) {
        bookMetaNewer = true;
      }
    }
  }

  return {
    projectDir: resolved,
    sourcesPath,
    rosterPath,
    termsPath,
    bannedPath,
    requiredPath,
    aiFlavorPath,
    jargonPath,
    sources,
    roster,
    terms,
    banned,
    required,
    aiFlavor,
    jargon,
    envStatus: await checkRuntimeEnvironment(false),
    deliverables: await collectDeliverables(resolved),
    coverCandidates,
    flyleafCandidates,
    deliveryNotePath,
    metaSync: {
      hasBookSource,
      bookMetaNewer,
      missingPartLead,
    },
    defaults: {
      title: cleanTitle,
      subtitle: cleanSub,
      author: frontMeta.author || statusParsed.author || bookMeta.author || '',
      slug: frontMeta.slug || path.basename(resolved),
      themes: frontMeta.themes || '',
      filePrefix: cleanTitle.replace(/[\\/:*?"<>|]/g, '').slice(0, 24) || path.basename(resolved),
      cover: coverCandidates[0] || '',
      flyleafImage: resolvedFlyleaf,
      flyleafCaption: (frontMeta.flyleaf_caption || bookMeta.flyleafCaption || '').replace(/\s*\|\s*/g, '\n'),
      visualTheme: bookMeta.visualTheme || 'copper',
    },
  };
}

function normalizePartHeadingKey(title: string): string {
  return title
    .replace(/^[#*\s]+/, '')
    .replace(/^(?:PART\s*[0-9IVXivx]+|第\s*[一二三四五六七八九十百\d]+\s*[编部篇](?:分)?|[上中下]篇)[：:\s、.—\-]*/i, '')
    .replace(/[^\p{Script=Han}a-zA-Z0-9]+/gu, '')
    .toLowerCase();
}

export async function extractPartsFromOutline(projectDir: string): Promise<{
  hasOutline: boolean;
  outlinePath?: string;
  parts: Array<{ title: string; chapters: string[]; lead?: string[] }>;
  totalParts: number;
  totalPlannedInParts: number;
  matchedChapters: number;
}> {
  const resolved = path.resolve(projectDir);
  const rootFiles = await fs.readdir(resolved).catch(() => []);
  const outlineName = findOutlineFileName(rootFiles);
  if (!outlineName) {
    return { hasOutline: false, parts: [], totalParts: 0, totalPlannedInParts: 0, matchedChapters: 0 };
  }
  const outlinePath = path.join(resolved, outlineName);
  const raw = await fs.readFile(outlinePath, 'utf8').catch(() => '');
  if (!raw.trim()) {
    return { hasOutline: false, outlinePath, parts: [], totalParts: 0, totalPlannedInParts: 0, matchedChapters: 0 };
  }

  const draftsDir = path.join(resolved, 'drafts');
  const chapters: Array<{ file: string; title: string }> = [];
  if (await isDir(draftsDir)) {
    const dFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (const f of dFiles) {
      const txt = await fs.readFile(path.join(draftsDir, f), 'utf8').catch(() => '');
      const stem = f.replace(/\.(md|txt)$/i, '');
      chapters.push({ file: f, title: extractFirstHeading(txt, stem) });
    }
  }

  const lines = raw.split(/\r?\n/);
  const rawParts: Array<{ title: string; planned: ParsedChapterPlan[] }> = [];
  let currentPart: { title: string; planned: ParsedChapterPlan[] } | null = null;
  const partHeaderRe = /^#{1,3}\s+(?:PART\s*[0-9IVXivx]+|第\s*[一二三四五六七八九十百\d]+\s*[编部篇](?:分)?|[上中下]篇)(?:$|[：:\s、.—\-（(])/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (partHeaderRe.test(line)) {
      const cleanTitle = line
        .replace(/^#{1,3}\s+/, '')
        .replace(/\*\*/g, '')
        .replace(/[（(\[【]\s*(?:约|目标|预计|篇幅)?\s*\d+[^）)\]】]*字[^）)\]】]*[）)\]】]/g, '')
        .trim();
      if (cleanTitle) {
        currentPart = { title: cleanTitle, planned: [] };
        rawParts.push(currentPart);
      }
      continue;
    }
    if (currentPart) {
      const plan = parseOutlineChapterPlan(line, lines[i + 1]);
      if (plan) currentPart.planned.push(plan);
    }
  }

  const existingMeta = await loadBookMeta(resolved);
  const existingParts = existingMeta.parts || [];
  const usedFiles = new Set<string>();
  const usedExistingIdx = new Set<number>();
  let matchedChapters = 0;
  let totalPlannedInParts = 0;

  const parts = rawParts.map((rp, pIdx) => {
    totalPlannedInParts += rp.planned.length;
    const chapFiles: string[] = [];
    for (const plan of rp.planned) {
      const matched = matchChapterPlanToFile(plan, chapters, usedFiles);
      if (matched) {
        chapFiles.push(matched.file);
        matchedChapters++;
      }
    }

    const newKey = normalizePartHeadingKey(rp.title);
    let matchedIdx = existingParts.findIndex((ep, idx) => !usedExistingIdx.has(idx) && ep.title.trim() === rp.title.trim());
    if (matchedIdx < 0 && newKey.length >= 2) {
      matchedIdx = existingParts.findIndex((ep, idx) => {
        if (usedExistingIdx.has(idx)) return false;
        const oldKey = normalizePartHeadingKey(ep.title);
        return Boolean(oldKey && (oldKey === newKey || oldKey.includes(newKey) || newKey.includes(oldKey)));
      });
    }
    if (matchedIdx < 0 && existingParts.length === rawParts.length && !usedExistingIdx.has(pIdx)) {
      matchedIdx = pIdx;
    }

    let preservedLead: string[] | undefined;
    if (matchedIdx >= 0) {
      usedExistingIdx.add(matchedIdx);
      const lead = existingParts[matchedIdx]?.lead;
      if (lead && lead.length > 0) preservedLead = [...lead];
    }

    return preservedLead ? { title: rp.title, chapters: chapFiles, lead: preservedLead } : { title: rp.title, chapters: chapFiles };
  });

  return {
    hasOutline: true,
    outlinePath,
    parts,
    totalParts: parts.length,
    totalPlannedInParts,
    matchedChapters,
  };
}

