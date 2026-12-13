import { el, escapeHtml, formatBytes } from './state.js';
import type {
  BookMeta,
  ChapterInfo,
  DeliverableFileInfo,
  ProjectOverview,
  ToneFileMetric,
  ToneReportData,
  VisualTheme,
} from './types.js';
import { ARTIFACT_ITEMS } from './types.js';

export function hideTooltip() {
  el('chartTooltip').classList.remove('visible');
}

export function showTooltip(clientX: number, clientY: number, htmlContent: string) {
  const tip = el('chartTooltip');
  tip.innerHTML = htmlContent;
  tip.classList.add('visible');
  const rect = tip.getBoundingClientRect();
  const pad = 12;
  let left = clientX + 12;
  let top = clientY - rect.height - 10;
  if (left + rect.width + pad > window.innerWidth) {
    left = Math.max(pad, clientX - rect.width - 12);
  }
  if (top < pad) {
    top = Math.min(window.innerHeight - rect.height - pad, clientY + 14);
  }
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

export function bindChartTooltips(root: HTMLElement) {
  root.querySelectorAll<SVGElement | HTMLElement>('[data-tip]').forEach((node) => {
    node.addEventListener('mouseenter', (e) => {
      const me = e as MouseEvent;
      const tipHtml = node.getAttribute('data-tip');
      if (tipHtml) showTooltip(me.clientX, me.clientY, tipHtml);
    });
    node.addEventListener('mousemove', (e) => {
      const me = e as MouseEvent;
      const tipHtml = node.getAttribute('data-tip');
      if (tipHtml) showTooltip(me.clientX, me.clientY, tipHtml);
    });
    node.addEventListener('mouseleave', hideTooltip);
  });
}

/* ==================== SVG 图表生成器（3D Soft Clay 软陶拟物风格） ==================== */
export const CLAY_BAR_STYLES = [
  { light: '#f9ba9f', mid: '#ef8f6c', dark: '#dc7653' }, // 珊瑚粉橘
  { light: '#fee394', mid: '#f4c454', dark: '#deab3b' }, // 奶油鹅黄
  { light: '#bcd7bf', mid: '#94ba9a', dark: '#7ba081' }, // 鼠尾草绿
  { light: '#fcb19a', mid: '#ed8668', dark: '#d66e50' }, // 蜜桃珊瑚
  { light: '#b5cde9', mid: '#8aaed4', dark: '#6f92b9' }, // 矢车菊蓝
  { light: '#aed8ce', mid: '#7eb9ac', dark: '#649e91' }, // 薄荷灰绿
  { light: '#ddc2e8', mid: '#bd9bce', dark: '#a17eb3' }, // 柔和薰衣草
];

export function inferShortLabelFromName(fileName: string, index: number): string {
  if (/^(?:序言?|自序|前言|引言|导言|preface|intro)/i.test(fileName)) return '序';
  if (/^(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i.test(fileName)) return '跋';
  const m = fileName.match(/第\s*(\d+)\s*[章讲课节回]/) || fileName.match(/^(\d+)(?:[-_.\s]|$)/);
  if (m) return String(Number(m[1]));
  return String(index + 1);
}

export function buildStageProgressRingSvg(pct: number, stageCode: string): string {
  const size = 88;
  const r = 34;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const dash = (clamped / 100) * circ;
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-label="全书综合进度 ${clamped}%" style="filter:drop-shadow(0 6px 10px rgba(176,102,74,0.22));">
      <defs>
        <linearGradient id="clayRingGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f79f79" />
          <stop offset="100%" stop-color="#df6d41" />
        </linearGradient>
      </defs>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="rgba(255,253,249,0.65)" stroke="rgba(255,255,255,0.92)" stroke-width="11" />
      <circle
        cx="${cx}" cy="${cy}" r="${r}"
        fill="none"
        stroke="url(#clayRingGrad)"
        stroke-width="11"
        stroke-linecap="round"
        stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"
        style="transition: stroke-dasharray 500ms var(--ease);"
      />
      <text x="${cx}" y="${cy - 1}" text-anchor="middle" font-size="16" font-weight="800" fill="var(--ink)">${clamped}%</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#7c5646">${escapeHtml(stageCode)}</text>
    </svg>
  `;
}

export function buildChapterBarsSvg(chapters: ChapterInfo[], bookMeta?: BookMeta): string {
  if (chapters.length === 0) {
    return `<div class="empty-state" style="padding:18px;">暂无 drafts/ 章节数据</div>`;
  }

  const minTarget = bookMeta?.minChapterChars ?? 0;
  const maxTarget = bookMeta?.maxChapterChars ?? 0;
  const maxChars = Math.max(...chapters.map((c) => c.chars), maxTarget > 0 ? Math.round(maxTarget * 1.1) : 1000, 1000);
  const avgChars = Math.round(chapters.reduce((acc, c) => acc + c.chars, 0) / chapters.length);
  const width = Math.max(460, chapters.length * 34 + 56);
  const height = 196;
  const padL = 44;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const step = plotW / chapters.length;
  const barW = Math.min(24, Math.max(12, step * 0.56));
  const rx = Math.min(12, barW / 2);

  const defsGrads = CLAY_BAR_STYLES.map(
    (s, i) => `
      <linearGradient id="clayBarG${i}" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="${s.light}" />
        <stop offset="52%" stop-color="${s.mid}" />
        <stop offset="100%" stop-color="${s.dark}" />
      </linearGradient>
    `,
  ).join('');

  const gridLevels = [0, 0.5, 1];
  const grids = gridLevels
    .map((ratio) => {
      const y = padT + plotH * (1 - ratio);
      const val = Math.round(maxChars * ratio);
      const label = val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(val);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#ede2d4" stroke-dasharray="3,4" stroke-width="1" />
        <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" font-weight="600" fill="var(--ink-muted)">${label}</text>
      `;
    })
    .join('');

  const avgY = padT + plotH * (1 - avgChars / maxChars);
  const avgLine = `
    <line x1="${padL}" y1="${avgY.toFixed(1)}" x2="${width - padR}" y2="${avgY.toFixed(1)}" stroke="var(--coral)" stroke-dasharray="5,3" stroke-width="1.3" opacity="0.86" />
    <text x="${width - padR}" y="${(avgY - 5).toFixed(1)}" text-anchor="end" font-size="10" fill="#b75830" font-weight="700" style="paint-order:stroke; stroke:#fffcf7; stroke-width:3px;">均 ${avgChars.toLocaleString('zh-CN')} 字</text>
  `;
  const minLine =
    minTarget > 0
      ? (() => {
          const yMin = padT + plotH * (1 - Math.min(1, minTarget / maxChars));
          return `
            <line x1="${padL}" y1="${yMin.toFixed(1)}" x2="${width - padR}" y2="${yMin.toFixed(1)}" stroke="#d99a38" stroke-dasharray="3,3" stroke-width="1.2" opacity="0.85" />
            <text x="${padL + 4}" y="${(yMin - 3).toFixed(1)}" font-size="9.5" fill="#9a6412" font-weight="700">下限 ${minTarget.toLocaleString('zh-CN')}</text>
          `;
        })()
      : '';
  const maxLine =
    maxTarget > 0
      ? (() => {
          const yMax = padT + plotH * (1 - Math.min(1, maxTarget / maxChars));
          return `
            <line x1="${padL}" y1="${yMax.toFixed(1)}" x2="${width - padR}" y2="${yMax.toFixed(1)}" stroke="#d44d38" stroke-dasharray="3,3" stroke-width="1.2" opacity="0.85" />
            <text x="${padL + 4}" y="${(yMax + 11).toFixed(1)}" font-size="9.5" fill="#b43724" font-weight="700">上限 ${maxTarget.toLocaleString('zh-CN')}</text>
          `;
        })()
      : '';

  const bars = chapters
    .map((c, idx) => {
      const h = Math.max(12, (c.chars / maxChars) * plotH);
      const x = padL + idx * step + (step - barW) / 2;
      const y = padT + plotH - h;
      const gIdx = idx % CLAY_BAR_STYLES.length;
      const shortLabel = c.shortLabel || inferShortLabelFromName(c.file, idx);
      const isUnder = minTarget > 0 && c.chars < minTarget;
      const isOver = maxTarget > 0 && c.chars > maxTarget;
      const rangeTag = isUnder
        ? `<br/><span style="color:#b46a14">偏瘦（低于单章下限 ${minTarget.toLocaleString('zh-CN')} 字）</span>`
        : isOver
          ? `<br/><span style="color:var(--err)">超长（超过单章上限 ${maxTarget.toLocaleString('zh-CN')} 字）</span>`
          : '';
      const tipHtml = `
        <strong>${escapeHtml(c.title)}</strong><br/>
        字数：${c.chars.toLocaleString('zh-CN')} 字${rangeTag}<br/>
        配图：${c.imageCount ?? 0} 张 · ${c.briefFile ? `简报 ${escapeHtml(c.briefFile)}` : '暂无简报'}<br/>
        文件：${escapeHtml(c.file)}${c.hasTodoMark ? '<br/><span style="color:var(--warn)">含 [待核实] 标记</span>' : ''}<br/>
        <span style="opacity:0.75">点击打开文稿</span>
      `;
      return `
        <g>
          <g class="bar-rect" data-open-chapter="${idx}" data-tip="${escapeHtml(tipHtml)}" filter="url(#clayBarShadow)">
            <rect
              x="${x.toFixed(1)}"
              y="${y.toFixed(1)}"
              width="${barW.toFixed(1)}"
              height="${h.toFixed(1)}"
              rx="${rx.toFixed(1)}"
              fill="url(#clayBarG${gIdx})"
            />
            <rect
              x="${(x + 2.5).toFixed(1)}"
              y="${(y + 2.2).toFixed(1)}"
              width="${Math.max(3, barW * 0.34).toFixed(1)}"
              height="${Math.max(4, h - 6).toFixed(1)}"
              rx="3"
              fill="rgba(255,255,255,0.28)"
              pointer-events="none"
            />
          </g>
          ${
            c.hasTodoMark
              ? `<circle cx="${(x + barW / 2).toFixed(1)}" cy="${Math.max(8, y - 6).toFixed(1)}" r="3.6" fill="var(--err)" stroke="#fff" stroke-width="1.4" />`
              : ''
          }
          <text x="${(x + barW / 2).toFixed(1)}" y="${height - 12}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--ink-soft)">${escapeHtml(shortLabel)}</text>
        </g>
      `;
    })
    .join('');

  return `
    <div style="width:100%; overflow-x:auto;">
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="min-width:${Math.min(width, 420)}px; height:196px;">
        <defs>
          <filter id="clayBarShadow" x="-25%" y="-15%" width="150%" height="145%">
            <feDropShadow dx="1.5" dy="4" stdDeviation="2.6" flood-color="#80654a" flood-opacity="0.22" />
          </filter>
          ${defsGrads}
        </defs>
        ${grids}
        ${bars}
        ${minLine}
        ${maxLine}
        ${avgLine}
      </svg>
    </div>
  `;
}

export function buildCumulativeCurveSvg(chapters: ChapterInfo[]): string {
  if (chapters.length === 0) {
    return `<div class="empty-state" style="padding:18px;">暂无 drafts/ 章节数据</div>`;
  }
  const total = Math.max(1, chapters.reduce((acc, c) => acc + c.chars, 0));
  const width = Math.max(460, chapters.length * 34 + 60);
  const height = 192;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  let acc = 0;
  const pts = chapters.map((c, idx) => {
    acc += c.chars;
    const x = chapters.length === 1 ? padL + plotW / 2 : padL + (idx / (chapters.length - 1)) * plotW;
    const y = padT + plotH * (1 - acc / total);
    return { x, y, acc, c, idx };
  });

  const grids = [0, 0.5, 1]
    .map((ratio) => {
      const y = padT + plotH * (1 - ratio);
      const val = Math.round(total * ratio);
      const label = val >= 10000 ? `${(val / 10000).toFixed(1)}w` : val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(val);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#ece0d2" stroke-dasharray="3,3" stroke-width="1" />
        <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--ink-muted)">${label}</text>
      `;
    })
    .join('');

  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  return `
    <div style="width:100%; overflow-x:auto;">
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="min-width:${Math.min(width, 420)}px; height:192px;">
        <defs>
          <linearGradient id="cumAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f29979" stop-opacity="0.38" />
            <stop offset="100%" stop-color="#f29979" stop-opacity="0.03" />
          </linearGradient>
        </defs>
        ${grids}
        <path d="${areaD}" fill="url(#cumAreaGrad)" />
        <path d="${lineD}" fill="none" stroke="var(--coral)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
        ${pts
          .map((p) => {
            const pct = Math.round((p.acc / total) * 100);
            const shortLabel = p.c.shortLabel || inferShortLabelFromName(p.c.file, p.idx);
            const tip = `
              <strong>${escapeHtml(p.c.title)}</strong><br/>
              本章：+${p.c.chars.toLocaleString('zh-CN')} 字<br/>
              累计：${p.acc.toLocaleString('zh-CN')} 字（${pct}%）<br/>
              <span style="opacity:0.75">点击打开文稿</span>
            `;
            return `
              <g data-open-chapter="${p.idx}" data-tip="${escapeHtml(tip)}" style="cursor:pointer;">
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#fffdf9" stroke="var(--coral)" stroke-width="2.2" />
                <text x="${p.x.toFixed(1)}" y="${height - 13}" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--ink-soft)">${escapeHtml(shortLabel)}</text>
              </g>
            `;
          })
          .join('')}
      </svg>
    </div>
  `;
}

export function buildMaturityRadarSvg(p: ProjectOverview, readyCount: number): string {
  const chCount = p.stats.chapterCount;
  const briefCov = p.stats.briefCoveredChapters ?? p.chapters.filter((c) => Boolean(c.briefPath)).length;
  const figCov = p.stats.illustratedChapters ?? p.chapters.filter((c) => (c.imageCount ?? 0) > 0).length;
  const cleanCount = Math.max(0, chCount - p.stats.todoChapters);
  const src = p.wordlists.sources;

  const dims = [
    {
      label: '产物就绪',
      ratio: readyCount / ARTIFACT_ITEMS.length,
      detail: `${readyCount} / ${ARTIFACT_ITEMS.length} 项产物落盘`,
    },
    {
      label: '简报覆盖',
      ratio: chCount > 0 ? Math.min(1, briefCov / chCount) : 0,
      detail: `${briefCov} / ${chCount} 章关联简报`,
    },
    {
      label: '引文核实',
      ratio: src.total > 0 ? src.verified / src.total : 0,
      detail: src.total > 0 ? `${src.verified} / ${src.total} 条已核实` : '暂未登记来源',
    },
    {
      label: '正文配图',
      ratio: chCount > 0 ? Math.min(1, figCov / chCount) : 0,
      detail: `${figCov} / ${chCount} 章已插入插图`,
    },
    {
      label: '正文洁净',
      ratio: chCount > 0 ? cleanCount / chCount : 0,
      detail: `${cleanCount} / ${chCount} 章无 [待核实]`,
    },
  ];

  const size = 228;
  const cx = size / 2;
  const cy = size / 2 + 4;
  const maxR = 66;
  const angleFor = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / dims.length;
  const ptAt = (i: number, r: number) => {
    const a = angleFor(i);
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  };

  const rings = [0.25, 0.5, 0.75, 1]
    .map((lvl) => {
      const pts = dims.map((_, i) => {
        const pt = ptAt(i, maxR * lvl);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      });
      return `<polygon points="${pts.join(' ')}" fill="${lvl === 1 ? 'rgba(249,243,234,0.65)' : 'none'}" stroke="#e4d8ca" stroke-width="1" />`;
    })
    .join('');

  const axes = dims
    .map((_, i) => {
      const pt = ptAt(i, maxR);
      return `<line x1="${cx}" y1="${cy}" x2="${pt.x.toFixed(1)}" y2="${pt.y.toFixed(1)}" stroke="#e4d8ca" stroke-width="1" />`;
    })
    .join('');

  const valPts = dims.map((d, i) => {
    const r = Math.max(8, d.ratio * maxR);
    return ptAt(i, r);
  });
  const polyStr = valPts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');

  const labels = dims
    .map((d, i) => {
      const pt = ptAt(i, maxR + 22);
      const pct = Math.round(d.ratio * 100);
      const anchor = Math.abs(pt.x - cx) < 10 ? 'middle' : pt.x > cx ? 'start' : 'end';
      return `
        <text x="${pt.x.toFixed(1)}" y="${(pt.y - 2).toFixed(1)}" text-anchor="${anchor}" font-size="10.5" font-weight="700" fill="var(--ink-soft)">${d.label}</text>
        <text x="${pt.x.toFixed(1)}" y="${(pt.y + 10).toFixed(1)}" text-anchor="${anchor}" font-size="10" font-weight="700" fill="#b75830">${pct}%</text>
      `;
    })
    .join('');

  const dots = dims
    .map((d, i) => {
      const pt = valPts[i];
      const tip = `<strong>${d.label}</strong>：${Math.round(d.ratio * 100)}%<br/>${escapeHtml(d.detail)}`;
      return `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="4.5" fill="#fffdf9" stroke="var(--coral)" stroke-width="2.2" data-tip="${escapeHtml(tip)}" style="cursor:pointer;" />`;
    })
    .join('');

  return `
    <div style="display:flex; justify-content:center; align-items:center;">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="overflow:visible;">
        ${rings}
        ${axes}
        <polygon points="${polyStr}" fill="rgba(238, 136, 93, 0.25)" stroke="var(--coral)" stroke-width="2" stroke-linejoin="round" />
        ${labels}
        ${dots}
      </svg>
    </div>
  `;
}

export function buildSourcesDonutSvg(sources: ProjectOverview['wordlists']['sources']): string {
  const total = sources.total;
  const size = 128;
  const r = 44;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;

  if (!sources.exists || total === 0) {
    return `
      <div class="donut-wrap">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#efe6da" stroke-width="18" />
          <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--ink-muted)">0 条</text>
        </svg>
        <div class="donut-legend">
          <div style="font-size:12px; color:var(--ink-soft);">暂未登记 sources.txt 来源条目。</div>
        </div>
      </div>
    `;
  }

  const segments = [
    { label: '已核实', count: sources.verified, color: '#8ab99d' },
    { label: '待核实', count: sources.pending, color: '#f5c55a' },
    { label: '无法核实', count: sources.unverifiable, color: '#ee897a' },
  ];

  let offset = 0;
  const arcs = segments
    .filter((s) => s.count > 0)
    .map((s) => {
      const len = (s.count / total) * circumference;
      const tip = `${s.label}：${s.count} 条 (${Math.round((s.count / total) * 100)}%)`;
      const arc = `
        <circle
          cx="${cx}" cy="${cy}" r="${r}"
          fill="none"
          stroke="${s.color}"
          stroke-width="20"
          stroke-dasharray="${len.toFixed(2)} ${(circumference - len).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"
          data-tip="${escapeHtml(tip)}"
          style="cursor:default; transition: stroke-dasharray 450ms var(--ease);"
        />
      `;
      offset += len;
      return arc;
    })
    .join('');

  const pct = Math.round((sources.verified / total) * 100);
  return `
    <div class="donut-wrap">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex-shrink:0; filter:drop-shadow(0 6px 12px rgba(124,98,72,0.18));">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#efe5d8" stroke-width="20" />
        ${arcs}
        <circle cx="${cx}" cy="${cy}" r="${r - 10}" fill="none" stroke="rgba(255,255,255,0.65)" stroke-width="1.5" pointer-events="none" />
        <text x="${cx}" y="${cy - 1}" text-anchor="middle" font-size="18" font-weight="800" fill="var(--ink)">${pct}%</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--ink-soft)">已核实</text>
      </svg>
      <div class="donut-legend">
        ${segments
          .map(
            (s) => `
          <div class="legend-row">
            <span class="legend-left"><span class="swatch" style="background:${s.color}"></span>${escapeHtml(s.label)}</span>
            <strong>${s.count}</strong>
          </div>
        `,
          )
          .join('')}
        <div class="legend-row" style="border-top:1px solid #efe6da; padding-top:5px; margin-top:2px;">
          <span class="legend-left">合计登记</span>
          <strong>${total} 条</strong>
        </div>
      </div>
    </div>
  `;
}

export function buildWordlistAndRosterSvg(p: ProjectOverview): string {
  const wl = p.wordlists;
  const items = [
    { label: '术语口径 terms', count: wl.terms.count, exists: wl.terms.exists, color: '#78b091' },
    { label: '禁用词 banned', count: wl.banned.count, exists: wl.banned.exists, color: '#ee885d' },
    { label: 'AI 味库 ai_flavor', count: wl.aiFlavor.count, exists: wl.aiFlavor.exists, color: '#f3c363' },
    { label: '人物案例 roster', count: wl.roster.count, exists: wl.roster.exists, color: '#8eb2d9' },
    { label: '必含术语 required', count: wl.required.count, exists: wl.required.exists, color: '#c6a7da' },
    { label: '黑话词表 jargon', count: wl.jargon.count, exists: wl.jargon.exists, color: '#88c7b4' },
  ];
  const maxC = Math.max(1, ...items.map((i) => i.count));
  const width = 420;
  const rowH = 26;
  const height = items.length * rowH + 8;
  const labelW = 128;
  const barMax = width - labelW - 52;

  const rows = items
    .map((it, idx) => {
      const y = idx * rowH + 4;
      const w = it.count === 0 ? 4 : Math.max(10, (it.count / maxC) * barMax);
      const tip = `${it.label}：${it.exists ? `${it.count} 条规则` : '未创建文件'}`;
      return `
        <g data-tip="${escapeHtml(tip)}" style="cursor:default;">
          <text x="${labelW - 8}" y="${y + 13}" text-anchor="end" font-size="11" font-weight="600" fill="var(--ink-soft)">${escapeHtml(it.label)}</text>
          <rect x="${labelW}" y="${y + 3}" width="${barMax}" height="12" rx="6" fill="#f3ebe0" />
          <rect x="${labelW}" y="${y + 3}" width="${w.toFixed(1)}" height="12" rx="6" fill="${it.exists ? it.color : '#ddd2c5'}" />
          <text x="${labelW + barMax + 8}" y="${y + 13}" font-size="11" font-weight="700" fill="${it.exists ? 'var(--ink)' : 'var(--ink-muted)'}">${it.exists ? `${it.count}` : '未建'}</text>
        </g>
      `;
    })
    .join('');

  const rs = wl.rosterSummary;
  let rosterHtml = '';
  if (rs && rs.total > 0) {
    rosterHtml = `
      <div style="margin-top:8px;">
        <div class="legend-row" style="margin-bottom:5px; font-size:11.5px;">
          <span style="color:var(--ink-soft); font-weight:600;">案例合规构成 (roster.txt)</span>
          <span style="color:var(--ink-soft);">公开 ${rs.publicCase} · 脱敏 ${rs.masked}${rs.fictional > 0 ? ` · <span style="color:var(--err);font-weight:700;">虚构 ${rs.fictional}</span>` : ''}</span>
        </div>
        <div class="stacked-bar" style="margin-bottom:0; height:9px;">
          <div class="stacked-seg" style="width:${(rs.publicCase / rs.total) * 100}%; background:#78b091;"></div>
          <div class="stacked-seg" style="width:${(rs.masked / rs.total) * 100}%; background:#8eb2d9;"></div>
          <div class="stacked-seg" style="width:${(rs.pending / rs.total) * 100}%; background:#f3c363;"></div>
          <div class="stacked-seg" style="width:${(rs.fictional / rs.total) * 100}%; background:#e68478;"></div>
        </div>
      </div>
    `;
  }

  return `
    <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="height:${height}px;">
      ${rows}
    </svg>
    ${rosterHtml}
  `;
}

export function buildToneTotalsSvg(
  current: ToneReportData,
  baseline?: ToneReportData | null,
): string {
  const t = current.totals;
  if (!t) return '';
  const b = baseline?.totals;

  const metrics: Array<{ key: keyof NonNullable<ToneReportData['totals']>; label: string }> = [
    { key: 'fanan', label: '翻案腔' },
    { key: 'concl_colon', label: '结论冒号' },
    { key: 'dense_pause_sents', label: '顿号过密句' },
    { key: 'long_attr_sents', label: '前置定语长句' },
    { key: 'max_link_chain', label: '最长衔接连环' },
    { key: 'synonym_rename_candidates', label: '同义重命名候选' },
  ];

  const maxVal = Math.max(
    1,
    ...metrics.map((m) => Math.max(t[m.key] ?? 0, b ? b[m.key] ?? 0 : 0)),
  );

  const rowH = b ? 36 : 28;
  const width = 460;
  const height = metrics.length * rowH + 12;
  const labelW = 116;
  const rightPad = 58;
  const barMaxW = width - labelW - rightPad;

  const rows = metrics
    .map((m, idx) => {
      const curVal = t[m.key] ?? 0;
      const baseVal = b ? b[m.key] ?? 0 : null;
      const y = idx * rowH + 6;
      const curW = curVal === 0 ? 4 : Math.max(8, (curVal / maxVal) * barMaxW);
      const curColor = curVal === 0 ? '#78b091' : '#ee885d';

      if (baseVal !== null) {
        const baseW = baseVal === 0 ? 4 : Math.max(8, (baseVal / maxVal) * barMaxW);
        const delta = curVal - baseVal;
        const deltaText = delta === 0 ? '±0' : delta > 0 ? `+${delta}` : `${delta}`;
        const tip = `${m.label}：改前 ${baseVal} → 改后 ${curVal} (${deltaText})`;
        return `
          <g data-tip="${escapeHtml(tip)}" style="cursor:default;">
            <text x="${labelW - 8}" y="${y + 15}" text-anchor="end" font-size="11" font-weight="600" fill="var(--ink-soft)">${m.label}</text>
            <rect x="${labelW}" y="${y + 2}" width="${baseW.toFixed(1)}" height="9" rx="4.5" fill="#8eb2d9" opacity="0.58" />
            <rect x="${labelW}" y="${y + 14}" width="${curW.toFixed(1)}" height="11" rx="5.5" fill="${curColor}" />
            <text x="${labelW + Math.max(baseW, curW) + 8}" y="${y + 21}" font-size="11" font-weight="700" fill="var(--ink)">${baseVal} → ${curVal}</text>
          </g>
        `;
      }

      const tip = `${m.label}：${curVal}`;
      return `
        <g data-tip="${escapeHtml(tip)}" style="cursor:default;">
          <text x="${labelW - 8}" y="${y + 15}" text-anchor="end" font-size="11" font-weight="600" fill="var(--ink-soft)">${m.label}</text>
          <rect x="${labelW}" y="${y + 5}" width="${barMaxW}" height="12" rx="6" fill="#f3ebe0" />
          <rect x="${labelW}" y="${y + 5}" width="${curW.toFixed(1)}" height="12" rx="6" fill="${curColor}" />
          <text x="${labelW + curW + 8}" y="${y + 15}" font-size="11" font-weight="700" fill="var(--ink)">${curVal}</text>
        </g>
      `;
    })
    .join('');

  return `
    <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="height:${height}px;">
      ${rows}
    </svg>
  `;
}

export function buildCvSparklineSvg(
  files: ToneFileMetric[],
  metric: 'cv' | 'subhead' | 'dash' = 'cv',
): string {
  const getter = (f: ToneFileMetric): number | null => {
    if (metric === 'cv') return typeof f.sent_len_cv === 'number' ? f.sent_len_cv : null;
    if (metric === 'subhead') return typeof f.subhead_per_k === 'number' ? f.subhead_per_k : null;
    return typeof f.dash_per_k === 'number' ? f.dash_per_k : null;
  };

  const valid = files.filter((f) => getter(f) !== null);
  if (valid.length === 0) {
    return `<div class="empty-state" style="padding:16px;">暂无分章阅读节奏数据</div>`;
  }

  const width = Math.max(420, valid.length * 30 + 60);
  const height = 172;
  const padL = 40;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const vals = valid.map((f) => getter(f) ?? 0);
  const maxVal = metric === 'cv' ? Math.max(0.85, ...vals) : Math.max(2, ...vals) * 1.15;

  const yFor = (v: number) => padT + plotH * (1 - v / maxVal);
  const xFor = (i: number) => (valid.length === 1 ? padL + plotW / 2 : padL + (i / (valid.length - 1)) * plotW);

  const refVal = metric === 'cv' ? 0.54 : metric === 'subhead' ? 1.5 : null;
  const refLabel = metric === 'cv' ? '人类参考 ≈ 0.54' : '舒适呼吸 ≈ 1.5/千字';
  const refLine =
    refVal !== null
      ? `
        <line x1="${padL}" y1="${yFor(refVal).toFixed(1)}" x2="${width - padR}" y2="${yFor(refVal).toFixed(1)}" stroke="#5e9c7a" stroke-dasharray="4,3" stroke-width="1.3" />
      `
      : '';
  const refBadge =
    refVal !== null
      ? `<text x="${width - padR}" y="${(padT - 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#3a8762" font-weight="700">${refLabel}</text>`
      : '';

  const pts = valid.map((f, i) => ({
    x: xFor(i),
    y: yFor(getter(f) ?? 0),
    val: getter(f) ?? 0,
    f,
    idx: i,
  }));

  const lineColor = metric === 'cv' ? '#ee885d' : metric === 'subhead' ? '#78b091' : '#8eb2d9';
  const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaD = `${pathD} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  return `
    <div style="width:100%; overflow-x:auto;">
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="min-width:${Math.min(width, 380)}px; height:172px;">
        ${refLine}
        <path d="${areaD}" fill="${lineColor}" opacity="0.16" />
        <path d="${pathD}" fill="none" stroke="${lineColor}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        ${pts
          .map((p) => {
            const label = inferShortLabelFromName(p.f.file, p.idx);
            const tip = `
              <strong>${escapeHtml(p.f.file)}</strong><br/>
              句长变异系数 CV：${p.f.sent_len_cv !== null && p.f.sent_len_cv !== undefined ? p.f.sent_len_cv.toFixed(2) : '-'}<br/>
              平均句长：${p.f.sent_len_mean ?? '-'} 字<br/>
              小标题密度：${p.f.subhead_per_k ?? '-'} 个/千字<br/>
              破折号密度：${p.f.dash_per_k ?? '-'} 个/千字
            `;
            return `
              <g data-tip="${escapeHtml(tip)}" style="cursor:pointer;">
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.3" fill="#fffdf9" stroke="${lineColor}" stroke-width="2.2" />
                <text x="${p.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="10" font-weight="600" fill="var(--ink-soft)">${escapeHtml(label)}</text>
              </g>
            `;
          })
          .join('')}
        ${refBadge}
      </svg>
    </div>
  `;
}

export function buildToneHeatmapSvg(files: ToneFileMetric[]): string {
  if (!files || files.length === 0) {
    return `<div class="empty-state" style="padding:14px;">暂无分章指标数据</div>`;
  }
  const rowsMeta: Array<{ key: keyof ToneFileMetric; label: string; warnAt: number; highAt: number }> = [
    { key: 'fanan', label: '翻案腔', warnAt: 1, highAt: 3 },
    { key: 'concl_colon', label: '结论冒号', warnAt: 1, highAt: 3 },
    { key: 'dense_pause_sents', label: '顿号过密句', warnAt: 5, highAt: 15 },
    { key: 'long_attr_sents', label: '长定语句', warnAt: 8, highAt: 18 },
    { key: 'max_link_chain', label: '衔接连环', warnAt: 2, highAt: 4 },
    { key: 'synonym_rename_candidates', label: '同义重命名', warnAt: 1, highAt: 3 },
  ];

  const labelW = 86;
  const cellW = Math.max(24, Math.min(34, Math.floor(540 / files.length)));
  const cellH = 22;
  const gap = 4;
  const width = labelW + files.length * (cellW + gap) + 12;
  const height = rowsMeta.length * (cellH + gap) + 28;

  const colHeaders = files
    .map((f, idx) => {
      const x = labelW + idx * (cellW + gap) + cellW / 2;
      const short = inferShortLabelFromName(f.file, idx);
      return `<text x="${x.toFixed(1)}" y="${height - 7}" text-anchor="middle" font-size="10" font-weight="600" fill="var(--ink-soft)">${escapeHtml(short)}</text>`;
    })
    .join('');

  const gridCells = rowsMeta
    .map((rm, rIdx) => {
      const y = rIdx * (cellH + gap) + 4;
      const label = `<text x="${labelW - 8}" y="${y + 15}" text-anchor="end" font-size="11" font-weight="600" fill="var(--ink-soft)">${rm.label}</text>`;
      const cells = files
        .map((f, cIdx) => {
          const val = Number(f[rm.key] ?? 0);
          const x = labelW + cIdx * (cellW + gap);
          let bg = '#d9eadf'; // 0 命中：柔雾绿
          let fg = '#2f6c4f';
          if (val > 0 && val < rm.warnAt) {
            bg = '#f6ebd2';
            fg = '#7a6328';
          } else if (val >= rm.highAt) {
            bg = '#ec8b80';
            fg = '#ffffff';
          } else if (val >= rm.warnAt) {
            bg = '#fad4b4';
            fg = '#9c4e2a';
          }
          const tip = `<strong>${escapeHtml(f.file)}</strong><br/>${rm.label}：<strong>${val}</strong>`;
          return `
            <g data-tip="${escapeHtml(tip)}" style="cursor:default;">
              <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="7" fill="${bg}" />
              <text x="${x + cellW / 2}" y="${y + 14.5}" text-anchor="middle" font-size="10" font-weight="700" fill="${fg}">${val}</text>
            </g>
          `;
        })
        .join('');
      return label + cells;
    })
    .join('');

  return `
    <div style="width:100%; overflow-x:auto;">
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="min-width:${Math.min(width, 460)}px; height:${height}px;">
        ${gridCells}
        ${colHeaders}
      </svg>
    </div>
  `;
}

export function buildDeliverablesSizeChartSvg(deliverables: DeliverableFileInfo[]): string {
  if (!deliverables || deliverables.length === 0) return '';
  const maxBytes = Math.max(1024, ...deliverables.map((d) => d.sizeBytes ?? 0));
  const width = 560;
  const rowH = 29;
  const height = deliverables.length * rowH + 10;
  const labelW = 132;
  const rightPad = 82;
  const barMax = width - labelW - rightPad;

  const colors: Record<string, string> = {
    docx: '#78b091',
    epub: '#8eb2d9',
    html: '#f3c363',
    pdf_sample: '#c6a7da',
    pdf: '#ee885d',
    pdf_md: '#88c7b4',
  };

  const rows = deliverables
    .map((d, idx) => {
      const y = idx * rowH + 5;
      const bytes = d.sizeBytes ?? 0;
      const w = !d.exists ? 6 : Math.max(14, (bytes / maxBytes) * barMax);
      const col = d.exists ? colors[d.kind] || '#ee885d' : '#dfd4c6';
      const tip = d.exists
        ? `<strong>${escapeHtml(d.label)}</strong><br/>文件：${escapeHtml(d.fileName || '')}<br/>大小：${formatBytes(bytes)}`
        : `${escapeHtml(d.label)}：尚未生成`;
      return `
        <g data-tip="${escapeHtml(tip)}" style="cursor:default;">
          <text x="${labelW - 8}" y="${y + 14}" text-anchor="end" font-size="11.5" font-weight="600" fill="var(--ink-soft)">${escapeHtml(d.label)}</text>
          <rect x="${labelW}" y="${y + 3}" width="${barMax}" height="14" rx="7" fill="#f3ebe0" />
          <rect x="${labelW}" y="${y + 3}" width="${w.toFixed(1)}" height="14" rx="7" fill="${col}" />
          <text x="${labelW + barMax + 10}" y="${y + 14}" font-size="11" font-weight="700" fill="${d.exists ? 'var(--ink)' : 'var(--ink-muted)'}">${d.exists ? formatBytes(bytes) : '未生成'}</text>
        </g>
      `;
    })
    .join('');

  return `
    <svg class="svg-chart" viewBox="0 0 ${width} ${height}" style="height:${height}px;">
      ${rows}
    </svg>
  `;
}

/* ==================== 流水线与顶部状态 ==================== */

export function buildFlyleafPreviewCardHtml(opts: {
  title: string;
  subtitle?: string;
  author?: string;
  imgSrc?: string;
  hasImgHint?: boolean;
  caption?: string;
  theme?: VisualTheme;
}): string {
  const th = opts.theme || 'copper';
  const thCls = th === 'copper' ? '' : `theme-${th}`;
  const cleanTitle = (opts.title || '书名待定').replace(/^[《「]|[》」]$/g, '');
  const cleanAuthor = opts.author?.trim() || '作者署名';
  const capLines = (opts.caption || '')
    .split(/\r?\n|\|/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
  return `
    <div class="flyleaf-preview-card ${thCls}" aria-label="版权扉页排版预览">
      <div style="font-size:9px; letter-spacing:2px; color:var(--ink-muted); font-weight:700;">COPYRIGHT · FLYLEAF</div>
      <div style="font-size:13px; font-weight:800; color:var(--ink); line-height:1.3;">${escapeHtml(cleanTitle)}</div>
      ${opts.subtitle ? `<div style="font-size:10px; color:var(--copper); line-height:1.3;">${escapeHtml(opts.subtitle)}</div>` : ''}
      <div style="width:28px; height:1.5px; background:var(--copper); opacity:0.6; margin:2px 0;"></div>
      <div style="font-size:10.5px; color:var(--ink-soft);">${escapeHtml(cleanAuthor)} · 著</div>
      <div class="flyleaf-preview-qr">
        ${
          opts.imgSrc
            ? `<img src="${opts.imgSrc}" alt="扉页引导图预览" />`
            : `<span>${opts.hasImgHint ? '已配引导图' : '暂无引导图'}</span>`
        }
      </div>
      ${
        capLines.length > 0
          ? `<div style="font-size:10px; color:var(--ink-soft); line-height:1.45;">${capLines.map((l) => escapeHtml(l)).join('<br/>')}</div>`
          : `<div style="font-size:9.5px; color:var(--ink-muted);">无引导文案（仅图/版权）</div>`
      }
    </div>
  `;
}

