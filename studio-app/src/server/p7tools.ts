import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PLUGIN_ROOT } from './context.js';
import { compareChapterNames, loadBookMeta } from './metadata.js';
import { readBlurbPackage } from './p3tools.js';
import { auditProjectHealth } from './p4tools.js';
import { runInlinePythonJson } from './p6tools.js';
import { getProjectRegistries } from './scanner.js';
import type {
  ChapterSectionInfo,
  DeliveryPreflightResult,
  DocxVerifyResult,
  PreflightCheckItem,
  WordlistTestMatch,
} from './types.js';
import { assertInsideProject, exists, isDir, resolvePythonCommand } from './utils.js';

/* ==================== Module V: 发布前体检（Preflight）与 DOCX 终稿验收 ==================== */

export async function runDeliveryPreflight(projectDir: string): Promise<DeliveryPreflightResult> {
  const resolved = path.resolve(projectDir);
  if (!(await isDir(resolved))) {
    throw new Error(`项目目录不存在: ${resolved}`);
  }

  const draftsDir = path.join(resolved, 'drafts');
  const items: PreflightCheckItem[] = [];

  // 1. 正文草稿残留标记扫描 ([待核实], 【S-new-N】, TODO/FIXME)
  const draftFiles = (await isDir(draftsDir))
    ? (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames)
    : [];
  const markerHits: string[] = [];
  const missingFigs: string[] = [];

  for (const cf of draftFiles) {
    const content = await fs.readFile(path.join(draftsDir, cf), 'utf8').catch(() => '');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (/\[待核实\]/.test(ln) || /【S-new-\d+】/.test(ln)) {
        if (markerHits.length < 12) markerHits.push(`${cf}:${i + 1}`);
      } else if (/\b(?:TODO|FIXME)\b/.test(ln) && markerHits.length < 12) {
        markerHits.push(`${cf}:${i + 1}(TODO)`);
      }
    }
    const imgRe = /!\[[^\]]*\]\(([^)]+)\)/g;
    let m: RegExpExecArray | null;
    while ((m = imgRe.exec(content)) !== null) {
      const src = m[1].trim();
      const absImg = path.isAbsolute(src) ? path.resolve(src) : path.resolve(draftsDir, src);
      if (!(await exists(absImg)) && missingFigs.length < 12) {
        missingFigs.push(`${cf} -> ${src}`);
      }
    }
  }

  items.push({
    id: 'draft_exists',
    label: '文稿数量基线',
    status: draftFiles.length > 0 ? 'pass' : 'fail',
    detail: draftFiles.length > 0 ? `已就绪 ${draftFiles.length} 篇章节文稿` : 'drafts/ 目录下尚无章节文稿',
  });

  items.push({
    id: 'draft_markers',
    label: '临时标记零残留 ([待核实] / S-new)',
    status: markerHits.length === 0 ? 'pass' : 'fail',
    detail:
      markerHits.length === 0
        ? '全文未检测到 [待核实]、【S-new-N】或 TODO 残留'
        : `发现 ${markerHits.length} 处未清理标记：${markerHits.slice(0, 5).join('、')}`,
  });

  // 2. 引用来源核实完整性 (依赖 auditProjectHealth)
  const audit = await auditProjectHealth(resolved);
  const badSources = audit.pendingOccurrences.length + audit.orphanCitations.length;
  items.push({
    id: 'sources_integrity',
    label: '事实信源闭环 (sources.txt)',
    status: audit.orphanCitations.length > 0 ? 'fail' : audit.pendingOccurrences.length > 0 ? 'warn' : 'pass',
    detail:
      badSources === 0
        ? '全部正文引用标签均可溯源且已核实'
        : `悬空引用 ${audit.orphanCitations.length} 处，正文中命中「待核实」来源 ${audit.pendingOccurrences.length} 处`,
  });

  // 3. 配图磁盘存在性
  items.push({
    id: 'fig_integrity',
    label: '正文插图物理存在',
    status: missingFigs.length === 0 ? 'pass' : 'fail',
    detail:
      missingFigs.length === 0
        ? '所有章节引用的插图文件均存在于磁盘'
        : `缺失 ${missingFigs.length} 张配图：${missingFigs.slice(0, 4).join('；')}`,
  });

  // 4. 分编配置 parts 与实际文稿对齐
  const bookMeta = await loadBookMeta(resolved);
  let partsMsg = '未配置 @part 分编（将按全书单编导出）';
  let partsStatus: PreflightCheckItem['status'] = 'pass';
  if (bookMeta.parts && bookMeta.parts.length > 0) {
    const draftSet = new Set(draftFiles);
    const grouped = new Set<string>();
    const stale: string[] = [];
    for (const pt of bookMeta.parts) {
      for (const ch of pt.chapters) {
        grouped.add(ch);
        if (!draftSet.has(ch)) stale.push(ch);
      }
    }
    const ungrouped = draftFiles.filter((f) => !grouped.has(f));
    if (stale.length > 0 || ungrouped.length > 0) {
      partsStatus = 'warn';
      partsMsg = `分编配置存在差异：失效引用 ${stale.length} 个，未归编章节 ${ungrouped.length} 篇`;
    } else {
      partsMsg = `已配置 ${bookMeta.parts.length} 编，全部 ${draftFiles.length} 篇章节均已归属`;
    }
  }
  items.push({
    id: 'parts_sync',
    label: '分编映射 (@part) 对齐',
    status: partsStatus,
    detail: partsMsg,
  });

  // 5. 成品封面与出版简介包
  const reg = await getProjectRegistries(resolved);
  const blurb = await readBlurbPackage(resolved).catch(() => null);
  const hasCover = Boolean(reg.defaults.cover && (await exists(reg.defaults.cover)));
  const hasBlurb = Boolean(blurb?.exists && (blurb.blurb200 || blurb.blurb50));
  items.push({
    id: 'cover_blurb',
    label: '封面图与宣发简介 (blurb.md)',
    status: hasCover && hasBlurb ? 'pass' : 'warn',
    detail:
      hasCover && hasBlurb
        ? `已就绪成品封面（${path.basename(reg.defaults.cover)}）与 blurb.md`
        : `${hasCover ? '封面已就绪' : '尚未设置成品封面'}；${hasBlurb ? 'blurb.md 已填写' : 'blurb.md 尚未生成/填写'}`,
  });

  // 6. Stage 5 十二项复核进度
  const checklist = bookMeta.reviewChecklist || {};
  const checkedCount = Object.values(checklist).filter(Boolean).length;
  items.push({
    id: 'review_checklist',
    label: 'Stage 5 十二项人工复核',
    status: checkedCount >= 12 ? 'pass' : 'warn',
    detail: checkedCount >= 12 ? '十二项人工复核已全部勾选完成 (12/12)' : `已完成 ${checkedCount}/12 项人工复核`,
  });

  const failCount = items.filter((i) => i.status === 'fail').length;
  const warnCount = items.filter((i) => i.status === 'warn').length;
  return {
    passed: failCount === 0,
    failCount,
    warnCount,
    items,
    checkedAt: new Date().toISOString(),
  };
}

export async function verifyDocxDeliverable(
  projectDir: string,
  filePath: string,
  expectStripped = true,
): Promise<DocxVerifyResult> {
  const resolved = path.resolve(projectDir);
  const target = assertInsideProject(resolved, filePath);
  if (!(await exists(target))) {
    throw new Error(`DOCX 文件不存在: ${target}`);
  }
  const scriptPath = path.join(PLUGIN_ROOT, 'shared', 'bin', 'verify_docx.py');
  if (!(await exists(scriptPath))) {
    throw new Error(`找不到校验脚本: ${scriptPath}`);
  }

  const pyCmd = await resolvePythonCommand();
  const args = [scriptPath, target, '--json'];
  const draftsDir = path.join(resolved, 'drafts');
  if (await isDir(draftsDir)) {
    args.push('--drafts', draftsDir);
  }
  if (expectStripped) {
    args.push('--expect-stripped');
  }

  const runRes = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(pyCmd, args, {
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
  });

  if (!runRes.stdout.trim()) {
    throw new Error(runRes.stderr || 'DOCX 验收脚本未输出有效结果');
  }
  return JSON.parse(runRes.stdout.trim()) as DocxVerifyResult;
}

/* ==================== Module W: 词库规则即时沙盒测试器 ==================== */

export async function testWordlistRules(params: {
  projectDir: string;
  sampleText: string;
  kinds?: Array<'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon'>;
}): Promise<{
  matches: WordlistTestMatch[];
  requiredWarnings: Array<{ trigger: string; missingItems: string[] }>;
  summary: Record<string, number>;
}> {
  const resolved = path.resolve(params.projectDir);
  if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
  const activeKinds = params.kinds?.length
    ? params.kinds
    : (['terms', 'banned', 'required', 'ai_flavor', 'jargon'] as const);

  const readLines = async (fname: string) => {
    const p = path.join(resolved, fname);
    if (!(await exists(p))) return [] as string[];
    return (await fs.readFile(p, 'utf8'))
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
  };

  const payload = {
    text: params.sampleText,
    terms: activeKinds.includes('terms') ? await readLines('terms.txt') : [],
    banned: activeKinds.includes('banned') ? await readLines('banned.txt') : [],
    required: activeKinds.includes('required') ? await readLines('required.txt') : [],
    ai_flavor: activeKinds.includes('ai_flavor') ? await readLines('ai_flavor.txt') : [],
    jargon: activeKinds.includes('jargon') ? await readLines('jargon.txt') : [],
  };

  const pyCode = `
import json, re, sys
p = json.loads(sys.stdin.read())
txt = p["text"]
matches = []
req_warns = []

def scan_simple(kind, lines):
    for raw in lines:
        if raw.startswith("re:"):
            pat_s = raw[3:].strip()
            try:
                pat = re.compile(pat_s)
            except re.error:
                continue
            for m in pat.finditer(txt):
                if m.start() == m.end():
                    continue
                matches.append({
                    "kind": kind,
                    "rule": raw,
                    "matchedText": m.group(0),
                    "start": m.start(),
                    "end": m.end(),
                })
        else:
            start = 0
            while True:
                idx = txt.find(raw, start)
                if idx < 0:
                    break
                matches.append({
                    "kind": kind,
                    "rule": raw,
                    "matchedText": raw,
                    "start": idx,
                    "end": idx + len(raw),
                })
                start = idx + max(1, len(raw))

scan_simple("banned", p["banned"])
scan_simple("ai_flavor", p["ai_flavor"])
scan_simple("jargon", p["jargon"])

for raw in p["terms"]:
    if "=" not in raw:
        continue
    std, _, rest = raw.partition("=")
    std = std.strip()
    for alias in [a.strip() for a in rest.split(",") if a.strip()]:
        start = 0
        while True:
            idx = txt.find(alias, start)
            if idx < 0:
                break
            matches.append({
                "kind": "terms",
                "rule": raw,
                "matchedText": alias,
                "start": idx,
                "end": idx + len(alias),
                "suggestion": f"建议统一为「{std}」",
            })
            start = idx + max(1, len(alias))

for raw in p["required"]:
    if "|" not in raw:
        continue
    trig, _, reqs_s = raw.partition("|")
    trig = trig.strip()
    reqs = [r.strip() for r in reqs_s.split(",") if r.strip()]
    if not trig or not reqs:
        continue
    hit = False
    if trig.startswith("re:"):
        try:
            hit = bool(re.search(trig[3:].strip(), txt))
        except re.error:
            hit = False
    else:
        hit = trig in txt
    if hit and not any(r in txt for r in reqs):
        req_warns.append({"trigger": trig, "missingItems": reqs})

matches.sort(key=lambda x: (x["start"], x["end"]))
summary = {"terms": 0, "banned": 0, "ai_flavor": 0, "jargon": 0, "required": len(req_warns)}
for m in matches:
    summary[m["kind"]] = summary.get(m["kind"], 0) + 1
print(json.dumps({"matches": matches, "requiredWarnings": req_warns, "summary": summary}, ensure_ascii=False))
`;

  return runInlinePythonJson(pyCode, payload);
}

/* ==================== Module X: 章节 ## 小节读取与按节精准插图 ==================== */

export async function getChapterSections(projectDir: string, chapterPath: string) {
  const target = assertInsideProject(path.resolve(projectDir), chapterPath);
  if (!(await exists(target))) {
    throw new Error(`章节文件不存在: ${target}`);
  }
  const content = await fs.readFile(target, 'utf8');
  const lines = content.split(/\r?\n/);
  const sections: ChapterSectionInfo[] = [];

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{2,3})\s+(.+)$/);
    if (!m) continue;
    let preview = '';
    for (let j = i + 1; j < lines.length; j++) {
      const nxt = lines[j].trim();
      if (nxt && !nxt.startsWith('#')) {
        preview = nxt.slice(0, 48);
        break;
      }
      if (nxt.startsWith('#')) break;
    }
    sections.push({
      lineNo: i + 1,
      heading: `${m[1]} ${m[2].trim()}`,
      preview,
    });
  }

  return {
    chapterPath: target,
    fileName: path.basename(target),
    sections,
  };
}

export async function insertFigureToChapter(params: {
  projectDir: string;
  chapterPath: string;
  imageRelPath: string;
  caption: string;
  insertMode?: 'end' | 'after_heading' | 'after_first_para';
  sectionLineNo?: number;
}) {
  const targetChapter = assertInsideProject(path.resolve(params.projectDir), params.chapterPath);
  if (!(await exists(targetChapter))) {
    throw new Error(`章节文件不存在: ${targetChapter}`);
  }
  const content = await fs.readFile(targetChapter, 'utf8');
  const cleanCaption = params.caption.replace(/[\[\]\r\n]/g, ' ').trim();
  const cleanSrc = params.imageRelPath.replace(/\\/g, '/').trim();
  if (content.includes(`(${cleanSrc})`)) {
    throw new Error(`该章节已引用图片 ${cleanSrc}，未重复插入。`);
  }

  const mdLine = `![${cleanCaption}](${cleanSrc})`;
  const mode = params.insertMode || 'end';

  if (mode === 'end' || !params.sectionLineNo || params.sectionLineNo < 1) {
    const snippet = `\n\n${mdLine}\n`;
    await fs.writeFile(targetChapter, content.replace(/\s*$/, '') + snippet, 'utf8');
    return { inserted: true, positionLabel: '章节末尾', fileName: path.basename(targetChapter) };
  }

  const lines = content.split(/\r?\n/);
  const headingIdx = Math.min(lines.length - 1, params.sectionLineNo - 1);
  let insertAt = headingIdx + 1;

  if (mode === 'after_first_para') {
    let seenPara = false;
    let cursor = headingIdx + 1;
    while (cursor < lines.length) {
      const t = lines[cursor].trim();
      if (/^#{1,6}\s+/.test(t)) break;
      if (t) {
        seenPara = true;
      } else if (seenPara) {
        break;
      }
      cursor++;
    }
    insertAt = cursor;
  }

  const block: string[] = [];
  if (insertAt > 0 && lines[insertAt - 1].trim() !== '') block.push('');
  block.push(mdLine);
  if (insertAt < lines.length && lines[insertAt].trim() !== '') block.push('');

  lines.splice(insertAt, 0, ...block);
  await fs.writeFile(targetChapter, lines.join('\n'), 'utf8');
  return {
    inserted: true,
    positionLabel: mode === 'after_heading' ? '小节标题下方' : '小节首段之后',
    fileName: path.basename(targetChapter),
  };
}
