import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PLUGIN_ROOT } from './context.js';
import {
  compareChapterNames,
  convertImageBufferToPng,
  extractFirstHeading,
  loadBookMeta,
  parseBookSourceFrontMatter,
  saveBookMeta,
  syncBookSourceFrontMatter,
} from './metadata.js';
import { readBlurbPackage } from './p3tools.js';
import type { VisualTheme } from './types.js';
import { assertInsideProject, exists, findHeadlessBrowserExecutable, generateThumbnailsBatch, isDir, resolvePythonCommand } from './utils.js';

export async function runInlinePythonJson<T = Record<string, unknown>>(pyCode: string, payload: unknown): Promise<T> {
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
    throw new Error(res.stderr || res.stdout || 'Python 工具执行失败');
  }
  return JSON.parse(res.stdout.trim()) as T;
}

/* ==================== Module P: 视觉资产上传、压缩与清理 ==================== */

export async function uploadVisualImage(params: {
  projectDir: string;
  imageBase64: string;
  fileName: string;
  kind: 'cover' | 'fig';
}) {
  const resolved = path.resolve(params.projectDir);
  const figsDir = path.join(resolved, 'drafts', 'figs');
  await fs.mkdir(figsDir, { recursive: true });

  const b64Match = params.imageBase64.match(/^data:([^;]+);base64,(.+)$/s);
  const b64Body = b64Match ? b64Match[2] : params.imageBase64;
  const buf = Buffer.from(b64Body, 'base64');
  if (buf.length === 0) {
    throw new Error('图片数据为空');
  }

  const rawExt = (path.extname(params.fileName || '') || '.png').toLowerCase();
  const allowed = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
  const srcExt = allowed.has(rawExt) ? rawExt : '.png';
  const baseStem = path.basename(params.fileName || 'image', path.extname(params.fileName || ''))
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'asset';

  const prefix =
    params.kind === 'cover' && !/^cover[-_]/i.test(baseStem) && !baseStem.startsWith('封面') ? 'cover_' : '';
  const targetExt = srcExt === '.webp' || srcExt === '.gif' ? '.png' : srcExt;
  let destName = `${prefix}${baseStem}${targetExt}`;
  let destPath = assertInsideProject(resolved, path.join('drafts', 'figs', destName));
  if (await exists(destPath)) {
    destName = `${prefix}${baseStem}_${Date.now().toString().slice(-5)}${targetExt}`;
    destPath = assertInsideProject(resolved, path.join('drafts', 'figs', destName));
  }

  if (srcExt === '.webp' || srcExt === '.gif') {
    await convertImageBufferToPng(buf, srcExt, destPath);
  } else {
    await fs.writeFile(destPath, buf);
  }

  if (params.kind === 'cover') {
    await syncBookSourceFrontMatter(resolved, path.join(resolved, 'book_source.md'), {
      cover: destPath,
    });
  }

  const st = await fs.stat(destPath);
  return {
    ok: true,
    fileName: destName,
    path: destPath,
    relToDrafts: `figs/${destName}`,
    sizeBytes: st.size,
  };
}

export async function optimizeProjectImages(params: {
  projectDir: string;
  maxWidth?: number;
}) {
  const resolved = path.resolve(params.projectDir);
  const maxDim = Math.max(800, Math.min(3000, Math.round(params.maxWidth || 1600)));

  const candidates: string[] = [];
  const figsDir = path.join(resolved, 'drafts', 'figs');
  if (await isDir(figsDir)) {
    const entries = await fs.readdir(figsDir);
    for (const f of entries) {
      if (/\.(png|jpe?g)$/i.test(f)) candidates.push(path.join(figsDir, f));
    }
  }
  const rootEntries = await fs.readdir(resolved).catch(() => [] as string[]);
  for (const f of rootEntries) {
    if (/^(?:cover|封面).*\.(png|jpe?g)$/i.test(f)) {
      candidates.push(path.join(resolved, f));
    }
  }

  if (candidates.length === 0) {
    return { optimizedCount: 0, totalBefore: 0, totalAfter: 0, savedBytes: 0, details: [] };
  }

  const pyCode = [
    'import io, json, os, sys',
    'from PIL import Image, ImageOps',
    'payload = json.loads(sys.stdin.read())',
    'max_dim = int(payload["max_dim"])',
    'details = []',
    'tot_before = 0',
    'tot_after = 0',
    'for p in payload["paths"]:',
    '    try:',
    '        before = os.path.getsize(p)',
    '        tot_before += before',
    '        ext = os.path.splitext(p)[1].lower()',
    '        with Image.open(p) as im0:',
    '            im = ImageOps.exif_transpose(im0)',
    '            w, h = im.size',
    '            limit = max_dim + 400 if "cover" in os.path.basename(p).lower() else max_dim',
    '            resized = False',
    '            if max(w, h) > limit:',
    '                scale = limit / float(max(w, h))',
    '                im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)',
    '                resized = True',
    '            buf = io.BytesIO()',
    '            if ext in (".jpg", ".jpeg"):',
    '                if im.mode != "RGB": im = im.convert("RGB")',
    '                im.save(buf, format="JPEG", quality=85, optimize=True)',
    '            else:',
    '                im.save(buf, format="PNG", optimize=True)',
    '            raw_bytes = buf.getvalue()',
    '            if len(raw_bytes) < before or resized:',
    '                if len(raw_bytes) <= before:',
    '                    with open(p, "wb") as fh: fh.write(raw_bytes)',
    '                    after = len(raw_bytes)',
    '                else:',
    '                    after = before',
    '            else:',
    '                after = before',
    '            tot_after += after',
    '            if after < before:',
    '                details.append({"name": os.path.basename(p), "before": before, "after": after, "saved": before - after})',
    '    except Exception:',
    '        pass',
    'print(json.dumps({"optimizedCount": len(details), "totalBefore": tot_before, "totalAfter": tot_after, "savedBytes": max(0, tot_before - tot_after), "details": details}, ensure_ascii=False))',
  ].join('\n');

  return runInlinePythonJson<{
    optimizedCount: number;
    totalBefore: number;
    totalAfter: number;
    savedBytes: number;
    details: Array<{ name: string; before: number; after: number; saved: number }>;
  }>(pyCode, { paths: candidates, max_dim: maxDim });
}

export async function cleanUnusedImages(params: {
  projectDir: string;
  filePaths: string[];
}) {
  const resolved = path.resolve(params.projectDir);
  const figsDir = path.resolve(resolved, 'drafts', 'figs');
  const meta = await loadBookMeta(resolved);
  const protectedAbs = new Set<string>();
  if (meta.flyleafImage) {
    protectedAbs.add(path.resolve(resolved, meta.flyleafImage).toLowerCase());
  }
  const bsPath = path.join(resolved, 'book_source.md');
  if (await exists(bsPath)) {
    const bsFm = parseBookSourceFrontMatter(await fs.readFile(bsPath, 'utf8').catch(() => ''));
    if (bsFm.cover) {
      protectedAbs.add(path.resolve(resolved, bsFm.cover).toLowerCase());
      protectedAbs.add(path.resolve(resolved, 'drafts', bsFm.cover).toLowerCase());
    }
    if (bsFm.flyleaf_image) {
      protectedAbs.add(path.resolve(resolved, bsFm.flyleaf_image).toLowerCase());
      protectedAbs.add(path.resolve(resolved, 'drafts', bsFm.flyleaf_image).toLowerCase());
    }
  }

  // 读取所有章节引用
  const draftsDir = path.join(resolved, 'drafts');
  const refNames = new Set<string>();
  if (await isDir(draftsDir)) {
    const dFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f));
    for (const f of dFiles) {
      const txt = await fs.readFile(path.join(draftsDir, f), 'utf8').catch(() => '');
      const matches = txt.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g);
      for (const m of matches) {
        refNames.add(path.basename(m[1].trim()).toLowerCase());
      }
    }
  }

  const deleted: string[] = [];
  let freedBytes = 0;

  for (const fp of params.filePaths) {
    const safe = assertInsideProject(resolved, fp);
    if (!safe.toLowerCase().startsWith(figsDir.toLowerCase() + path.sep)) {
      continue; // 只允许清理 drafts/figs/ 内文件
    }
    const base = path.basename(safe).toLowerCase();
    if (protectedAbs.has(safe.toLowerCase()) || refNames.has(base)) {
      continue;
    }
    if (await exists(safe)) {
      const st = await fs.stat(safe);
      await fs.unlink(safe);
      deleted.push(path.basename(safe));
      freedBytes += st.size;
    }
  }

  return { deletedCount: deleted.length, deleted, freedBytes };
}

/* ==================== Module R: 词表批量导入 & 跨项目配置复用 ==================== */

export async function batchImportWordlist(params: {
  projectDir: string;
  kind: 'sources' | 'roster' | 'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon';
  rawText: string;
}) {
  const resolved = path.resolve(params.projectDir);
  const fileMap = {
    sources: 'sources.txt',
    roster: 'roster.txt',
    terms: 'terms.txt',
    banned: 'banned.txt',
    required: 'required.txt',
    ai_flavor: 'ai_flavor.txt',
    jargon: 'jargon.txt',
  } as const;
  const targetPath = assertInsideProject(resolved, fileMap[params.kind]);
  const existingRaw = (await exists(targetPath)) ? await fs.readFile(targetPath, 'utf8') : '';
  const existingLines = existingRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const existingSet = new Set(existingLines.filter((l) => !l.startsWith('#')));

  const inputLines = params.rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  // 汇总待验证正则条目，调用 Python re.compile 预检
  const regexToVerify: string[] = [];
  const candidateRows: string[] = [];
  const errors: string[] = [];
  let skippedDuplicates = 0;

  for (let i = 0; i < inputLines.length; i++) {
    const line = inputLines[i];
    if (params.kind === 'sources') {
      const parts = line.split('|').map((s) => s.trim());
      if (parts.length < 2 || !parts[0]) {
        errors.push(`第 ${i + 1} 行格式不完整（需 "编号 | 事实陈述 | 来源 | 状态"）`);
        continue;
      }
      const norm = `${parts[0]} | ${parts[1]} | ${parts[2] || ''} | ${parts[3] || '待核实'}`;
      if (existingSet.has(norm)) { skippedDuplicates++; continue; }
      existingSet.add(norm);
      candidateRows.push(norm);
    } else if (params.kind === 'roster') {
      const parts = line.split('|').map((s) => s.trim());
      if (!parts[0]) continue;
      const status = parts[2] || '公开案例';
      if (/虚构|虚拟/.test(status)) {
        errors.push(`第 ${i + 1} 行含违禁状态「${status}」已被拦截`);
        continue;
      }
      const norm = `${parts[0]} | ${parts[1] || '第1章'} | ${status} | ${parts.slice(3).join(' | ')}`;
      if (existingSet.has(norm)) { skippedDuplicates++; continue; }
      existingSet.add(norm);
      candidateRows.push(norm);
    } else if (params.kind === 'terms') {
      const eq = line.indexOf('=');
      const norm = eq >= 0
        ? `${line.slice(0, eq).trim()}=${line.slice(eq + 1).split(/[,，]/).map((s) => s.trim()).filter(Boolean).join(',')}`
        : line;
      if (existingSet.has(norm)) { skippedDuplicates++; continue; }
      existingSet.add(norm);
      candidateRows.push(norm);
    } else if (params.kind === 'banned' || params.kind === 'ai_flavor' || params.kind === 'jargon') {
      if (line.startsWith('re:')) regexToVerify.push(line.slice(3).trim());
      if (existingSet.has(line)) { skippedDuplicates++; continue; }
      existingSet.add(line);
      candidateRows.push(line);
    } else if (params.kind === 'required') {
      if (!line.includes('|')) {
        errors.push(`第 ${i + 1} 行缺少 "|" 分隔符（需 "触发词 | 必备项1,必备项2"）`);
        continue;
      }
      const [trig, ...rest] = line.split('|');
      const trigClean = trig.trim();
      if (trigClean.startsWith('re:')) regexToVerify.push(trigClean.slice(3).trim());
      const norm = `${trigClean} | ${rest.join('|').trim()}`;
      if (existingSet.has(norm)) { skippedDuplicates++; continue; }
      existingSet.add(norm);
      candidateRows.push(norm);
    }
  }

  if (regexToVerify.length > 0) {
    const checkRes = await runInlinePythonJson<{ bad: string[] }>(
      'import json, re, sys\np = json.loads(sys.stdin.read())\nbad = []\nfor rx in p["patterns"]:\n    try:\n        re.compile(rx)\n    except re.error as e:\n        bad.append(f"{rx}: {e}")\nprint(json.dumps({"bad": bad}, ensure_ascii=False))',
      { patterns: regexToVerify },
    );
    if (checkRes.bad.length > 0) {
      throw new Error(`检测到无效 Python 正则表达式：${checkRes.bad.join('；')}`);
    }
  }

  if (candidateRows.length > 0) {
    const prefix = existingRaw && !existingRaw.endsWith('\n') ? '\n' : '';
    await fs.writeFile(targetPath, existingRaw + prefix + candidateRows.join('\n') + '\n', 'utf8');
  }

  return {
    addedCount: candidateRows.length,
    skippedDuplicates,
    errors,
  };
}

export async function cloneProjectConfig(params: {
  targetProjectDir: string;
  sourceProjectDir: string;
  includeWordlists: Array<'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon'>;
  includeMeta: boolean;
}) {
  const targetDir = path.resolve(params.targetProjectDir);
  const sourceDir = path.resolve(params.sourceProjectDir);
  if (!(await isDir(targetDir))) throw new Error(`目标项目不存在: ${targetDir}`);
  if (!(await isDir(sourceDir))) throw new Error(`源项目不存在: ${sourceDir}`);
  if (targetDir === sourceDir) throw new Error('源项目与目标项目不可为同一目录');

  const copiedFiles: string[] = [];
  for (const k of params.includeWordlists) {
    const fname = `${k}.txt`;
    const srcPath = path.join(sourceDir, fname);
    if (!(await exists(srcPath))) continue;
    const srcLines = (await fs.readFile(srcPath, 'utf8')).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    if (srcLines.length === 0) continue;

    const dstPath = assertInsideProject(targetDir, fname);
    const dstRaw = (await exists(dstPath)) ? await fs.readFile(dstPath, 'utf8') : '';
    const dstSet = new Set(dstRaw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')));
    const toAdd = srcLines.filter((l) => !dstSet.has(l));
    if (toAdd.length > 0) {
      const sep = dstRaw && !dstRaw.endsWith('\n') ? '\n' : '';
      await fs.writeFile(dstPath, dstRaw + sep + toAdd.join('\n') + '\n', 'utf8');
      copiedFiles.push(`${fname} (+${toAdd.length} 条)`);
    }
  }

  let syncedMeta = false;
  if (params.includeMeta) {
    const srcMeta = await loadBookMeta(sourceDir);
    await saveBookMeta(targetDir, {
      visualTheme: srcMeta.visualTheme,
      targetTotalChars: srcMeta.targetTotalChars,
      minChapterChars: srcMeta.minChapterChars,
      maxChapterChars: srcMeta.maxChapterChars,
    });
    syncedMeta = true;
  }

  return { copiedFiles, syncedMeta };
}

/* ==================== Module S: 宣发物料包与出版风金句卡片 ==================== */

export async function generatePromoKit(projectDir: string) {
  const resolved = path.resolve(projectDir);
  const meta = await loadBookMeta(resolved);
  const blurb = await readBlurbPackage(resolved);
  const title = meta.title || path.basename(resolved);
  const subtitle = meta.subtitle || '';
  const author = meta.author || '作者署名';

  const draftsDir = path.join(resolved, 'drafts');
  const chapterTitles: string[] = [];
  if (await isDir(draftsDir)) {
    const files = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (const f of files) {
      const raw = await fs.readFile(path.join(draftsDir, f), 'utf8').catch(() => '');
      chapterTitles.push(extractFirstHeading(raw, f.replace(/\.(md|txt)$/i, '')));
    }
  }

  const promoDir = path.join(resolved, 'exports', 'promo');
  await fs.mkdir(promoDir, { recursive: true });
  const outPath = assertInsideProject(resolved, path.join('exports', 'promo', 'promo-kit.md'));

  const content = [
    `# 《${title}》新书宣发物料套件`,
    '',
    `> 生成时间：${new Date().toISOString().slice(0, 10)} · 作者：${author}`,
    '',
    '## 1. 核心卖点与书脊/腰封槽位',
    '',
    `- **主书名**：《${title}》`,
    `- **副标题**：${subtitle || '（待补充一句行动式副标题）'}`,
    `- **一句话卖点（50字版）**：${blurb.blurb50 || '（建议先在 Stage 6「配套简介」填写 50 字版一句话卖点）'}`,
    `- **腰封 3 条核心推荐点**：`,
    `  1. 解决核心痛点：……`,
    `  2. 全书硬核方法框架：……`,
    `  3. 可直接落地的行动工具清单：……`,
    '',
    '## 2. 电商平台（京东/当当/豆瓣）详情页内容简介（200字版）',
    '',
    blurb.blurb200 || '（待补充 200 字版内容简介）',
    '',
    '### 作者简介（100字内）',
    '',
    blurb.authorBio100 || `${author}，专注于相关领域深度研究与实操方法拆解。`,
    '',
    '## 3. 全书核心章节目录亮点（用于推文与详情页目录展示）',
    '',
    ...(chapterTitles.length > 0 ? chapterTitles.map((t, i) => `- ${i + 1}. ${t}`) : ['- （暂无草稿章节）']),
    '',
    '## 4. 朋友圈 / 社群首发官宣文案模板',
    '',
    `历时打磨的新书《${title}》${subtitle ? `（${subtitle}）` : ''}终于可以和大家见面了！`,
    blurb.blurb50 ? blurb.blurb50 : '这本书不讲空洞大道理，全部围绕可落地的真实方法与结构拆解写成。',
    '如果你最近正被相关问题困扰，欢迎翻开目录第一章试试看。评论区聊聊你最期待哪一章！',
    '',
    '## 5. 60 秒短视频 / 播客新书领读开场白',
    '',
    `大家好，我是《${title}》的作者${author}。你有没有过这种体验……（此处接第1章开篇痛点场景）。在这本书里，我用 ${chapterTitles.length || 'N'} 个核心模块，帮你把问题彻底拆透。`,
    '',
  ].join('\n');

  await fs.writeFile(outPath, content, 'utf8');
  const st = await fs.stat(outPath);
  return {
    ok: true,
    path: outPath,
    fileName: 'exports/promo/promo-kit.md',
    sizeBytes: st.size,
  };
}

export async function renderQuoteCard(params: {
  projectDir: string;
  quoteText: string;
  authorNote?: string;
  visualTheme?: VisualTheme;
  includeFlyleafQr?: boolean;
}) {
  const resolved = path.resolve(params.projectDir);
  const text = params.quoteText.trim();
  if (!text) throw new Error('请输入要制作分享卡片的金句文本');

  const meta = await loadBookMeta(resolved);
  const theme = params.visualTheme || meta.visualTheme || 'copper';
  const title = meta.title || path.basename(resolved);
  const author = (params.authorNote || meta.author || '').trim();
  const qrPath =
    params.includeFlyleafQr && meta.flyleafImage
      ? path.isAbsolute(meta.flyleafImage)
        ? meta.flyleafImage
        : path.join(resolved, meta.flyleafImage)
      : '';

  const promoDir = path.join(resolved, 'exports', 'promo');
  await fs.mkdir(promoDir, { recursive: true });
  const fileName = `quote-card-${theme}-${Date.now().toString().slice(-6)}.png`;
  const outPath = assertInsideProject(resolved, path.join('exports', 'promo', fileName));

  const pdfAssetsDir = path.resolve(PLUGIN_ROOT, '..', 'book-pdf-style', 'skills', 'local-book-pdf-style', 'assets', 'fonts');

  const pyCode = [
    'import base64, io, json, os, sys',
    'from PIL import Image, ImageDraw, ImageFont',
    'payload = json.loads(sys.stdin.read())',
    'THEMES = {',
    '  "copper": {"bg": (250, 246, 240), "card": (255, 253, 249), "ink": (35, 35, 35), "accent": (167, 118, 56), "line": (198, 166, 125)},',
    '  "business": {"bg": (238, 242, 246), "card": (255, 255, 255), "ink": (28, 39, 51), "accent": (47, 93, 138), "line": (111, 147, 184)},',
    '  "warm": {"bg": (246, 239, 227), "card": (255, 252, 246), "ink": (44, 34, 26), "accent": (164, 113, 58), "line": (207, 165, 116)},',
    '  "magazine": {"bg": (247, 241, 236), "card": (255, 253, 250), "ink": (37, 31, 27), "accent": (176, 58, 46), "line": (138, 90, 43)},',
    '}',
    'th = THEMES.get(payload["theme"], THEMES["copper"])',
    'font_dir = payload["font_dir"]',
    'def pick_font(names, size):',
    '    for n in names:',
    '        p = os.path.join(font_dir, n) if not os.path.isabs(n) else n',
    '        if os.path.exists(p):',
    '            try: return ImageFont.truetype(p, size)',
    '            except Exception: pass',
    '    for sysf in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simsun.ttc", "C:/Windows/Fonts/simhei.ttf"):',
    '        if os.path.exists(sysf):',
    '            try: return ImageFont.truetype(sysf, size)',
    '            except Exception: pass',
    '    return ImageFont.load_default()',
    'f_quote = pick_font(["NotoSerifSC-Bold.ttf", "NotoSerifSC-Regular.ttf"], 48)',
    'f_meta = pick_font(["NotoSansSC-Regular.ttf"], 28)',
    'f_small = pick_font(["NotoSansSC-Regular.ttf"], 24)',
    'W, H = 1080, 1440',
    'img = Image.new("RGB", (W, H), th["bg"])',
    'draw = ImageDraw.Draw(img)',
    'draw.rounded_rectangle([72, 72, W-72, H-72], radius=36, fill=th["card"], outline=th["line"], width=3)',
    'draw.line([150, 210, W-150, 210], fill=th["line"], width=2)',
    'cx, cy = W//2, 210',
    'draw.polygon([(cx, cy-11), (cx+11, cy), (cx, cy+11), (cx-11, cy)], fill=th["card"], outline=th["accent"], width=3)',
    'draw.text((150, 142), f"《{payload[\'title\']}》 · 书摘金句", font=f_small, fill=th["accent"])',
    'quote_txt = payload["quote"]',
    'NO_LINE_START = set("。，、；：！？）》」』”’.,;:!?)")',
    'lines = []',
    'for para in quote_txt.splitlines():',
    '    cur = ""',
    '    for ch in para:',
    '        cand = cur + ch',
    '        limit = (W - 270) if ch in NO_LINE_START else (W - 310)',
    '        if cur and draw.textlength(cand, font=f_quote) > limit and ch not in NO_LINE_START:',
    '            lines.append(cur)',
    '            cur = ch',
    '        elif cur and draw.textlength(cand, font=f_quote) > (W - 260):',
    '            lines.append(cur)',
    '            cur = ch',
    '        else:',
    '            cur = cand',
    '    if cur: lines.append(cur)',
    '    if not para: lines.append("")',
    'y = 310',
    'for ln in lines[:12]:',
    '    draw.text((150, y), ln, font=f_quote, fill=th["ink"])',
    '    y += 76',
    'draw.line([150, H-300, W-150, H-300], fill=th["line"], width=2)',
    'foot = f"— {payload[\'author\']}" if payload["author"] else f"— 《{payload[\'title\']}》"',
    'draw.text((150, H-250), foot, font=f_meta, fill=th["ink"])',
    'draw.text((150, H-198), "非虚构畅销书创作工坊 · 出版美学卡片", font=f_small, fill=th["accent"])',
    'qr_p = payload.get("qr_path", "")',
    'if qr_p and os.path.exists(qr_p):',
    '    try:',
    '        with Image.open(qr_p) as qim:',
    '            qim = qim.convert("RGB").resize((150, 150))',
    '            img.paste(qim, (W - 150 - 150, H - 270))',
    '    except Exception:',
    '        pass',
    'img.save(payload["out_path"], "PNG", optimize=True)',
    'prev = img.copy(); prev.thumbnail((420, 560))',
    'buf = io.BytesIO(); prev.save(buf, format="PNG")',
    'print(json.dumps({"outPath": payload["out_path"], "dataUrl": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")}))',
  ].join('\n');

  const res = await runInlinePythonJson<{ outPath: string; dataUrl: string }>(pyCode, {
    theme,
    font_dir: pdfAssetsDir,
    title,
    quote: text,
    author,
    qr_path: qrPath,
    out_path: outPath,
  });
  const st = await fs.stat(outPath);
  return {
    ok: true,
    fileName: `exports/promo/${fileName}`,
    path: res.outPath,
    sizeBytes: st.size,
    dataUrl: res.dataUrl,
  };
}

/* ==================== Module Z: SVG Retina 2x 信息图渲染 & 全书配图总览拼图 ==================== */

export async function renderSvgFigure(params: {
  projectDir: string;
  outputName: string;
  svgCode?: string;
  svgPath?: string;
  width?: number;
  height?: number;
  dpr?: number;
  forceWhiteBg?: boolean;
}) {
  const resolved = path.resolve(params.projectDir);
  if (!(await isDir(resolved))) {
    throw new Error(`项目目录不存在: ${resolved}`);
  }

  const figsDir = path.join(resolved, 'drafts', 'figs');
  await fs.mkdir(figsDir, { recursive: true });

  let rawSvg = (params.svgCode || '').trim();
  let sourceSvgFile = '';
  if (!rawSvg && params.svgPath) {
    const safeSrc = assertInsideProject(resolved, params.svgPath);
    if (!(await exists(safeSrc))) {
      throw new Error(`找不到源 SVG 文件: ${safeSrc}`);
    }
    rawSvg = (await fs.readFile(safeSrc, 'utf8')).trim();
    sourceSvgFile = safeSrc;
  }
  if (!rawSvg || !/<svg[\s>]/i.test(rawSvg)) {
    throw new Error('请提供有效的 SVG 源码或 SVG 文件路径（需包含 <svg> 根元素）');
  }

  const rawStem = path.basename(params.outputName.trim() || 'figure', path.extname(params.outputName.trim() || 'figure'))
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'figure';
  const pngOut = assertInsideProject(resolved, path.join('drafts', 'figs', `${rawStem}.png`));
  const svgOut = sourceSvgFile || assertInsideProject(resolved, path.join('drafts', 'figs', `${rawStem}.svg`));

  await fs.writeFile(svgOut, rawSvg, 'utf8');

  const targetW = Math.max(600, Math.min(3200, Math.round(params.width ?? 1600)));
  const targetH = Math.max(400, Math.min(2400, Math.round(params.height ?? 1200)));
  const dpr = Math.max(1, Math.min(3, Math.round(params.dpr ?? 2)));
  const vpW = Math.max(300, Math.round(targetW / dpr));
  const vpH = Math.max(200, Math.round(targetH / dpr));
  const bg = params.forceWhiteBg === false ? 'transparent' : '#FFFFFF';

  const browserExe = await findHeadlessBrowserExecutable();
  if (!browserExe) {
    throw new Error(
      `SVG 已保存至 ${path.relative(resolved, svgOut)}，但本机未找到 Chrome / Edge 浏览器，无法执行 Retina 2x 截图导出 PNG。`,
    );
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bsb-svg-'));
  const htmlPath = path.join(tmpDir, 'render.html');
  const htmlDoc = [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head><meta charset="UTF-8"><style>',
    `html,body{margin:0;padding:0;width:100vw;height:100vh;background:${bg};display:flex;align-items:center;justify-content:center;overflow:hidden}`,
    `svg{width:100%;height:100%;max-width:100%;max-height:100%;display:block;background:${bg}}`,
    '</style></head>',
    `<body>${rawSvg}</body>`,
    '</html>',
  ].join('');
  await fs.writeFile(htmlPath, htmlDoc, 'utf8');

  try {
    const fileUrl = pathToFileURL(htmlPath).href;
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      `--force-device-scale-factor=${dpr}`,
      `--window-size=${vpW},${vpH}`,
      `--screenshot=${pngOut}`,
      fileUrl,
    ];
    const runRes = await new Promise<{ code: number; stderr: string }>((resolve) => {
      const child = spawn(browserExe, args, { windowsHide: true });
      let stderr = '';
      child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
      child.on('error', (err) => resolve({ code: 1, stderr: String(err) }));
      child.on('close', (code) => resolve({ code: code ?? 1, stderr }));
    });
    if (runRes.code !== 0 || !(await exists(pngOut))) {
      throw new Error(`无头浏览器导出 PNG 失败: ${runRes.stderr.slice(0, 300)}`);
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }

  const st = await fs.stat(pngOut);
  const thumbs = await generateThumbnailsBatch([pngOut], 720);
  const th = thumbs[pngOut];
  return {
    ok: true,
    pngPath: pngOut,
    svgPath: svgOut,
    relToDrafts: `figs/${rawStem}.png`,
    relSvgToDrafts: `figs/${rawStem}.svg`,
    width: th?.width ?? targetW,
    height: th?.height ?? targetH,
    dpr,
    sizeBytes: st.size,
    dataUrl: th?.dataUrl || null,
  };
}

export async function composeFiguresOverview(params: {
  projectDir: string;
  filePaths?: string[];
  outputPath?: string;
  cols?: number;
}) {
  const resolved = path.resolve(params.projectDir);
  if (!(await isDir(resolved))) {
    throw new Error(`项目目录不存在: ${resolved}`);
  }
  const figsDir = path.join(resolved, 'drafts', 'figs');
  let targetFiles: string[] = [];
  if (params.filePaths && params.filePaths.length > 0) {
    for (const fp of params.filePaths) {
      const safe = assertInsideProject(resolved, fp);
      if (/\.(png|jpe?g|webp)$/i.test(safe) && (await exists(safe))) {
        targetFiles.push(safe);
      }
    }
  } else if (await isDir(figsDir)) {
    const entries = (await fs.readdir(figsDir)).sort(compareChapterNames);
    for (const f of entries) {
      if (!/\.(png|jpe?g|webp)$/i.test(f)) continue;
      if (/^(?:cover|flyleaf|overview|封面|扉页|总览)/i.test(f)) continue;
      targetFiles.push(path.join(figsDir, f));
    }
  }
  if (targetFiles.length === 0) {
    throw new Error('drafts/figs/ 下尚未找到可用于拼图的章节 PNG/JPG 插图');
  }

  const outAbs = assertInsideProject(resolved, params.outputPath?.trim() || 'overview_figs.png');
  const cols = Math.max(1, Math.min(4, Math.round(params.cols ?? (targetFiles.length <= 2 ? targetFiles.length : 3))));
  const meta = await loadBookMeta(resolved);
  const bookTitle = meta.title ? `《${meta.title}》` : path.basename(resolved);

  const pyCode = [
    'import base64, io, json, math, os, sys',
    'from PIL import Image, ImageDraw, ImageFont',
    'payload = json.loads(sys.stdin.read())',
    'paths = payload["paths"]',
    'cols = max(1, int(payload["cols"]))',
    'rows = math.ceil(len(paths) / cols)',
    'cell_w, cell_h, gap, pad = 640, 520, 28, 36',
    'header_h = 84',
    'W = pad * 2 + cols * cell_w + (cols - 1) * gap',
    'H = pad * 2 + header_h + rows * cell_h + (rows - 1) * gap',
    'canvas = Image.new("RGB", (W, H), "#FAF7F2")',
    'draw = ImageDraw.Draw(canvas)',
    'def pick_font(size):',
    '    for p in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"):',
    '        if os.path.exists(p):',
    '            try: return ImageFont.truetype(p, size)',
    '            except Exception: pass',
    '    return ImageFont.load_default()',
    'f_title = pick_font(28)',
    'f_cap = pick_font(18)',
    'f_sub = pick_font(15)',
    'draw.text((pad, pad + 6), f"{payload[\'title\']} 全书章节插图总览（共 {len(paths)} 张）", font=f_title, fill="#1F2326")',
    'draw.text((pad, pad + 44), "出版视觉一致性检视：构图节奏 · 白底融纸 · 字体层级 · 配色克制", font=f_sub, fill="#766F69")',
    'draw.line([pad, pad + header_h - 10, W - pad, pad + header_h - 10], fill="#D9D0C5", width=2)',
    'for idx, p in enumerate(paths):',
    '    r, c = divmod(idx, cols)',
    '    x0 = pad + c * (cell_w + gap)',
    '    y0 = pad + header_h + r * (cell_h + gap)',
    '    draw.rounded_rectangle([x0, y0, x0 + cell_w, y0 + cell_h], radius=14, fill="#FFFFFF", outline="#E2D9CE", width=2)',
    '    try:',
    '        with Image.open(p) as im0:',
    '            im = im0.convert("RGB")',
    '            iw, ih = im.size',
    '            box_w, box_h = cell_w - 28, cell_h - 68',
    '            scale = min(box_w / float(iw), box_h / float(ih))',
    '            nw, nh = max(1, int(iw * scale)), max(1, int(ih * scale))',
    '            im = im.resize((nw, nh), Image.Resampling.LANCZOS)',
    '            px = x0 + (cell_w - nw) // 2',
    '            py = y0 + 14 + (box_h - nh) // 2',
    '            canvas.paste(im, (px, py))',
    '            meta_txt = f"{idx + 1:02d}. {os.path.basename(p)}  ({iw}×{ih})"',
    '    except Exception:',
    '        meta_txt = f"{idx + 1:02d}. {os.path.basename(p)}  (读取失败)"',
    '    draw.text((x0 + 16, y0 + cell_h - 38), meta_txt[:48], font=f_cap, fill="#2F241D")',
    'canvas.save(payload["out_path"], "PNG", optimize=True)',
    'prev = canvas.copy(); prev.thumbnail((960, 960))',
    'buf = io.BytesIO(); prev.save(buf, format="PNG")',
    'print(json.dumps({"width": W, "height": H, "dataUrl": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")}))',
  ].join('\n');

  const res = await runInlinePythonJson<{ width: number; height: number; dataUrl: string }>(pyCode, {
    paths: targetFiles,
    cols,
    title: bookTitle,
    out_path: outAbs,
  });
  const st = await fs.stat(outAbs);
  return {
    ok: true,
    outPath: outAbs,
    relPath: path.relative(resolved, outAbs).replace(/\\/g, '/'),
    count: targetFiles.length,
    width: res.width,
    height: res.height,
    sizeBytes: st.size,
    dataUrl: res.dataUrl,
  };
}
