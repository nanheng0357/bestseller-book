import fs from 'node:fs/promises';
import path from 'node:path';
import { compareChapterNames, extractFirstHeading } from './metadata.js';
import { runInlinePythonJson } from './p6tools.js';
import type {
  DerivativeAssetsResult,
  OralScriptAsset,
  PromoCardAsset,
  StyleDiagnosticsResult,
} from './types.js';
import { exists, generateThumbnailsBatch, isDir } from './utils.js';

/* ==================== Module Z2: 跨章重复表达查重与全书高频套话挖掘 ==================== */

export async function analyzeStyleDiagnostics(projectDir: string): Promise<StyleDiagnosticsResult> {
  const resolved = path.resolve(projectDir);
  if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
  const draftsDir = path.join(resolved, 'drafts');
  if (!(await isDir(draftsDir))) {
    return {
      totalParagraphs: 0,
      duplicatePairs: [],
      topPhrases: [],
      checkedAt: new Date().toISOString(),
    };
  }

  const chFiles = (await fs.readdir(draftsDir))
    .filter((f) => /\.(md|txt)$/i.test(f))
    .sort(compareChapterNames);
  const chapters: Array<{ file: string; path: string; text: string }> = [];
  for (const cf of chFiles) {
    const fp = path.join(draftsDir, cf);
    const text = await fs.readFile(fp, 'utf8').catch(() => '');
    chapters.push({ file: cf, path: fp, text });
  }

  const readRules = async (fname: string) => {
    const p = path.join(resolved, fname);
    if (!(await exists(p))) return [] as string[];
    return (await fs.readFile(p, 'utf8'))
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'))
      .map((l) => (l.startsWith('re:') ? l.slice(3).trim() : l.split(/[=|]/)[0].trim()));
  };
  const knownWords = Array.from(
    new Set([
      ...(await readRules('ai_flavor.txt')),
      ...(await readRules('banned.txt')),
      ...(await readRules('terms.txt')),
    ]),
  ).filter(Boolean);

  const pyCode = `
import json, re, sys
p = json.loads(sys.stdin.read())
known = set(p.get("known", []))
paras = []
strip_re = re.compile(r'【S(?:-new-\\d+|\\d+)】|\\[待核实\\]|\\*\\*|\\x60|!\\[[^\\]]*\\]\\([^)]*\\)')

for ch in p["chapters"]:
    lines = ch["text"].splitlines()
    for idx, raw in enumerate(lines, start=1):
        t = raw.strip()
        if not t or t.startswith("#") or t.startswith("|") or t.startswith("!["):
            continue
        if t.startswith("!>"):
            t = t[2:].strip()
        elif t.startswith(">"):
            t = t[1:].strip()
        clean = strip_re.sub("", t)
        compact = re.sub(r'[\\s，。！？；：、“”‘’（）()《》—,.!?;:\\-]+', "", clean)
        if len(compact) < 26:
            continue
        grams = {compact[i:i+3] for i in range(len(compact) - 2)}
        if not grams:
            continue
        paras.append({
            "file": ch["file"],
            "path": ch["path"],
            "lineNo": idx,
            "snippet": clean[:90],
            "compact": compact,
            "grams": grams,
        })

dup_pairs = []
n = len(paras)
for i in range(n):
    gi = paras[i]["grams"]
    li = len(paras[i]["compact"])
    for j in range(i + 1, n):
        lj = len(paras[j]["compact"])
        if max(li, lj) > min(li, lj) * 2.2:
            continue
        gj = paras[j]["grams"]
        inter = len(gi & gj)
        if inter < 8:
            continue
        union = len(gi | gj)
        sim = inter / union if union else 0.0
        if sim >= 0.52:
            dup_pairs.append({
                "fileA": paras[i]["file"],
                "pathA": paras[i]["path"],
                "lineA": paras[i]["lineNo"],
                "snippetA": paras[i]["snippet"],
                "fileB": paras[j]["file"],
                "pathB": paras[j]["path"],
                "lineB": paras[j]["lineNo"],
                "snippetB": paras[j]["snippet"],
                "similarity": round(sim, 3),
                "sameFile": paras[i]["file"] == paras[j]["file"],
            })

dup_pairs.sort(key=lambda x: (-x["similarity"], x["fileA"], x["lineA"]))
dup_pairs = dup_pairs[:25]

# 高频口头禅与常见过渡套话统计
cand_phrases = [
    "换句话说", "本质上", "值得注意的是", "事实上", "毫无疑问", "显而易见",
    "换个角度", "归根结底", "某种程度上", "不得不承认", "说白了", "简而言之",
    "更进一步说", "不可否认", "从某种意义上", "在某种意义上", "由此可见",
    "实际上", "更重要的是", "关键在于", "往往意味着", "你会发现", "很多人以为",
    "但现实是", "真相是", "之所以", "换言之", "与此同时", "反过来", "正因如此"
]
phrase_stats = []
for ph in cand_phrases:
    total = 0
    ch_count = 0
    samples = []
    for ch in p["chapters"]:
        c = ch["text"].count(ph)
        if c > 0:
            total += c
            ch_count += 1
            if len(samples) < 3:
                for ln in ch["text"].splitlines():
                    if ph in ln:
                        samples.append(f"{ch['file']}: {ln.strip()[:55]}")
                        break
    if total >= 2:
        phrase_stats.append({
            "phrase": ph,
            "count": total,
            "chaptersCount": ch_count,
            "samples": samples,
            "inWordlist": ph in known,
        })

phrase_stats.sort(key=lambda x: (-x["count"], -x["chaptersCount"], x["phrase"]))
print(json.dumps({
    "totalParagraphs": n,
    "duplicatePairs": dup_pairs,
    "topPhrases": phrase_stats[:20],
}, ensure_ascii=False))
`;

  const parsed = await runInlinePythonJson<{
    totalParagraphs: number;
    duplicatePairs: StyleDiagnosticsResult['duplicatePairs'];
    topPhrases: StyleDiagnosticsResult['topPhrases'];
  }>(pyCode, { chapters, known: knownWords });

  return {
    ...parsed,
    checkedAt: new Date().toISOString(),
  };
}

/* ==================== Module Z3: sources / roster 行删除与清理未引用来源 ==================== */

export async function modifyRegistryRecord(params: {
  projectDir: string;
  kind: 'sources' | 'roster';
  action: 'delete' | 'clean_unused';
  lineNo?: number;
}) {
  const resolved = path.resolve(params.projectDir);
  const fileName = params.kind === 'sources' ? 'sources.txt' : 'roster.txt';
  const target = path.join(resolved, fileName);
  if (!(await exists(target))) {
    throw new Error(`文件不存在: ${fileName}`);
  }
  const raw = await fs.readFile(target, 'utf8');
  const lines = raw.split(/\r?\n/);

  if (params.action === 'delete') {
    if (!params.lineNo || params.lineNo < 1 || params.lineNo > lines.length) {
      throw new Error(`无效行号: ${params.lineNo}`);
    }
    lines.splice(params.lineNo - 1, 1);
    await fs.writeFile(target, lines.join('\n'), 'utf8');
    return { removedCount: 1, removedIds: [] as string[] };
  }

  if (params.kind !== 'sources') {
    throw new Error('仅 sources.txt 支持清理未引用来源');
  }

  // 扫描 drafts/ 中所有已引用 Sxxx
  const citedSet = new Set<string>();
  const draftsDir = path.join(resolved, 'drafts');
  if (await isDir(draftsDir)) {
    const chFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f));
    for (const cf of chFiles) {
      const txt = await fs.readFile(path.join(draftsDir, cf), 'utf8').catch(() => '');
      const re = /【[Ss](\d+)】/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(txt)) !== null) {
        citedSet.add(`S${String(Number(m[1])).padStart(3, '0')}`);
      }
    }
  }

  const nextLines: string[] = [];
  const removedIds: string[] = [];
  for (const ln of lines) {
    const t = ln.trim();
    if (!t || t.startsWith('#')) {
      nextLines.push(ln);
      continue;
    }
    const firstCol = t.split('|')[0]?.trim() || '';
    const numMatch = firstCol.match(/(\d+)/);
    const normId = numMatch ? `S${String(Number(numMatch[1])).padStart(3, '0')}` : firstCol;
    if (!citedSet.has(normId)) {
      removedIds.push(firstCol || normId);
    } else {
      nextLines.push(ln);
    }
  }

  if (removedIds.length > 0) {
    await fs.writeFile(target, nextLines.join('\n'), 'utf8');
  }
  return { removedCount: removedIds.length, removedIds };
}

/* ==================== Module Z4: 口播逐字稿与宣发金句卡衍生资产扫描 ==================== */

export async function scanDerivativeAssets(projectDir: string): Promise<DerivativeAssetsResult> {
  const resolved = path.resolve(projectDir);
  if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);

  const draftsDir = path.join(resolved, 'drafts');
  const draftFiles = (await isDir(draftsDir))
    ? (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames)
    : [];
  const stemToChap = new Map<string, string>();
  for (const df of draftFiles) {
    stemToChap.set(df.replace(/\.(md|txt)$/i, ''), df);
  }

  const oralDir = path.join(resolved, 'exports', 'oral-scripts');
  const oralScripts: OralScriptAsset[] = [];
  const coveredChaps = new Set<string>();
  if (await isDir(oralDir)) {
    const files = (await fs.readdir(oralDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort();
    for (const f of files) {
      const fp = path.join(oralDir, f);
      const st = await fs.stat(fp).catch(() => null);
      if (!st || !st.isFile()) continue;
      const content = await fs.readFile(fp, 'utf8').catch(() => '');
      const chars = content.replace(/\s+/g, '').length;
      const stem = f.replace(/-oral\.(md|txt)$/i, '').replace(/\.(md|txt)$/i, '');
      const matched = stemToChap.get(stem);
      if (matched) coveredChaps.add(matched);
      oralScripts.push({
        file: f,
        path: fp,
        stem,
        title: extractFirstHeading(content, stem),
        chars,
        estimatedMinutes: Math.max(0.5, Math.round((chars / 240) * 10) / 10),
        matchedChapter: matched,
        mtime: st.mtime.toISOString(),
      });
    }
  }

  const promoDir = path.join(resolved, 'exports', 'promo');
  const promoCardsRaw: Array<{ file: string; path: string; sizeBytes: number }> = [];
  if (await isDir(promoDir)) {
    const files = (await fs.readdir(promoDir)).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
    for (const f of files) {
      const fp = path.join(promoDir, f);
      const st = await fs.stat(fp).catch(() => null);
      if (st?.isFile()) promoCardsRaw.push({ file: f, path: fp, sizeBytes: st.size });
    }
  }
  const thumbs = promoCardsRaw.length > 0 ? await generateThumbnailsBatch(promoCardsRaw.map((c) => c.path), 360) : {};
  const promoCards: PromoCardAsset[] = promoCardsRaw.map((c) => ({
    ...c,
    thumbUrl: thumbs[c.path]?.dataUrl || null,
  }));

  const promoKitInExports = path.join(promoDir, 'promo-kit.md');
  const promoKitRoot = path.join(resolved, 'promo-kit.md');
  const hasExportsPromo = await exists(promoKitInExports);
  const hasRootPromo = await exists(promoKitRoot);
  const promoKitPath = hasExportsPromo ? promoKitInExports : promoKitRoot;
  return {
    oralScripts,
    promoCards,
    hasPromoKit: hasExportsPromo || hasRootPromo,
    promoKitPath,
    totalChapters: draftFiles.length,
    coveredOralCount: coveredChaps.size,
  };
}

export async function verifyEbookDeliverable(
  projectDir: string,
  filePath: string,
  expectStripped = true,
) {
  const { spawn } = await import('node:child_process');
  const { PLUGIN_ROOT } = await import('./context.js');
  const { assertInsideProject, resolvePythonCommand } = await import('./utils.js');
  const resolved = path.resolve(projectDir);
  const target = assertInsideProject(resolved, filePath);
  if (!(await exists(target))) throw new Error(`电子书文件不存在: ${target}`);

  const scriptPath = path.join(PLUGIN_ROOT, 'shared', 'bin', 'verify_ebooks.py');
  if (!(await exists(scriptPath))) throw new Error(`找不到校验脚本: ${scriptPath}`);
  const pyCmd = await resolvePythonCommand();
  const args = [scriptPath, target, '--json'];
  const draftsDir = path.join(resolved, 'drafts');
  if (await isDir(draftsDir)) args.push('--drafts', draftsDir);
  if (expectStripped) args.push('--expect-stripped');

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
  if (!runRes.stdout.trim()) throw new Error(runRes.stderr || '电子书校验脚本未返回结果');
  return JSON.parse(runRes.stdout.trim()) as Record<string, unknown>;
}
