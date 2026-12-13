import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './context.js';
import { compareChapterNames, countEffectiveChars, loadBookMeta, saveBookMeta } from './metadata.js';
import type { DraftSnapshotSummary, EpubInspectionResult, PdfInspectionResult } from './types.js';
import { assertInsideProject, exists, isDir, resolvePythonCommand } from './utils.js';

/* ==================== Module L: 安全章节调序与重编号 ==================== */

function stripNumericPrefix(fileName: string): string {
  return fileName.replace(/^\d{1,3}[-_.\s]+/, '').trim() || fileName;
}

export async function reorderChapters(params: {
  projectDir: string;
  orderedFiles: string[];
}) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  const briefsDir = path.join(resolved, 'briefs');
  if (!(await isDir(draftsDir))) {
    throw new Error(`未找到 drafts/ 目录: ${draftsDir}`);
  }

  const diskFiles = (await fs.readdir(draftsDir))
    .filter((f) => /\.(md|txt)$/i.test(f))
    .sort(compareChapterNames);
  const diskSet = new Set(diskFiles);

  // 去重并保底把未传入的文件按原顺序接在末尾
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const fn of params.orderedFiles) {
    const base = path.basename(fn.trim());
    if (diskSet.has(base) && !seen.has(base)) {
      seen.add(base);
      ordered.push(base);
    }
  }
  for (const fn of diskFiles) {
    if (!seen.has(fn)) {
      seen.add(fn);
      ordered.push(fn);
    }
  }

  const prefaceRe = /^(?:\d+[-_.\s]*)?(?:序言?|自序|前言|引言|导言|preface|intro)/i;
  const epilogueRe = /^(?:\d+[-_.\s]*)?(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i;

  let midSeq = 0;
  let preSeq = 0;
  let epiSeq = 90;
  const mappings: Array<{ oldFile: string; newFile: string }> = [];
  const usedTargets = new Set<string>();

  for (const oldFile of ordered) {
    const body = stripNumericPrefix(oldFile);
    let prefixNum: string;
    if (prefaceRe.test(oldFile)) {
      prefixNum = String(preSeq).padStart(2, '0');
      preSeq++;
    } else if (epilogueRe.test(oldFile)) {
      prefixNum = String(Math.min(99, epiSeq)).padStart(2, '0');
      epiSeq++;
    } else {
      midSeq++;
      prefixNum = String(midSeq).padStart(2, '0');
    }
    let nextFile = `${prefixNum}-${body}`;
    while (usedTargets.has(nextFile)) {
      midSeq++;
      nextFile = `${String(midSeq).padStart(2, '0')}-${body}`;
    }
    usedTargets.add(nextFile);
    mappings.push({ oldFile, newFile: nextFile });
  }

  const changed = mappings.filter((m) => m.oldFile !== m.newFile);
  if (changed.length === 0) {
    return { renamedCount: 0, mappings };
  }

  const stamp = Date.now();
  const tempDrafts: Array<{ tmp: string; dest: string }> = [];
  const tempBriefs: Array<{ tmp: string; dest: string }> = [];

  for (let i = 0; i < changed.length; i++) {
    const { oldFile, newFile } = changed[i];
    const oldDraft = assertInsideProject(resolved, path.join('drafts', oldFile));
    const tmpDraft = path.join(draftsDir, `.__reorder_tmp_${stamp}_${i}_${oldFile}`);
    const destDraft = assertInsideProject(resolved, path.join('drafts', newFile));
    await fs.rename(oldDraft, tmpDraft);
    tempDrafts.push({ tmp: tmpDraft, dest: destDraft });

    const oldBrief = path.join(briefsDir, oldFile);
    if (await exists(oldBrief)) {
      const tmpBrief = path.join(briefsDir, `.__reorder_tmp_${stamp}_${i}_${oldFile}`);
      const destBrief = path.join(briefsDir, newFile);
      await fs.rename(oldBrief, tmpBrief);
      tempBriefs.push({ tmp: tmpBrief, dest: destBrief });
    }
  }

  for (const item of tempDrafts) {
    await fs.rename(item.tmp, item.dest);
  }
  for (const item of tempBriefs) {
    await fs.rename(item.tmp, item.dest);
  }

  const renameMap = new Map(changed.map((m) => [m.oldFile, m.newFile]));
  const meta = await loadBookMeta(resolved);
  if (meta.parts && meta.parts.length > 0) {
    const nextParts = meta.parts.map((pt) => ({
      ...pt,
      chapters: pt.chapters.map((ch) => renameMap.get(ch) ?? ch),
    }));
    await saveBookMeta(resolved, { parts: nextParts });
  }

  return { renamedCount: changed.length, mappings };
}

/* ==================== Module M: PDF / EPUB 原位体检与预览 ==================== */

async function runInlinePythonJson(pyCode: string, payload: unknown): Promise<Record<string, unknown>> {
  const pyCmd = await resolvePythonCommand();
  const res = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(pyCmd, ['-c', pyCode], {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', (err) => resolve({ code: 1, stdout: '', stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });

  if (res.code !== 0 || !res.stdout.trim()) {
    throw new Error(res.stderr || res.stdout || 'Python 体检脚本执行失败');
  }
  return JSON.parse(res.stdout.trim()) as Record<string, unknown>;
}

export async function inspectPdfDeliverable(projectDir: string, filePath: string): Promise<PdfInspectionResult> {
  const safePath = assertInsideProject(projectDir, filePath);
  if (!/\.pdf$/i.test(safePath)) {
    throw new Error('仅支持检视 .pdf 文件');
  }
  const st = await fs.stat(safePath);

  const pyCode = [
    'import json, sys',
    'from pypdf import PdfReader',
    'payload = json.loads(sys.stdin.read())',
    'reader = PdfReader(payload["path"])',
    'pages = len(reader.pages)',
    'size_txt = "未知"',
    'if pages > 0:',
    '    mb = reader.pages[0].mediabox',
    '    w_mm = round(float(mb.width) * 25.4 / 72.0, 1)',
    '    h_mm = round(float(mb.height) * 25.4 / 72.0, 1)',
    '    size_txt = f"{w_mm} × {h_mm} mm"',
    'outlines = []',
    'def walk_outlines(items, lvl=0):',
    '    for it in items:',
    '        if isinstance(it, list):',
    '            walk_outlines(it, lvl + 1)',
    '        else:',
    '            t = getattr(it, "title", None) or (it.get("/Title") if hasattr(it, "get") else "")',
    '            if t and len(outlines) < 80:',
    '                outlines.append({"title": str(t), "level": lvl})',
    'try:',
    '    if reader.outline:',
    '        walk_outlines(reader.outline)',
    'except Exception:',
    '    pass',
    'links = 0',
    'fonts = set()',
    'for p in reader.pages:',
    '    for ann in (p.get("/Annots") or []):',
    '        try:',
    '            if ann.get_object().get("/Subtype") == "/Link":',
    '                links += 1',
    '        except Exception:',
    '            pass',
    '    try:',
    '        for f in (p.get("/Resources", {}).get("/Font", {}) or {}).values():',
    '            bf = str(f.get_object().get("/BaseFont", "")).lstrip("/")',
    '            if "+" in bf: bf = bf.split("+", 1)[1]',
    '            if bf: fonts.add(bf)',
    '    except Exception:',
    '        pass',
    'print(json.dumps({"pageCount": pages, "pageSizeText": size_txt, "outlines": outlines, "linkCount": links, "fonts": sorted(fonts)[:16]}, ensure_ascii=False))',
  ].join('\n');

  const meta = await runInlinePythonJson(pyCode, { path: safePath });
  let dataUrl: string | undefined;
  if (st.size <= 25 * 1024 * 1024) {
    const buf = await fs.readFile(safePath);
    dataUrl = `data:application/pdf;base64,${buf.toString('base64')}`;
  }

  return {
    fileName: path.basename(safePath),
    path: safePath,
    sizeBytes: st.size,
    pageCount: Number(meta.pageCount || 0),
    pageSizeText: String(meta.pageSizeText || '未知'),
    outlines: Array.isArray(meta.outlines) ? (meta.outlines as Array<{ title: string; level: number }>) : [],
    linkCount: Number(meta.linkCount || 0),
    fonts: Array.isArray(meta.fonts) ? (meta.fonts as string[]) : [],
    dataUrl,
  };
}

export async function inspectEpubDeliverable(projectDir: string, filePath: string): Promise<EpubInspectionResult> {
  const safePath = assertInsideProject(projectDir, filePath);
  if (!/\.epub$/i.test(safePath)) {
    throw new Error('仅支持检视 .epub 文件');
  }
  const st = await fs.stat(safePath);

  const pyCode = [
    'import json, sys, zipfile, xml.etree.ElementTree as ET',
    'payload = json.loads(sys.stdin.read())',
    'with zipfile.ZipFile(payload["path"], "r") as zf:',
    '    names = zf.namelist()',
    '    cont_xml = ET.fromstring(zf.read("META-INF/container.xml"))',
    '    rf = cont_xml.find(".//{*}rootfile")',
    '    opf_path = rf.attrib.get("full-path", "EPUB/content.opf") if rf is not None else "EPUB/content.opf"',
    '    opf_dir = opf_path.rsplit("/", 1)[0] if "/" in opf_path else ""',
    '    opf = ET.fromstring(zf.read(opf_path))',
    '    def txt(tag):',
    '        el = opf.find(f".//{{*}}{tag}")',
    '        return (el.text or "").strip() if el is not None and el.text else ""',
    '    manifest = {}',
    '    img_cnt = 0',
    '    has_cov = False',
    '    nav_href = ""',
    '    for it in opf.findall(".//{*}manifest/{*}item"):',
    '        iid = it.attrib.get("id", "")',
    '        href = it.attrib.get("href", "")',
    '        mt = it.attrib.get("media-type", "")',
    '        props = it.attrib.get("properties", "")',
    '        manifest[iid] = href',
    '        if mt.startswith("image/"): img_cnt += 1',
    '        if "cover-image" in props or "cover" in iid.lower(): has_cov = True',
    '        if "nav" in props: nav_href = href',
    '    chapters = []',
    '    for sr in opf.findall(".//{*}spine/{*}itemref"):',
    '        idref = sr.attrib.get("idref", "")',
    '        chapters.append({"idref": idref, "href": manifest.get(idref, "")})',
    '    nav_cnt = 0',
    '    if nav_href:',
    '        nav_full = f"{opf_dir}/{nav_href}" if opf_dir else nav_href',
    '        if nav_full in names:',
    '            nav_root = ET.fromstring(zf.read(nav_full))',
    '            nav_cnt = len(nav_root.findall(".//{*}li"))',
    '    print(json.dumps({"title": txt("title"), "author": txt("creator"), "language": txt("language"), "identifier": txt("identifier"), "hasCoverImage": has_cov, "spineCount": len(chapters), "navCount": nav_cnt, "imageCount": img_cnt, "chapters": chapters[:60]}, ensure_ascii=False))',
  ].join('\n');

  const meta = await runInlinePythonJson(pyCode, { path: safePath });
  return {
    fileName: path.basename(safePath),
    path: safePath,
    sizeBytes: st.size,
    title: String(meta.title || ''),
    author: String(meta.author || ''),
    language: String(meta.language || ''),
    identifier: String(meta.identifier || ''),
    hasCoverImage: Boolean(meta.hasCoverImage),
    spineCount: Number(meta.spineCount || 0),
    navCount: Number(meta.navCount || 0),
    imageCount: Number(meta.imageCount || 0),
    chapters: Array.isArray(meta.chapters) ? (meta.chapters as Array<{ idref: string; href: string }>) : [],
  };
}

/* ==================== Module N: 章节草稿快照与回滚 ==================== */

function getSnapshotsDir(projectDir: string): string {
  const hash = crypto.createHash('sha1').update(path.resolve(projectDir)).digest('hex').slice(0, 12);
  return path.join(DATA_DIR, 'snapshots', hash);
}

interface SnapshotRecord extends DraftSnapshotSummary {
  projectDir: string;
  contents: Array<{ file: string; content: string }>;
}

export async function saveDraftSnapshot(params: {
  projectDir: string;
  note?: string;
  targetFile?: string;
}): Promise<DraftSnapshotSummary> {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, 'drafts');
  if (!(await isDir(draftsDir))) {
    throw new Error(`未找到 drafts/ 目录: ${draftsDir}`);
  }

  let files: string[];
  let scope: 'all' | 'single' = 'all';
  if (params.targetFile && params.targetFile.trim()) {
    const base = path.basename(params.targetFile.trim());
    assertInsideProject(resolved, path.join('drafts', base));
    if (!(await exists(path.join(draftsDir, base)))) {
      throw new Error(`找不到章节文件: drafts/${base}`);
    }
    files = [base];
    scope = 'single';
  } else {
    files = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
  }

  if (files.length === 0) {
    throw new Error('当前没有可快照备份的章节稿件');
  }

  const contents: Array<{ file: string; content: string }> = [];
  let totalChars = 0;
  for (const f of files) {
    const content = await fs.readFile(path.join(draftsDir, f), 'utf8');
    totalChars += countEffectiveChars(content);
    contents.push({ file: f, content });
  }

  const id = `snap-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const record: SnapshotRecord = {
    id,
    projectDir: resolved,
    createdAt,
    note: (params.note || '').trim() || (scope === 'single' ? `单章备份 (${files[0]})` : '全书 drafts/ 手动备份'),
    scope,
    fileCount: contents.length,
    totalChars,
    files,
    contents,
  };

  const snapDir = getSnapshotsDir(resolved);
  await fs.mkdir(snapDir, { recursive: true });
  await fs.writeFile(path.join(snapDir, `${id}.json`), JSON.stringify(record, null, 2), 'utf8');

  // 仅保留最近 30 份快照，防止磁盘无限膨胀
  const allNames = (await fs.readdir(snapDir)).filter((n) => n.endsWith('.json')).sort();
  if (allNames.length > 30) {
    for (const oldName of allNames.slice(0, allNames.length - 30)) {
      await fs.unlink(path.join(snapDir, oldName)).catch(() => undefined);
    }
  }

  return {
    id: record.id,
    createdAt: record.createdAt,
    note: record.note,
    scope: record.scope,
    fileCount: record.fileCount,
    totalChars: record.totalChars,
    files: record.files,
  };
}

export async function listDraftSnapshots(projectDir: string): Promise<DraftSnapshotSummary[]> {
  const resolved = path.resolve(projectDir);
  const snapDir = getSnapshotsDir(resolved);
  if (!(await isDir(snapDir))) return [];

  const names = (await fs.readdir(snapDir)).filter((n) => n.endsWith('.json')).sort().reverse();
  const list: DraftSnapshotSummary[] = [];
  for (const name of names.slice(0, 30)) {
    try {
      const raw = await fs.readFile(path.join(snapDir, name), 'utf8');
      const rec = JSON.parse(raw) as SnapshotRecord;
      list.push({
        id: rec.id,
        createdAt: rec.createdAt,
        note: rec.note,
        scope: rec.scope,
        fileCount: rec.fileCount,
        totalChars: rec.totalChars,
        files: rec.files,
      });
    } catch {
      // 跳过损坏文件
    }
  }
  return list;
}

export async function restoreDraftSnapshot(params: {
  projectDir: string;
  snapshotId: string;
}) {
  const resolved = path.resolve(params.projectDir);
  const snapDir = getSnapshotsDir(resolved);
  const safeId = path.basename(params.snapshotId.trim()).replace(/\.json$/i, '');
  const snapPath = path.join(snapDir, `${safeId}.json`);
  if (!(await exists(snapPath))) {
    throw new Error(`找不到指定快照: ${safeId}`);
  }

  const rec = JSON.parse(await fs.readFile(snapPath, 'utf8')) as SnapshotRecord;
  // 先自动留存恢复前现场，保障双向安全
  const guardSnap = await saveDraftSnapshot({
    projectDir: resolved,
    note: `回滚保护自动存档（恢复自 ${rec.note}）`,
    targetFile: rec.scope === 'single' ? rec.files[0] : undefined,
  }).catch(() => null);

  const restoredFiles: string[] = [];
  for (const item of rec.contents) {
    const safeTarget = assertInsideProject(resolved, path.join('drafts', path.basename(item.file)));
    await fs.writeFile(safeTarget, item.content, 'utf8');
    restoredFiles.push(path.basename(item.file));
  }

  return {
    restoredCount: restoredFiles.length,
    restoredFiles,
    snapshotNote: rec.note,
    guardSnapshotId: guardSnap?.id,
  };
}
