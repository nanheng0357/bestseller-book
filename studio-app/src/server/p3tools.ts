import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './context.js';
import { compareChapterNames, loadBookMeta } from './metadata.js';
import { parseTermsFile } from './scanner.js';
import type { BlurbPackage, GlobalReplaceMatch } from './types.js';
import { assertInsideProject, exists, isDir, resolvePythonCommand } from './utils.js';

const MAX_HTML_PREVIEW_BYTES = 25 * 1024 * 1024;

export async function readHtmlPreview(projectDir: string, targetPath: string) {
  const safePath = assertInsideProject(projectDir, targetPath);
  if (!/\.(?:html|htm)$/i.test(safePath)) {
    throw new Error('仅支持预览 .html / .htm 电子书文件');
  }
  const st = await fs.stat(safePath);
  if (st.size > MAX_HTML_PREVIEW_BYTES) {
    throw new Error(`HTML 文件超过 25 MB 试读上限（当前 ${(st.size / 1024 / 1024).toFixed(1)} MB）`);
  }
  const content = await fs.readFile(safePath, 'utf8');
  return {
    path: safePath,
    fileName: path.basename(safePath),
    sizeBytes: st.size,
    content,
  };
}

function getBackupFilePath(projectDir: string): string {
  const hash = crypto.createHash('sha1').update(path.resolve(projectDir)).digest('hex').slice(0, 12);
  return path.join(DATA_DIR, `replace-backup-${hash}.json`);
}

interface ReplaceRule {
  pattern: string;
  replacement: string;
  isRegex: boolean;
  caseSensitive: boolean;
  label: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileRuleRegex(rule: ReplaceRule): RegExp {
  const flags = rule.caseSensitive ? 'g' : 'gi';
  const source = rule.isRegex ? rule.pattern : escapeRegExp(rule.pattern);
  const re = new RegExp(source, flags);
  if (re.test('')) {
    throw new Error(`替换表达式不可匹配空字符串: ${rule.pattern}`);
  }
  re.lastIndex = 0;
  return re;
}

export async function previewGlobalReplace(params: {
  projectDir: string;
  mode: 'terms' | 'custom';
  searchPattern?: string;
  replaceText?: string;
  isRegex?: boolean;
  caseSensitive?: boolean;
}) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  if (!(await isDir(draftsDir))) {
    throw new Error(`未找到 drafts/ 目录: ${draftsDir}`);
  }

  const rules: ReplaceRule[] = [];
  if (params.mode === 'terms') {
    const terms = await parseTermsFile(path.join(resolved, 'terms.txt'));
    const rawRules: ReplaceRule[] = [];
    for (const t of terms) {
      const aliases = t.aliases
        .split(/[,，、;；]/)
        .map((a) => a.trim())
        .filter((a) => a.length > 0 && a !== t.standard);
      for (const alias of aliases) {
        rawRules.push({
          pattern: alias,
          replacement: t.standard,
          isRegex: false,
          caseSensitive: true,
          label: `${alias} → ${t.standard}`,
        });
      }
    }
    rawRules.sort((a, b) => b.pattern.length - a.pattern.length);
    rules.push(...rawRules);
  } else {
    const pat = params.searchPattern || '';
    if (!pat.trim()) {
      throw new Error('请填写要查找的关键词或正则表达式');
    }
    rules.push({
      pattern: pat,
      replacement: params.replaceText ?? '',
      isRegex: Boolean(params.isRegex),
      caseSensitive: Boolean(params.caseSensitive),
      label: `${pat} → ${params.replaceText ?? ''}`,
    });
  }

  const compiled = rules.map((r) => ({ rule: r, regex: compileRuleRegex(r) }));
  const files = (await fs.readdir(draftsDir))
    .filter((f) => /\.(md|txt)$/i.test(f))
    .sort(compareChapterNames);

  const matches: GlobalReplaceMatch[] = [];
  const affectedFiles = new Set<string>();
  const MAX_MATCHES = 300;

  for (const file of files) {
    const filePath = path.join(draftsDir, file);
    const content = await fs.readFile(filePath, 'utf8');
    const lines = content.split(/\r?\n/);

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      let nextLine = line;
      let hitRuleLabel: string | undefined;
      let hitText = '';
      let hitRepl = '';

      if (params.mode === 'terms') {
        let changed = false;
        const labels: string[] = [];
        for (const { rule, regex } of compiled) {
          regex.lastIndex = 0;
          if (!regex.test(nextLine)) continue;
          // 如果别名本身是标准词的真子串（例如标准词“专注力”，别名“专注”），跳过已有标准词位置
          const std = rule.replacement;
          const isSubOfStd = std.includes(rule.pattern);
          regex.lastIndex = 0;
          let lineChangedByThisRule = false;
          nextLine = nextLine.replace(regex, (m, ...args) => {
            const offset = args[args.length - 2] as number;
            if (isSubOfStd) {
              const ctxStart = Math.max(0, offset - std.length);
              const ctxEnd = Math.min(nextLine.length, offset + m.length + std.length);
              const slice = nextLine.slice(ctxStart, ctxEnd);
              if (slice.includes(std)) {
                return m;
              }
            }
            lineChangedByThisRule = true;
            if (!hitText) {
              hitText = m;
              hitRepl = rule.replacement;
            }
            return rule.replacement;
          });
          if (lineChangedByThisRule) {
            changed = true;
            labels.push(rule.label);
          }
        }
        if (changed && nextLine !== line) {
          hitRuleLabel = labels.join('；');
        }
      } else {
        const { rule, regex } = compiled[0];
        regex.lastIndex = 0;
        if (regex.test(line)) {
          regex.lastIndex = 0;
          nextLine = line.replace(regex, (m) => {
            if (!hitText) {
              hitText = m;
              hitRepl = rule.replacement;
            }
            return rule.replacement;
          });
          if (nextLine !== line) {
            hitRuleLabel = rule.label;
          }
        }
      }

      if (nextLine !== line) {
        affectedFiles.add(file);
        if (matches.length < MAX_MATCHES) {
          matches.push({
            id: `${file}:${li + 1}`,
            file,
            path: filePath,
            lineNo: li + 1,
            beforeLine: line,
            afterLine: nextLine,
            matchedText: hitText,
            replacement: hitRepl,
            ruleLabel: hitRuleLabel,
          });
        }
      }
    }
  }

  const backupPath = getBackupFilePath(resolved);
  return {
    mode: params.mode,
    ruleCount: rules.length,
    rulesSummary: rules.slice(0, 20).map((r) => r.label),
    totalMatches: matches.length,
    truncated: matches.length >= MAX_MATCHES,
    filesAffected: affectedFiles.size,
    hasUndoBackup: await exists(backupPath),
    matches,
  };
}

export async function applyGlobalReplace(params: {
  projectDir: string;
  edits: Array<{ file: string; lineNo: number; beforeLine: string; afterLine: string }>;
}) {
  const resolved = path.resolve(params.projectDir);
  if (!Array.isArray(params.edits) || params.edits.length === 0) {
    throw new Error('没有待应用的替换条目');
  }

  const byFile = new Map<string, typeof params.edits>();
  for (const ed of params.edits) {
    const draftsPath = path.join('drafts', path.basename(ed.file));
    const safePath = assertInsideProject(resolved, draftsPath);
    if (!byFile.has(safePath)) byFile.set(safePath, []);
    byFile.get(safePath)!.push(ed);
  }

  await fs.mkdir(DATA_DIR, { recursive: true });
  const backupFiles: Array<{ path: string; content: string }> = [];
  const nextWrites: Array<{ path: string; content: string; replacedLines: number }> = [];

  for (const [filePath, fileEdits] of byFile.entries()) {
    const raw = await fs.readFile(filePath, 'utf8');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const lines = raw.split(/\r?\n/);
    let replacedLines = 0;

    for (const ed of fileEdits) {
      const idx = ed.lineNo - 1;
      if (idx >= 0 && idx < lines.length && lines[idx] === ed.beforeLine && ed.afterLine !== ed.beforeLine) {
        lines[idx] = ed.afterLine;
        replacedLines++;
      }
    }

    if (replacedLines > 0) {
      backupFiles.push({ path: filePath, content: raw });
      nextWrites.push({ path: filePath, content: lines.join(eol), replacedLines });
    }
  }

  if (nextWrites.length === 0) {
    return { updatedFiles: 0, replacedCount: 0, backupCreatedAt: null, message: '文件内容已变化或无需更新' };
  }

  const backupCreatedAt = new Date().toISOString();
  await fs.writeFile(
    getBackupFilePath(resolved),
    JSON.stringify({ projectDir: resolved, createdAt: backupCreatedAt, files: backupFiles }, null, 2),
    'utf8',
  );

  let replacedCount = 0;
  for (const w of nextWrites) {
    await fs.writeFile(w.path, w.content, 'utf8');
    replacedCount += w.replacedLines;
  }

  return {
    updatedFiles: nextWrites.length,
    replacedCount,
    backupCreatedAt,
    files: nextWrites.map((w) => path.basename(w.path)),
  };
}

export async function undoGlobalReplace(projectDir: string) {
  const resolved = path.resolve(projectDir);
  const backupPath = getBackupFilePath(resolved);
  if (!(await exists(backupPath))) {
    throw new Error('当前项目没有可撤回的批量替换记录');
  }
  const raw = await fs.readFile(backupPath, 'utf8');
  const parsed = JSON.parse(raw) as {
    projectDir: string;
    createdAt: string;
    files: Array<{ path: string; content: string }>;
  };

  const restored: string[] = [];
  for (const f of parsed.files || []) {
    const safePath = assertInsideProject(resolved, f.path);
    await fs.writeFile(safePath, f.content, 'utf8');
    restored.push(path.basename(safePath));
  }
  await fs.unlink(backupPath).catch(() => undefined);

  return {
    restoredFiles: restored.length,
    files: restored,
    backupCreatedAt: parsed.createdAt,
  };
}

function extractMarkdownSection(raw: string, headingRegex: RegExp): string {
  const lines = raw.split(/\r?\n/);
  let capturing = false;
  const buf: string[] = [];
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line)) {
      if (capturing) break;
      if (headingRegex.test(line)) {
        capturing = true;
      }
      continue;
    }
    if (capturing) buf.push(line);
  }
  return buf.join('\n').trim();
}

export async function readBlurbPackage(projectDir: string): Promise<BlurbPackage> {
  const resolved = path.resolve(projectDir);
  const blurbPath = path.join(resolved, 'blurb.md');
  if (!(await exists(blurbPath))) {
    return {
      blurb200: '',
      blurb50: '',
      authorBio100: '',
      rawMarkdown: '',
      path: blurbPath,
      exists: false,
    };
  }
  const rawMarkdown = await fs.readFile(blurbPath, 'utf8');
  return {
    blurb200: extractMarkdownSection(rawMarkdown, /内容简介.*200|200\s*字版|长简介/),
    blurb50: extractMarkdownSection(rawMarkdown, /内容简介.*50|50\s*字版|一句话|短简介/),
    authorBio100: extractMarkdownSection(rawMarkdown, /作者简介/),
    rawMarkdown,
    path: blurbPath,
    exists: true,
  };
}

export async function saveBlurbPackage(params: {
  projectDir: string;
  blurb200: string;
  blurb50: string;
  authorBio100: string;
}): Promise<BlurbPackage> {
  const resolved = path.resolve(params.projectDir);
  const blurbPath = path.join(resolved, 'blurb.md');
  const b200 = (params.blurb200 || '').trim();
  const b50 = (params.blurb50 || '').trim();
  const bio = (params.authorBio100 || '').trim();

  const rawMarkdown = [
    '# 图书配套简介（blurb）',
    '',
    '## 内容简介（200 字版）',
    '',
    b200 || '（待补充 150–250 字内容简介）',
    '',
    '## 内容简介（50 字版）',
    '',
    b50 || '（待补充 50 字内核心简介）',
    '',
    '## 作者简介（100 字内）',
    '',
    bio || '（待补充 100 字内作者简介）',
    '',
  ].join('\n');

  await fs.writeFile(blurbPath, rawMarkdown, 'utf8');
  return {
    blurb200: b200,
    blurb50: b50,
    authorBio100: bio,
    rawMarkdown,
    path: blurbPath,
    exists: true,
  };
}

export async function exportProjectArchive(projectDir: string, filePrefix?: string) {
  const resolved = path.resolve(projectDir);
  const meta = await loadBookMeta(resolved);
  const rawPrefix = (filePrefix || meta.title || path.basename(resolved))
    .replace(/[\\/:*?"<>|]/g, '')
    .trim() || 'book';
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const archiveName = `${rawPrefix}-archive-${today}.zip`;
  const archivePath = assertInsideProject(resolved, archiveName);

  const pyCode = [
    'import json, os, sys, zipfile',
    'payload = json.loads(sys.stdin.read())',
    'root = payload["root"]',
    'out_zip = payload["out_zip"]',
    'exts = (".docx", ".epub", ".html", ".pdf", ".md", ".txt", ".json")',
    'include_dirs = ("drafts", "briefs", "exports", "references")',
    'added = 0',
    'with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:',
    '    for name in sorted(os.listdir(root)):',
    '        fp = os.path.join(root, name)',
    '        if os.path.isfile(fp) and os.path.abspath(fp) != os.path.abspath(out_zip) and name.lower().endswith(exts):',
    '            zf.write(fp, name)',
    '            added += 1',
    '    for dname in include_dirs:',
    '        dp = os.path.join(root, dname)',
    '        if not os.path.isdir(dp):',
    '            continue',
    '        for cur_root, _, files in os.walk(dp):',
    '            for fn in sorted(files):',
    '                fp = os.path.join(cur_root, fn)',
    '                rel = os.path.relpath(fp, root)',
    '                zf.write(fp, rel)',
    '                added += 1',
    'print(json.dumps({"added": added, "sizeBytes": os.path.getsize(out_zip)}))',
  ].join('\n');

  const pyCmd = await resolvePythonCommand();
  const res = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(pyCmd, ['-c', pyCode], {
      cwd: resolved,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', (err) => resolve({ code: 1, stdout: '', stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.write(JSON.stringify({ root: resolved, out_zip: archivePath }));
    child.stdin.end();
  });

  if (res.code !== 0) {
    throw new Error(`打包归档失败: ${res.stderr || res.stdout || '未知错误'}`);
  }
  const parsed = JSON.parse(res.stdout.trim()) as { added: number; sizeBytes: number };
  return {
    ok: true,
    archivePath,
    fileName: archiveName,
    fileCount: parsed.added,
    sizeBytes: parsed.sizeBytes,
  };
}
