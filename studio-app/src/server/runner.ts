import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, PLUGIN_ROOT } from './context.js';
import {
  loadBookMeta,
  resolveOrSaveFlyleafImage,
  saveBookMeta,
  sortToneReportFiles,
  syncBookSourceFrontMatter,
} from './metadata.js';
import { collectDeliverables } from './scanner.js';
import type { BuildStepResult, CheckIssue, CheckIssueCategory, VisualTheme } from './types.js';
import { exists, isDir, resolvePythonCommand, runPythonScript } from './utils.js';

export async function buildDeliverable(params: {
  projectDir: string;
  version: 'v1' | 'v2';
  target: 'docx' | 'epub' | 'html' | 'pdf_sample' | 'pdf' | 'all';
  title: string;
  subtitle?: string;
  author?: string;
  slug?: string;
  filePrefix?: string;
  htmlPreset?: 'song' | 'magazine' | 'business' | 'warm';
  visualTheme?: VisualTheme;
  pageSize?: 'a4' | 'b5' | '16k';
  cover?: string;
  flyleafImage?: string;
  flyleafImageBase64?: string;
  flyleafImageName?: string;
  flyleafCaption?: string;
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
  const flyleafPath = await resolveOrSaveFlyleafImage(resolved, {
    imagePath: params.flyleafImage,
    imageBase64: params.flyleafImageBase64,
    imageName: params.flyleafImageName,
  });
  const flyleafCaption = (params.flyleafCaption || '').trim();
  const prevMeta = await loadBookMeta(resolved);
  const presetToVisual = (p?: string): VisualTheme =>
    p === 'business' || p === 'warm' || p === 'magazine' ? p : 'copper';
  const effectiveVisualTheme: VisualTheme =
    params.visualTheme ??
    (params.htmlPreset ? presetToVisual(params.htmlPreset) : undefined) ??
    prevMeta.visualTheme ??
    'copper';
  const effectiveHtmlPreset =
    params.htmlPreset || (effectiveVisualTheme === 'copper' ? 'song' : effectiveVisualTheme);
  await saveBookMeta(resolved, {
    author: params.author ?? prevMeta.author,
    flyleafImage: flyleafPath,
    flyleafCaption,
    visualTheme: effectiveVisualTheme,
  });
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

  const metaJsonPath = path.join(resolved, 'book-meta.json');
  const hasMetaJson = await exists(metaJsonPath);
  const want = (t: string) => params.target === 'all' || params.target === t;

  if (want('docx')) {
    const outDocx = path.join(resolved, `${safePrefix}.docx`);
    const args = ['--dir', 'drafts/', '--title', params.title, '--theme', effectiveVisualTheme, '--output', outDocx];
    if (params.subtitle) args.push('--subtitle', params.subtitle);
    if (params.author) args.push('--author', params.author);
    if (coverPath) args.push('--cover', coverPath);
    if (flyleafPath) {
      args.push('--flyleaf-image', flyleafPath);
      if (flyleafCaption) args.push('--flyleaf-caption', flyleafCaption);
    }
    if (hasMetaJson) args.push('--parts-json', metaJsonPath);
    if (stripFlag) args.push('--strip-cites');
    const docxBuilt = await runStep('生成终稿 DOCX', path.join(skillBinDir, 'make_docx.py'), args, outDocx);
    if (docxBuilt) {
      const verifyArgs = [outDocx, '--drafts', 'drafts/'];
      if (stripFlag) verifyArgs.push('--expect-stripped');
      await runStep('验收终稿 DOCX', path.join(skillBinDir, 'verify_docx.py'), verifyArgs, outDocx);
    }
  }

  if (want('epub')) {
    const outEpub = path.join(resolved, `${safePrefix}.epub`);
    const args = ['--dir', 'drafts/', '--title', params.title, '--theme', effectiveVisualTheme, '--output', outEpub];
    if (params.subtitle) args.push('--subtitle', params.subtitle);
    if (params.author) args.push('--author', params.author);
    if (coverPath) args.push('--cover', coverPath);
    if (flyleafPath) {
      args.push('--flyleaf-image', flyleafPath);
      if (flyleafCaption) args.push('--flyleaf-caption', flyleafCaption);
    }
    if (hasMetaJson) args.push('--parts-json', metaJsonPath);
    if (stripFlag) args.push('--strip-cites');
    const epubBuilt = await runStep('生成 EPUB 电子书', path.join(skillBinDir, 'make_epub.py'), args, outEpub);
    if (epubBuilt) {
      const verifyArgs = [outEpub, '--drafts', 'drafts/'];
      if (stripFlag) verifyArgs.push('--expect-stripped');
      await runStep('验收 EPUB 电子书', path.join(skillBinDir, 'verify_ebooks.py'), verifyArgs, outEpub);
    }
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
      effectiveHtmlPreset,
    ];
    if (params.subtitle) args.push('--subtitle', params.subtitle);
    if (params.author) args.push('--author', params.author);
    if (params.slug) args.push('--slug', params.slug);
    if (flyleafPath) {
      args.push('--brand-image', flyleafPath);
      args.push('--brand-guide', flyleafCaption);
    }
    if (hasMetaJson) args.push('--parts-json', metaJsonPath);
    if (stripFlag) args.push('--strip-cites');
    const htmlBuilt = await runStep('生成精装 HTML 电子书', path.join(skillBinDir, 'make_html.py'), args, outHtml);
    if (htmlBuilt) {
      const verifyArgs = [outHtml, '--drafts', 'drafts/'];
      if (stripFlag) verifyArgs.push('--expect-stripped');
      await runStep('验收精装 HTML 电子书', path.join(skillBinDir, 'verify_ebooks.py'), verifyArgs, outHtml);
    }
  }

  const needPdfSample = params.target === 'pdf_sample';
  const needFullPdf = want('pdf');
  if (needPdfSample || needFullPdf) {
    const pdfMdPath = path.join(resolved, 'book_source.md');
    let mdReady = await exists(pdfMdPath);
    if (!mdReady || params.regenPdfMd) {
      const mdArgs = ['--dir', 'drafts/', '--title', params.title, '--theme', effectiveVisualTheme, '--output', pdfMdPath];
      if (params.subtitle) mdArgs.push('--subtitle', params.subtitle);
      if (params.author) mdArgs.push('--author', params.author);
      if (params.slug) mdArgs.push('--slug', params.slug);
      if (coverPath) mdArgs.push('--cover', coverPath);
      if (flyleafPath) {
        mdArgs.push('--flyleaf-image', flyleafPath);
        if (flyleafCaption) mdArgs.push('--flyleaf-caption', flyleafCaption);
      }
      const metaJsonPathLocal = hasMetaJson ? metaJsonPath : path.join(resolved, 'book-meta.json');
      if (await exists(metaJsonPathLocal)) {
        mdArgs.push('--parts-json', metaJsonPathLocal);
      }
      if (stripFlag) mdArgs.push('--strip-cites');
      mdReady = await runStep('生成 PDF 排版源 Markdown', path.join(skillBinDir, 'make_pdf_md.py'), mdArgs, pdfMdPath);
    } else if (mdReady) {
      await syncBookSourceFrontMatter(resolved, pdfMdPath, {
        title: params.title,
        subtitle: params.subtitle ?? '',
        author: params.author,
        cover: coverPath,
        flyleafImage: flyleafPath,
        flyleafCaption,
        visualTheme: effectiveVisualTheme,
      });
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

export async function runCheckScript(params: {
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

  const bookMeta = await loadBookMeta(resolved);
  const args = [scriptPath, '--dir', 'drafts/'];
  if (typeof params.maxSentence === 'number' && params.maxSentence > 0) {
    args.push('--max-sentence', String(params.maxSentence));
  }
  if (bookMeta.minChapterChars && bookMeta.minChapterChars > 0) {
    args.push('--min-chapter', String(bookMeta.minChapterChars));
  }
  if (bookMeta.maxChapterChars && bookMeta.maxChapterChars > 0) {
    args.push('--max-chapter', String(bookMeta.maxChapterChars));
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

  const pyCmd = await resolvePythonCommand();
  const runResult = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(pyCmd, args, {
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
      toneReport = sortToneReportFiles(JSON.parse(rawTone));
    } catch {
      toneReport = null;
    } finally {
      await fs.unlink(toneJsonPath).catch(() => undefined);
    }
  }

  const classifyCheckIssue = (level: 'ERROR' | 'WARNING' | 'INFO', text: string): CheckIssueCategory => {
    if (level === 'ERROR') return 'error';
    if (/AI味表达|翻案腔|结论提示冒号|段间衔接连环|同义重命名候选|领域黑话/.test(text)) return 'ai_flavor';
    if (/开篇\d+字内未检测到钩子信号/.test(text)) return 'hook';
    if (/术语别名|疑似未转中文的英文|引用"|sources\.txt|相邻引号段/.test(text)) return 'term';
    if (/长句\d+字|顿号过密句|前置定语偏长句|破折号密度/.test(text)) return 'long_sentence';
    return 'other';
  };

  const issues: CheckIssue[] = [];
  const categoryCounts: Record<CheckIssueCategory, number> = {
    error: 0,
    ai_flavor: 0,
    hook: 0,
    term: 0,
    long_sentence: 0,
    other: 0,
  };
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
      const locMatch = trimmed.match(/^(.+?\.(?:md|txt))(?::(\d+))?(?=[:：\s])/i);
      const category = classifyCheckIssue(section, trimmed);
      categoryCounts[category] += 1;
      const issue: CheckIssue = { level: section, category, text: trimmed };
      if (locMatch) {
        issue.fileName = locMatch[1].trim();
        if (locMatch[2]) issue.lineNo = Number(locMatch[2]);
      }
      issues.push(issue);
    }
  }

  // 优先保留全部 ERROR 与非长句高优 WARNING（避免被前几章长句刷屏截断），长句按章均匀抽样
  const highPriority = issues.filter((it) => it.category !== 'long_sentence');
  const longSents = issues.filter((it) => it.category === 'long_sentence');
  const perFileLongCount = new Map<string, number>();
  const sampledLongSents: CheckIssue[] = [];
  for (const it of longSents) {
    const key = it.fileName || '_global';
    const cnt = perFileLongCount.get(key) ?? 0;
    if (cnt < 6) {
      sampledLongSents.push(it);
      perFileLongCount.set(key, cnt + 1);
    }
    if (sampledLongSents.length >= 120) break;
  }
  const prioritizedIssues = [...highPriority.slice(0, 260), ...sampledLongSents];

  return {
    version: params.version,
    exitCode: runResult.code,
    passed: runResult.code === 0,
    errorCount: parsedErrorCount ?? categoryCounts.error,
    warningCount: parsedWarningCount ?? issues.filter((i) => i.level === 'WARNING').length,
    categoryCounts,
    issues: prioritizedIssues,
    stdout: runResult.stdout,
    stderr: runResult.stderr,
    toneReport,
  };
}

