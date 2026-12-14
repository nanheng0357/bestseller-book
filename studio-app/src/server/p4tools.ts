import fs from 'node:fs/promises';
import path from 'node:path';
import { PLUGIN_ROOT } from './context.js';
import {
  compareChapterNames,
  countEffectiveChars,
  extractFirstHeading,
  loadBookMeta,
  saveBookMeta,
} from './metadata.js';
import { parseSourcesFile } from './scanner.js';
import type {
  ClaimEntry,
  ProjectAuditResult,
  ReviewChecklistState,
  TextSearchMatch,
  VisualTheme,
} from './types.js';
import { assertInsideProject, exists, isDir, runPythonScript } from './utils.js';

const CITE_INLINE_RE = /【(S(?:-new-\d+|\d+))】/g;
const CITE_STRIP_RE = /【S(?:-new-\d+|\d+)】/g;

/* ==================== Module F2: 合并纯文稿导出 & 试读样章 ==================== */

export async function exportMergedMarkdown(params: {
  projectDir: string;
  filePrefix?: string;
  stripCites?: boolean;
}) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  if (!(await isDir(draftsDir))) {
    throw new Error(`未找到 drafts/ 目录: ${draftsDir}`);
  }
  const meta = await loadBookMeta(resolved);
  const title = (meta.title || path.basename(resolved)).trim();
  const safePrefix = (params.filePrefix || title || 'book').replace(/[\\/:*?"<>|]/g, '').trim() || 'book';
  const files = (await fs.readdir(draftsDir))
    .filter((f) => /\.(md|txt)$/i.test(f))
    .sort(compareChapterNames);
  if (files.length === 0) {
    throw new Error('drafts/ 目录暂无可合并的文稿文件');
  }

  const parts: string[] = [
    `# 《${title}》${meta.subtitle ? `：${meta.subtitle}` : ''}`,
    meta.author ? `> 作者：${meta.author}` : '',
    '',
    '---',
    '',
  ].filter((x, i) => i !== 1 || Boolean(x));

  let totalChars = 0;
  for (const fn of files) {
    let raw = await fs.readFile(path.join(draftsDir, fn), 'utf8');
    if (params.stripCites !== false) {
      raw = raw.replace(CITE_STRIP_RE, '');
    }
    raw = raw.trim();
    if (!raw) continue;
    totalChars += countEffectiveChars(raw);
    parts.push(raw, '', '---', '');
  }

  const outFile = `${safePrefix}-全文合稿.md`;
  const outPath = assertInsideProject(resolved, outFile);
  await fs.writeFile(outPath, parts.join('\n'), 'utf8');
  const st = await fs.stat(outPath);

  return {
    ok: true,
    fileName: outFile,
    path: outPath,
    chapterCount: files.length,
    charCount: totalChars,
    sizeBytes: st.size,
  };
}

export async function exportSampleBundle(params: {
  projectDir: string;
  version: 'v1' | 'v2';
  title: string;
  subtitle?: string;
  author?: string;
  filePrefix?: string;
  visualTheme?: VisualTheme;
  sampleChapters?: number;
  stripCites?: boolean;
}) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  if (!(await isDir(draftsDir))) {
    throw new Error(`未找到 drafts/ 目录: ${draftsDir}`);
  }
  const nChaps = Math.max(1, Math.min(10, Math.round(params.sampleChapters || 2)));
  const skillFolder = params.version === 'v1' ? 'local-bestseller-book' : 'local-bestseller-book-v2';
  const skillBinDir = path.join(PLUGIN_ROOT, 'skills', skillFolder, 'bin');

  const meta = await loadBookMeta(resolved);
  const theme: VisualTheme = params.visualTheme || meta.visualTheme || 'copper';
  const htmlPreset = theme === 'copper' ? 'song' : theme;
  const safePrefix = (params.filePrefix || params.title || path.basename(resolved))
    .replace(/[\\/:*?"<>|]/g, '')
    .trim() || 'book';

  const sampleHtmlPath = assertInsideProject(resolved, `${safePrefix}-试读样章(${nChaps}篇).html`);
  const sampleEpubPath = assertInsideProject(resolved, `${safePrefix}-试读样章(${nChaps}篇).epub`);

  const htmlArgs = [
    '--dir',
    'drafts/',
    '--title',
    `${params.title}（试读样章）`,
    '--output',
    sampleHtmlPath,
    '--preset',
    htmlPreset,
    '--sample-chapters',
    String(nChaps),
  ];
  if (params.subtitle) htmlArgs.push('--subtitle', params.subtitle);
  if (params.author) htmlArgs.push('--author', params.author);
  if (params.stripCites !== false) htmlArgs.push('--strip-cites');

  const epubArgs = [
    '--dir',
    'drafts/',
    '--title',
    `${params.title}（试读样章）`,
    '--output',
    sampleEpubPath,
    '--theme',
    theme,
    '--sample-chapters',
    String(nChaps),
  ];
  if (params.subtitle) epubArgs.push('--subtitle', params.subtitle);
  if (params.author) epubArgs.push('--author', params.author);
  if (params.stripCites !== false) epubArgs.push('--strip-cites');

  const htmlRes = await runPythonScript(path.join(skillBinDir, 'make_html.py'), htmlArgs, resolved);
  const epubRes = await runPythonScript(path.join(skillBinDir, 'make_epub.py'), epubArgs, resolved);

  const outputs: Array<{ kind: 'html' | 'epub'; ok: boolean; fileName: string; path: string; sizeBytes?: number; error?: string }> = [];
  outputs.push({
    kind: 'html',
    ok: htmlRes.code === 0,
    fileName: path.basename(sampleHtmlPath),
    path: sampleHtmlPath,
    sizeBytes: (await exists(sampleHtmlPath)) ? (await fs.stat(sampleHtmlPath)).size : undefined,
    error: htmlRes.code === 0 ? undefined : htmlRes.stderr || htmlRes.stdout,
  });
  outputs.push({
    kind: 'epub',
    ok: epubRes.code === 0,
    fileName: path.basename(sampleEpubPath),
    path: sampleEpubPath,
    sizeBytes: (await exists(sampleEpubPath)) ? (await fs.stat(sampleEpubPath)).size : undefined,
    error: epubRes.code === 0 ? undefined : epubRes.stderr || epubRes.stdout,
  });

  return {
    ok: outputs.some((o) => o.ok),
    allOk: outputs.every((o) => o.ok),
    sampleChapters: nChaps,
    outputs,
  };
}

/* ==================== Module G: 审稿清单持久化 & claims.txt 读写 ==================== */

export async function saveReviewChecklist(projectDir: string, checklist: ReviewChecklistState) {
  const resolved = path.resolve(projectDir);
  if (!(await isDir(resolved))) {
    throw new Error(`项目目录不存在: ${resolved}`);
  }
  const clean = Object.fromEntries(Object.entries(checklist).map(([k, v]) => [k, Boolean(v)]));
  await saveBookMeta(resolved, { reviewChecklist: clean });
  return clean;
}

export async function readClaimsAndReports(projectDir: string) {
  const resolved = path.resolve(projectDir);
  const claimsPath = path.join(resolved, 'claims.txt');
  const rootFiles = await fs.readdir(resolved).catch(() => [] as string[]);
  const reviewFile = rootFiles.find((f) => /审稿报告|review[-_ ]?report/i.test(f)) || 'review-report.md';
  const readerFile = rootFiles.find((f) => /试读报告|reader[-_ ]?report/i.test(f)) || 'reader-report.md';
  const reviewPath = path.join(resolved, reviewFile);
  const readerPath = path.join(resolved, readerFile);

  const claims: ClaimEntry[] = [];
  if (await exists(claimsPath)) {
    const raw = await fs.readFile(claimsPath, 'utf8');
    raw.split(/\r?\n/).forEach((ln, idx) => {
      const t = ln.trim();
      if (!t || t.startsWith('#')) return;
      const sep = t.indexOf('|');
      if (sep >= 0) {
        claims.push({
          chapter: t.slice(0, sep).trim(),
          claim: t.slice(sep + 1).trim(),
          lineNo: idx + 1,
        });
      } else {
        claims.push({ chapter: '全书', claim: t, lineNo: idx + 1 });
      }
    });
  }

  return {
    claimsPath,
    claims,
    reviewReport: {
      exists: await exists(reviewPath),
      fileName: reviewFile,
      path: reviewPath,
    },
    readerReport: {
      exists: await exists(readerPath),
      fileName: readerFile,
      path: readerPath,
    },
  };
}

export async function saveClaimsFile(projectDir: string, entries: Array<{ chapter: string; claim: string }>) {
  const resolved = path.resolve(projectDir);
  const claimsPath = assertInsideProject(resolved, 'claims.txt');
  const lines = [
    '# 每章核心论点清单（格式：第X章 | 一句话核心论点）',
    ...entries
      .filter((e) => e.claim.trim())
      .map((e) => `${(e.chapter || '全书').trim()} | ${e.claim.trim()}`),
    '',
  ];
  await fs.writeFile(claimsPath, lines.join('\n'), 'utf8');
  return readClaimsAndReports(resolved);
}

/* ==================== Module H: 引用来源双向交叉体检 & 结构密度 ==================== */

export async function auditProjectHealth(projectDir: string): Promise<ProjectAuditResult> {
  const resolved = path.resolve(projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  const sources = await parseSourcesFile(path.join(resolved, 'sources.txt'));
  const sourceMap = new Map(sources.map((s) => [s.id.trim(), s]));
  const usedSourceIds = new Set<string>();

  const orphanCitations: ProjectAuditResult['orphanCitations'] = [];
  const pendingOccurrences: ProjectAuditResult['pendingOccurrences'] = [];
  const chapterStructures: ProjectAuditResult['chapterStructures'] = [];

  if (await isDir(draftsDir)) {
    const files = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (const file of files) {
      const content = await fs.readFile(path.join(draftsDir, file), 'utf8');
      const lines = content.split(/\r?\n/);
      const stem = file.replace(/\.(md|txt)$/i, '');
      const title = extractFirstHeading(content, stem);
      const chars = countEffectiveChars(content);

      let h2Count = 0;
      let quoteCount = 0;
      let warnCount = 0;
      let tableCount = 0;
      let figureCount = 0;
      let citeCount = 0;
      let inQuote = false;
      let inWarn = false;
      let inTable = false;

      for (let li = 0; li < lines.length; li++) {
        const rawLine = lines[li];
        const trimmed = rawLine.trim();

        if (/^##\s+/.test(trimmed)) h2Count++;
        if (/^!\[[^\]]*\]\([^)]+\)/.test(trimmed)) figureCount++;

        if (trimmed.startsWith('!>')) {
          if (!inWarn) warnCount++;
          inWarn = true;
          inQuote = false;
          inTable = false;
        } else if (trimmed.startsWith('>')) {
          if (!inQuote) quoteCount++;
          inQuote = true;
          inWarn = false;
          inTable = false;
        } else if (/^\|.*\|/.test(trimmed)) {
          if (!inTable) tableCount++;
          inTable = true;
          inQuote = false;
          inWarn = false;
        } else {
          inQuote = false;
          inWarn = false;
          inTable = false;
        }

        CITE_INLINE_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = CITE_INLINE_RE.exec(rawLine)) !== null) {
          citeCount++;
          const citeId = m[1];
          const src = sourceMap.get(citeId);
          if (!src) {
            if (orphanCitations.length < 100) {
              orphanCitations.push({
                citeId,
                file,
                lineNo: li + 1,
                snippet: trimmed.slice(0, 80),
              });
            }
          } else {
            usedSourceIds.add(citeId);
            if (src.status.includes('待核实') && pendingOccurrences.length < 100) {
              pendingOccurrences.push({
                citeId,
                claim: src.claim,
                file,
                lineNo: li + 1,
              });
            }
          }
        }
      }

      const blockTotal = h2Count + quoteCount + warnCount + tableCount + figureCount;
      chapterStructures.push({
        file,
        title,
        chars,
        h2Count,
        quoteCount,
        warnCount,
        tableCount,
        figureCount,
        citeCount,
        plainStretchAlert: chars >= 1500 && blockTotal === 0,
      });
    }
  }

  const unusedSources = sources
    .filter((s) => !usedSourceIds.has(s.id.trim()))
    .map((s) => ({ id: s.id, claim: s.claim, status: s.status }));

  const claimsMeta = await readClaimsAndReports(resolved);

  return {
    orphanCitations,
    unusedSources,
    pendingOccurrences,
    chapterStructures,
    claimsCount: claimsMeta.claims.length,
    hasReviewReport: claimsMeta.reviewReport.exists,
    hasReaderReport: claimsMeta.readerReport.exists,
  };
}

/* ==================== Module I: 章节脚手架创建与安全重命名 ==================== */

function sanitizeChapterFileName(raw: string): string {
  const cleaned = path.basename(raw.trim()).replace(/[\\/:*?"<>|]/g, '-');
  if (!cleaned) throw new Error('章节文件名不能为空');
  return /\.(md|txt)$/i.test(cleaned) ? cleaned : `${cleaned}.md`;
}

export async function createChapterScaffold(params: {
  projectDir: string;
  items: Array<{ fileName?: string; title: string; targetChars?: number; createBrief?: boolean }>;
}) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  const briefsDir = path.join(resolved, 'briefs');
  await fs.mkdir(draftsDir, { recursive: true });

  const existing = (await fs.readdir(draftsDir).catch(() => [] as string[])).filter((f) => /\.(md|txt)$/i.test(f));
  let maxSeq = 0;
  for (const fn of existing) {
    const m = fn.match(/^(\d{1,3})[-_.]/);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }

  const createdFiles: string[] = [];
  const skippedFiles: string[] = [];

  for (const item of params.items) {
    const title = item.title.trim();
    if (!title) continue;

    let fileName: string;
    if (item.fileName && item.fileName.trim()) {
      fileName = sanitizeChapterFileName(item.fileName);
    } else {
      maxSeq++;
      const seqStr = String(maxSeq).padStart(2, '0');
      const slugTitle = title.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || `chapter-${seqStr}`;
      fileName = `${seqStr}-${slugTitle}.md`;
    }

    const draftPath = assertInsideProject(resolved, path.join('drafts', fileName));
    if (await exists(draftPath)) {
      skippedFiles.push(`drafts/${fileName}`);
      continue;
    }

    const heading = /^第\s*\d+\s*[章讲]|^(?:序言?|前言|后记|结语)/.test(title) ? title : title;
    const draftBody = [
      `# ${heading}`,
      '',
      '<!-- 开篇钩子：用真实痛点场景、反常识事实或具体问题切入（300 字内） -->',
      '',
      '## 第一节 核心问题拆解',
      '',
      '待撰写正文内容。',
      '',
      '## 第二节 可落地的方法与行动清单',
      '',
      '> 示例：此处填写真实案例或实操步骤。',
      '',
    ].join('\n');

    await fs.writeFile(draftPath, draftBody, 'utf8');
    createdFiles.push(`drafts/${fileName}`);

    if (item.createBrief) {
      await fs.mkdir(briefsDir, { recursive: true });
      const briefPath = assertInsideProject(resolved, path.join('briefs', fileName));
      if (!(await exists(briefPath))) {
        const briefBody = [
          `# 写作简报 · ${heading}`,
          '',
          `- 本章一句话主旨：待补充`,
          `- 目标篇幅：约 ${item.targetChars || 5000} 字`,
          `- 开篇钩子设想：待补充`,
          `- 核心论点（3–5 条）：`,
          `  1. `,
          `  2. `,
          `- 待引用来源与真实案例编号：待关联 sources.txt / roster.txt`,
          '',
        ].join('\n');
        await fs.writeFile(briefPath, briefBody, 'utf8');
        createdFiles.push(`briefs/${fileName}`);
      }
    }
  }

  return { createdFiles, skippedFiles };
}

export async function renameChapterFile(params: {
  projectDir: string;
  oldFileName: string;
  newFileName: string;
}) {
  const resolved = path.resolve(params.projectDir);
  const oldBase = sanitizeChapterFileName(params.oldFileName);
  const newBase = sanitizeChapterFileName(params.newFileName);
  if (oldBase === newBase) {
    return { renamed: false, oldFileName: oldBase, newFileName: newBase };
  }

  const oldPath = assertInsideProject(resolved, path.join('drafts', oldBase));
  const newPath = assertInsideProject(resolved, path.join('drafts', newBase));
  if (!(await exists(oldPath))) {
    throw new Error(`找不到原章节文件: drafts/${oldBase}`);
  }
  if (await exists(newPath)) {
    throw new Error(`目标文件名已存在: drafts/${newBase}`);
  }

  await fs.rename(oldPath, newPath);

  // 同步重命名同名简报（如存在且目标名未冲突）
  const oldBrief = path.join(resolved, 'briefs', oldBase);
  const newBrief = path.join(resolved, 'briefs', newBase);
  if ((await exists(oldBrief)) && !(await exists(newBrief))) {
    await fs.rename(oldBrief, newBrief).catch(() => undefined);
  }

  // 同步更新 book-meta.json 中 parts 分编的章节名称
  const meta = await loadBookMeta(resolved);
  if (meta.parts && meta.parts.length > 0) {
    let touched = false;
    const nextParts = meta.parts.map((pt) => ({
      ...pt,
      chapters: pt.chapters.map((ch) => {
        if (ch === oldBase) {
          touched = true;
          return newBase;
        }
        return ch;
      }),
    }));
    if (touched) {
      await saveBookMeta(resolved, { parts: nextParts });
    }
  }

  return { renamed: true, oldFileName: oldBase, newFileName: newBase };
}

/* ==================== Module J: 全文极速检索 & STATUS.md 可视同步 ==================== */

export async function searchProjectText(params: {
  projectDir: string;
  query: string;
  isRegex?: boolean;
  caseSensitive?: boolean;
  scope?: 'all' | 'drafts' | 'briefs' | 'root';
}) {
  const resolved = path.resolve(params.projectDir);
  const q = params.query;
  if (!q.trim()) {
    throw new Error('请输入搜索关键词');
  }
  const flags = params.caseSensitive ? '' : 'i';
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(params.isRegex ? q : escaped, flags);
  if (matcher.test('')) {
    throw new Error('搜索表达式不可匹配空字符串');
  }

  const targets: Array<{ file: string; path: string; scope: TextSearchMatch['scope'] }> = [];
  const wantScope = params.scope || 'all';

  if (wantScope === 'all' || wantScope === 'drafts') {
    const dDir = path.join(resolved, 'drafts');
    if (await isDir(dDir)) {
      const files = (await fs.readdir(dDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
      for (const f of files) targets.push({ file: `drafts/${f}`, path: path.join(dDir, f), scope: 'drafts' });
    }
  }
  if (wantScope === 'all' || wantScope === 'briefs') {
    const bDir = path.join(resolved, 'briefs');
    if (await isDir(bDir)) {
      const files = (await fs.readdir(bDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
      for (const f of files) targets.push({ file: `briefs/${f}`, path: path.join(bDir, f), scope: 'briefs' });
    }
  }
  if (wantScope === 'all' || wantScope === 'root') {
    const rFiles = (await fs.readdir(resolved).catch(() => [] as string[]))
      .filter((f) => /\.(md|txt)$/i.test(f))
      .sort((a, b) => a.localeCompare(b, 'zh-CN'));
    for (const f of rFiles) targets.push({ file: f, path: path.join(resolved, f), scope: 'root' });
  }

  const matches: TextSearchMatch[] = [];
  const MAX_RESULTS = 200;
  for (const t of targets) {
    const raw = await fs.readFile(t.path, 'utf8').catch(() => '');
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (matcher.test(lines[i])) {
        matches.push({
          file: t.file,
          path: t.path,
          lineNo: i + 1,
          lineText: lines[i].trim().slice(0, 140),
          scope: t.scope,
        });
        if (matches.length >= MAX_RESULTS) break;
      }
    }
    if (matches.length >= MAX_RESULTS) break;
  }

  return {
    totalMatches: matches.length,
    truncated: matches.length >= MAX_RESULTS,
    matches,
  };
}

export async function updateProjectStatus(params: {
  projectDir: string;
  stage?: string;
  completedChapters?: string;
  nextSteps?: string;
  blockers?: string;
  notes?: string;
}) {
  const resolved = path.resolve(params.projectDir);
  const statusPath = assertInsideProject(resolved, 'STATUS.md');
  const today = new Date().toISOString().slice(0, 10);

  let raw = '';
  if (await exists(statusPath)) {
    raw = await fs.readFile(statusPath, 'utf8');
  } else {
    const meta = await loadBookMeta(resolved);
    raw = `# 项目状态：${meta.title || path.basename(resolved)}\n\n- 项目：${meta.title || path.basename(resolved)}\n`;
  }

  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);

  const upsertLine = (label: string, value: string | undefined) => {
    if (value === undefined) return;
    const clean = value.trim();
    const re = new RegExp(`^[-*]\\s*${label}[：:]`);
    const idx = lines.findIndex((l) => re.test(l.trim()));
    const text = `- ${label}：${clean || '暂无'}`;
    if (idx >= 0) {
      lines[idx] = text;
    } else {
      lines.push(text);
    }
  };

  upsertLine('当前阶段', params.stage);
  upsertLine('最后更新', today);
  upsertLine('已完成章节', params.completedChapters);
  upsertLine('阻塞问题', params.blockers);
  upsertLine('下一步', params.nextSteps);
  upsertLine('备注', params.notes);

  await fs.writeFile(statusPath, lines.join(eol), 'utf8');
  return { ok: true, updatedAt: today, path: statusPath };
}

const STAGE_TRANSITIONS: Record<string, { toStage: string; stageLabel: string; nextSteps: string }> = {
  '0': {
    toStage: '1',
    stageLabel: 'Stage 1 书名命名',
    nextSteps: '生成 3–5 个备选书名并在豆瓣/京东查重，拍板确定正式主副标题',
  },
  '1': {
    toStage: '2',
    stageLabel: 'Stage 2 目录大纲',
    nextSteps: '设计全书编/章结构与每章核心主旨，输出 outline.md 与 framework.md',
  },
  '2': {
    toStage: '3',
    stageLabel: 'Stage 3 样章试写',
    nextSteps: '试写第 1 章与另选 1 章样章，建立 style-card.md 与全书词表',
  },
  '3': {
    toStage: '3.5',
    stageLabel: 'Stage 3.5 章节简报',
    nextSteps: '为全书各章生成一页施工简报（钩子、论点、案例与去AI动作）并冻结',
  },
  '3.5': {
    toStage: '4',
    stageLabel: 'Stage 4 全稿写作',
    nextSteps: '按冻结简报写作全书各章至 drafts/，同步登记 sources.txt 与 roster.txt',
  },
  '4': {
    toStage: '5',
    stageLabel: 'Stage 5 审稿质检',
    nextSteps: '运行 check.py 清零 ERROR，完成引文核对与 31 点去 AI 味终稿润色',
  },
  '5': {
    toStage: '6',
    stageLabel: 'Stage 6 排版交付',
    nextSteps: '确认精装封面与章节配图，完成 DOCX/EPUB/HTML/铜金 PDF 五件套交付',
  },
  '6': {
    toStage: '6',
    stageLabel: 'Stage 6 排版交付',
    nextSteps: '已处于最终交付阶段，完成全套检查与 ZIP 归档即可交付',
  },
};

export async function advanceStageGate(params: {
  projectDir: string;
  currentStageId?: string;
}): Promise<{
  ok: boolean;
  fromStage: string;
  toStage: string;
  stageLabel: string;
  alreadyFinal: boolean;
  updatedAt: string;
  path: string;
}> {
  const fromStage = (params.currentStageId && STAGE_TRANSITIONS[params.currentStageId]) ? params.currentStageId : '0';
  const next = STAGE_TRANSITIONS[fromStage];
  const alreadyFinal = fromStage === '6';
  const res = await updateProjectStatus({
    projectDir: params.projectDir,
    stage: next.stageLabel,
    nextSteps: next.nextSteps,
  });
  return {
    ok: res.ok,
    fromStage,
    toStage: next.toStage,
    stageLabel: next.stageLabel,
    alreadyFinal,
    updatedAt: res.updatedAt,
    path: res.path,
  };
}
