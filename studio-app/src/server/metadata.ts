import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BookMeta, NamingCandidate, VisualTheme } from './types.js';
import { exists, resolvePythonCommand } from './utils.js';

export function parseStatusMarkdown(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);
  const fieldMap: Array<[string, RegExp]> = [
    ['project', /^[-*]\s*项目[：:]\s*(.+)$/],
    ['author', /^[-*]\s*作者[：:]\s*(.+)$/],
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

export function inferLockedVersion(statusParsed: Record<string, string>, statusRaw: string): 'v1' | 'v2' | undefined {
  const hints = [statusParsed.stage || '', statusParsed.notes || '', statusRaw.slice(0, 600)].join('\n');
  if (/版本锁定\s*[:：]?\s*V1\b|\bV1\b\s*经典版|\(V1\)|（V1）/i.test(hints)) return 'v1';
  if (/版本锁定\s*[:：]?\s*V2\b|\bV2\b\s*四源融合|\(V2\)|（V2）/i.test(hints)) return 'v2';
  return undefined;
}

export function inferStageId(stageText: string, artifacts: Record<string, boolean>, draftCount: number, briefCount: number): string {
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

export function countEffectiveChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

export function extractFirstHeading(text: string, fallbackName: string): string {
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    return line.replace(/^#+\s*/, '').trim();
  }
  return fallbackName;
}

export function getChapterSortTuple(name: string): [number, number, string] {
  const base = path.basename(name);
  if (/^(?:序言?|自序|前言|引言|导言|preface|intro)/i.test(base)) {
    return [0, 0, base];
  }
  if (/^(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i.test(base)) {
    return [2, 0, base];
  }
  const chMatch = base.match(/第\s*(\d+)\s*[章讲课节回]/) || base.match(/^(\d+)(?:[-_.\s]|$)/);
  if (chMatch) {
    return [1, Number(chMatch[1]), base];
  }
  return [1, 99999, base];
}

export function compareChapterNames(a: string, b: string): number {
  const [ga, na, sa] = getChapterSortTuple(a);
  const [gb, nb, sb] = getChapterSortTuple(b);
  if (ga !== gb) return ga - gb;
  if (na !== nb) return na - nb;
  return sa.localeCompare(sb, 'zh-CN');
}

export function getChapterShortLabel(fileName: string, index: number): string {
  const base = path.basename(fileName);
  if (/^(?:序言?|自序|前言|引言|导言|preface|intro)/i.test(base)) return '序';
  if (/^(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i.test(base)) return '跋';
  const chMatch = base.match(/第\s*(\d+)\s*[章讲课节回]/) || base.match(/^(\d+)(?:[-_.\s]|$)/);
  if (chMatch) return String(Number(chMatch[1]));
  return String(index + 1);
}

export function getChapterSemanticKey(fileName: string): string | null {
  const base = path.basename(fileName);
  if (/^(?:序言?|自序|前言|引言|导言|preface|intro)/i.test(base)) return 'preface';
  if (/^(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i.test(base)) return 'epilogue';
  const chMatch = base.match(/第\s*(\d+)\s*[章讲课节回]/) || base.match(/^(\d+)(?:[-_.\s]|$)/);
  if (chMatch) return `ch:${Number(chMatch[1])}`;
  return null;
}

export function sortToneReportFiles(report: unknown): unknown {
  if (!report || typeof report !== 'object') return report;
  const obj = report as { files?: Array<{ file?: string }> };
  if (!Array.isArray(obj.files)) return report;
  return {
    ...obj,
    files: [...obj.files].sort((a, b) => compareChapterNames(a.file || '', b.file || '')),
  };
}


export function parseBookSourceFrontMatter(content: string): Record<string, string> {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
      try {
        const decoded = JSON.parse(v);
        v = decoded !== null && decoded !== undefined ? String(decoded) : '';
      } catch {
        v = v.slice(1, -1);
      }
    } else if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) {
      v = v.slice(1, -1);
    }
    if (v) meta[k] = v;
  }
  return meta;
}


export async function parseNamingCandidates(projectDir: string, rootFiles: string[]): Promise<NamingCandidate[]> {
  const file = rootFiles.find((f) => /书名|naming|title/i.test(f) && /\.(md|txt)$/i.test(f));
  if (!file) return [];
  const raw = await fs.readFile(path.join(projectDir, file), 'utf8').catch(() => '');
  if (!raw) return [];
  const results: NamingCandidate[] = [];
  const seen = new Set<string>();
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    const m = ln.match(/《([^《》\n]{2,36})》/);
    if (!m) continue;
    const inside = m[1].trim();
    if (/选题立项|写作规范|交付说明|审稿报告/.test(inside)) continue;
    let title = inside;
    let subtitle = '';
    const colonMatch = inside.match(/^(.+?)[：:](.+)$/);
    if (colonMatch) {
      title = colonMatch[1].trim();
      subtitle = colonMatch[2].trim();
    } else {
      const nextSub = (lines[i + 1] || '').trim().match(/^[-*•]?\s*副标题[：:]\s*(.+)$/);
      if (nextSub) subtitle = nextSub[1].trim();
    }
    const key = `${title}|${subtitle}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let sellingPoint = '';
    const afterTitle = ln.slice((m.index ?? 0) + m[0].length).replace(/^[\s—\-–:：|·]+/, '').trim();
    if (afterTitle && afterTitle.length <= 80 && !afterTitle.startsWith('#')) {
      sellingPoint = afterTitle;
    } else {
      for (let j = i + 1; j <= Math.min(lines.length - 1, i + 3); j++) {
        const subLn = lines[j].trim();
        const spMatch = subLn.match(/^[-*•]?\s*(?:一句话卖点|核心卖点|卖点)[：:]\s*(.+)$/);
        if (spMatch) {
          sellingPoint = spMatch[1].trim();
          break;
        }
      }
    }
    results.push({ title, subtitle, sellingPoint });
    if (results.length >= 10) break;
  }
  return results;
}

export function normalizePartLead(raw: unknown): string[] | undefined {
  if (typeof raw === 'string') {
    const paras = raw
      .split(/\r?\n\s*\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    return paras.length > 0 ? paras : undefined;
  }
  if (Array.isArray(raw)) {
    const paras = raw
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
    return paras.length > 0 ? paras : undefined;
  }
  return undefined;
}

export async function loadBookMeta(projectDir: string): Promise<BookMeta> {
  const metaPath = path.join(projectDir, 'book-meta.json');
  if (!(await exists(metaPath))) return {};
  try {
    const raw = await fs.readFile(metaPath, 'utf8');
    const parsed = JSON.parse(raw) as BookMeta;
    const parts = Array.isArray(parsed.parts)
      ? parsed.parts
          .filter((p) => p && typeof p.title === 'string' && p.title.trim())
          .map((p) => {
            const lead = normalizePartLead((p as { lead?: unknown }).lead);
            return {
              title: p.title.trim(),
              chapters: Array.isArray(p.chapters) ? p.chapters.filter((c) => typeof c === 'string' && c.trim()) : [],
              ...(lead ? { lead } : {}),
            };
          })
      : undefined;
    const validTheme: VisualTheme | undefined =
      parsed.visualTheme && ['copper', 'business', 'warm', 'magazine'].includes(parsed.visualTheme)
        ? parsed.visualTheme
        : undefined;
    const reviewChecklist =
      parsed.reviewChecklist && typeof parsed.reviewChecklist === 'object' && !Array.isArray(parsed.reviewChecklist)
        ? Object.fromEntries(
            Object.entries(parsed.reviewChecklist).map(([k, v]) => [k, Boolean(v)]),
          )
        : undefined;
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : '',
      author: typeof parsed.author === 'string' ? parsed.author : '',
      flyleafImage: typeof parsed.flyleafImage === 'string' ? parsed.flyleafImage : '',
      flyleafCaption: typeof parsed.flyleafCaption === 'string' ? parsed.flyleafCaption : '',
      parts,
      targetTotalChars: typeof parsed.targetTotalChars === 'number' && parsed.targetTotalChars > 0 ? parsed.targetTotalChars : undefined,
      minChapterChars: typeof parsed.minChapterChars === 'number' && parsed.minChapterChars > 0 ? parsed.minChapterChars : undefined,
      maxChapterChars: typeof parsed.maxChapterChars === 'number' && parsed.maxChapterChars > 0 ? parsed.maxChapterChars : undefined,
      visualTheme: validTheme,
      reviewChecklist,
    };
  } catch {
    return {};
  }
}

export async function saveBookMeta(projectDir: string, patch: BookMeta) {
  const metaPath = path.join(projectDir, 'book-meta.json');
  const prev = await loadBookMeta(projectDir);
  const cleanParts = patch.parts !== undefined
    ? patch.parts
        .filter((p) => p && typeof p.title === 'string' && p.title.trim())
        .map((p) => {
          const lead = normalizePartLead((p as { lead?: unknown }).lead);
          return {
            title: p.title.trim(),
            chapters: Array.isArray(p.chapters) ? p.chapters.map((c) => c.trim()).filter(Boolean) : [],
            ...(lead ? { lead } : {}),
          };
        })
    : prev.parts;
  const merged: BookMeta = {
    title: patch.title !== undefined ? patch.title.trim() : prev.title || '',
    subtitle: patch.subtitle !== undefined ? patch.subtitle.trim() : prev.subtitle || '',
    author: patch.author !== undefined ? patch.author.trim() : prev.author || '',
    cover: patch.cover !== undefined ? patch.cover.trim() : prev.cover || '',
    flyleafImage: patch.flyleafImage !== undefined ? patch.flyleafImage.trim() : prev.flyleafImage || '',
    flyleafCaption: patch.flyleafCaption !== undefined ? patch.flyleafCaption.trim() : prev.flyleafCaption || '',
    parts: cleanParts,
    targetTotalChars: patch.targetTotalChars !== undefined ? (patch.targetTotalChars > 0 ? patch.targetTotalChars : undefined) : prev.targetTotalChars,
    minChapterChars: patch.minChapterChars !== undefined ? (patch.minChapterChars > 0 ? patch.minChapterChars : undefined) : prev.minChapterChars,
    maxChapterChars: patch.maxChapterChars !== undefined ? (patch.maxChapterChars > 0 ? patch.maxChapterChars : undefined) : prev.maxChapterChars,
    visualTheme: patch.visualTheme !== undefined ? patch.visualTheme : prev.visualTheme,
    reviewChecklist: patch.reviewChecklist !== undefined ? patch.reviewChecklist : prev.reviewChecklist,
  };
  await fs.writeFile(metaPath, JSON.stringify(merged, null, 2), 'utf8');
}

export async function cleanOldFlyleafFiles(figsDir: string, keepFileName: string) {
  const entries = await fs.readdir(figsDir).catch(() => [] as string[]);
  for (const f of entries) {
    if (/^flyleaf-guide\./i.test(f) && f !== keepFileName) {
      await fs.unlink(path.join(figsDir, f)).catch(() => undefined);
    }
  }
}

export async function convertImageBufferToPng(buf: Buffer, srcExt: string, destPng: string): Promise<void> {
  const tmpIn = `${destPng}.src${srcExt}`;
  await fs.writeFile(tmpIn, buf);
  const pyCmd = await resolvePythonCommand();
  const res = await new Promise<{ code: number; stderr: string }>((resolve) => {
    const child = spawn(
      pyCmd,
      [
        '-c',
        'import sys; from PIL import Image; im = Image.open(sys.argv[1]); im.convert("RGBA" if im.mode in ("RGBA","LA","P") else "RGB").save(sys.argv[2], "PNG")',
        tmpIn,
        destPng,
      ],
      { windowsHide: true },
    );
    let stderr = '';
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', (err) => resolve({ code: 1, stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stderr }));
  });
  await fs.unlink(tmpIn).catch(() => undefined);
  if (res.code !== 0) {
    throw new Error(`转换 ${srcExt} 图片为 PNG 失败，请改用 PNG 或 JPG 图片：${res.stderr.slice(0, 120)}`);
  }
}

export async function resolveOrSaveFlyleafImage(
  projectDir: string,
  opts: { imagePath?: string; imageBase64?: string; imageName?: string },
): Promise<string> {
  const b64Raw = (opts.imageBase64 || '').trim();
  if (b64Raw) {
    let ext = path.extname(opts.imageName || '').toLowerCase();
    let base64Body = b64Raw;
    const dataUriMatch = b64Raw.match(/^data:image\/([a-z0-9+.-]+);base64,(.+)$/i);
    if (dataUriMatch) {
      const sub = dataUriMatch[1].toLowerCase();
      if (!ext) {
        ext = sub === 'jpeg' ? '.jpg' : sub === 'svg+xml' ? '.svg' : `.${sub.replace(/[^a-z0-9]/g, '') || 'png'}`;
      }
      base64Body = dataUriMatch[2];
    }
    if (ext === '.svg') {
      throw new Error('扉页引导图暂不支持 SVG 格式，请上传 PNG、JPG 或 WEBP 图片。');
    }
    if (!['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
      ext = '.png';
    }
    const buf = Buffer.from(base64Body, 'base64');
    if (buf.byteLength === 0 || buf.byteLength > 8 * 1024 * 1024) {
      throw new Error('扉页引导图片大小须在 1 B ~ 8 MB 之间');
    }
    const figsDir = path.join(projectDir, 'drafts', 'figs');
    await fs.mkdir(figsDir, { recursive: true });
    if (ext === '.webp' || ext === '.gif') {
      const outPng = path.join(figsDir, 'flyleaf-guide.png');
      await convertImageBufferToPng(buf, ext, outPng);
      await cleanOldFlyleafFiles(figsDir, 'flyleaf-guide.png');
      return outPng;
    }
    const outName = `flyleaf-guide${ext}`;
    const outPath = path.join(figsDir, outName);
    await fs.writeFile(outPath, buf);
    await cleanOldFlyleafFiles(figsDir, outName);
    return outPath;
  }

  const p = (opts.imagePath || '').trim();
  if (!p) return '';
  const cand = path.isAbsolute(p) ? path.resolve(p) : path.resolve(projectDir, p);
  if (await exists(cand)) {
    const ext = path.extname(cand).toLowerCase() || '.png';
    if (ext === '.svg') {
      throw new Error('扉页引导图暂不支持 SVG 格式，请改用 PNG、JPG 或 WEBP 图片。');
    }
    const figsDir = path.join(projectDir, 'drafts', 'figs');
    if (ext === '.webp' || ext === '.gif') {
      await fs.mkdir(figsDir, { recursive: true });
      const buf = await fs.readFile(cand);
      const outPng = path.join(figsDir, 'flyleaf-guide.png');
      await convertImageBufferToPng(buf, ext, outPng);
      await cleanOldFlyleafFiles(figsDir, 'flyleaf-guide.png');
      return outPng;
    }
    const relToRoot = path.relative(projectDir, cand);
    if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
      await fs.mkdir(figsDir, { recursive: true });
      const destName = `flyleaf-guide${ext}`;
      const dest = path.join(figsDir, destName);
      await fs.copyFile(cand, dest);
      await cleanOldFlyleafFiles(figsDir, destName);
      return dest;
    }
    return cand;
  }
  return p;
}

export function toPortableBookSourcePath(projectDir: string, filePath: string): string {
  const clean = filePath.trim();
  if (!clean) return '';
  const abs = path.isAbsolute(clean) ? path.resolve(clean) : path.resolve(projectDir, clean);
  const relDrafts = path.relative(path.join(projectDir, 'drafts'), abs);
  if (relDrafts && !relDrafts.startsWith('..') && !path.isAbsolute(relDrafts)) {
    return relDrafts.replace(/\\/g, '/');
  }
  const relRoot = path.relative(projectDir, abs);
  if (relRoot && !relRoot.startsWith('..') && !path.isAbsolute(relRoot)) {
    return relRoot.replace(/\\/g, '/');
  }
  return clean.replace(/\\/g, '/');
}

export async function syncBookSourceFrontMatter(
  projectDir: string,
  bookSourcePath: string,
  updates: {
    title?: string;
    subtitle?: string;
    author?: string;
    cover?: string;
    flyleafImage?: string;
    flyleafCaption?: string;
    visualTheme?: VisualTheme;
  },
) {
  if (!(await exists(bookSourcePath))) return;
  const raw = await fs.readFile(bookSourcePath, 'utf8');
  const fmMatch = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
  if (!fmMatch) return;

  const lines = fmMatch[2].split(/\r?\n/);
  const upsert = (key: string, val: string | undefined, removeWhenEmpty = false) => {
    const clean = (val || '').trim();
    const idx = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l));
    if (clean) {
      const lineText = `${key}: ${clean}`;
      if (idx >= 0) lines[idx] = lineText;
      else lines.push(lineText);
    } else if (idx >= 0 && removeWhenEmpty) {
      lines.splice(idx, 1);
    }
  };

  if (updates.title !== undefined && updates.title.trim()) {
    upsert('title', updates.title);
  }
  if (updates.subtitle !== undefined) {
    upsert('subtitle', updates.subtitle, true);
  }
  if (updates.author !== undefined && updates.author.trim()) {
    upsert('author', updates.author);
  }
  if (updates.visualTheme !== undefined) {
    upsert('theme', updates.visualTheme);
  }
  if (updates.cover !== undefined) {
    upsert('cover', updates.cover ? toPortableBookSourcePath(projectDir, updates.cover) : '', true);
  }
  if (updates.flyleafImage !== undefined) {
    upsert('flyleaf_image', updates.flyleafImage ? toPortableBookSourcePath(projectDir, updates.flyleafImage) : '', true);
    const capOneLine = (updates.flyleafCaption || '')
      .split(/\r?\n|\|/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' | ');
    upsert('flyleaf_caption', updates.flyleafImage ? capOneLine : '', true);
  }

  const nextContent = fmMatch[1] + lines.join('\n') + fmMatch[3] + raw.slice(fmMatch[0].length);
  if (nextContent !== raw) {
    await fs.writeFile(bookSourcePath, nextContent, 'utf8');
  }
}

