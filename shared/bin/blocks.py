#!/usr/bin/env python3
"""三端共用的稿件块解析（bin/make_pdf_md.py、bin/make_epub.py、bin/make_docx.py 共用）。

背景：三个转换器曾各自实现一套 `>`/`!> `/表格/图片解析，EPUB 端因此漏掉了
`##`/表格/图片的渲染（漂移 bug）。此后新增块类型只改这里，三端自动一致。

输入：章节正文行（已去掉标题行）的列表。
输出：块列表，块 = (kind, payload)：
  ('para', text)        普通段落（段内物理行用换行符连接）
  ('h2', text)          `## ` 二级标题
  ('h3', text)          `### ` 三级标题
  ('quote', [lines])    `> ` 话术/示例块（连续行）
  ('warn', [lines])     `!> ` 警示块（连续行）
  ('table', [[cells]])  `|` 表格（连续行，自动跳过分隔行）
  ('figure', (alt, src)) 独立成行的 `![alt](src)` 插图
  ('ul', [items])       `-`/`*`/`+` 无序列表（连续行）
  ('ol', [items])       `1.`/`1)` 有序列表（连续行）
"""
import json
import os
import re

CITE_RE = re.compile(r'【S-new-\d+】|【S\d+】')
CHAP_NUM_RE = re.compile(r'^第([一二三四五六七八九十0-9\s]+)章\s*')
PART_NUM_RE = re.compile(r'^第([一二三四五六七八九十0-9\s]+)编\s*')
IMG_RE = re.compile(r'^!\[(.*?)\]\((.*?)\)$')
H_RE = re.compile(r'^(#{2,3})\s+(.*)$')
UL_RE = re.compile(r'^\s*[-*+]\s+(.*)$')
OL_RE = re.compile(r'^\s*\d+[.)]\s+(.*)$')
TABLE_SEP_RE = re.compile(r'^\|[\s\-:|]+\|$')


def strip_cites(text):
    """清除编辑标记【S001】/【S-new-N】（终稿交付用，审计稿保留）。"""
    return CITE_RE.sub('', text)


_CN_DIGIT = {'一': 1, '二': 2, '三': 3, '四': 4, '五': 5,
             '六': 6, '七': 7, '八': 8, '九': 9}


def _cn_numeral(s):
    """中文数字（一～九十九）转 int，失败返回 None。"""
    s = s.strip()
    if not s:
        return None
    if s.isdigit():
        return int(s)
    if set(s) <= set('一二三四五六七八九十'):
        if '十' not in s:
            return _CN_DIGIT.get(s)
        parts = s.split('十')
        tens = _CN_DIGIT.get(parts[0], 1) if parts[0] else 1
        ones = _CN_DIGIT.get(parts[1], 0) if len(parts) > 1 and parts[1] else 0
        return tens * 10 + ones
    return None


def chapter_sort_key(name):
    """章节文件的智能排序键（供 make_* 三脚本共用）。

    顺序：前言/序言 → 第N章（按数字，不按字典序）→ 其他 → 后记/尾声/结语/跋。
    避免 sorted() 默认字典序把"后记"排到"前言"后、"第10章"排到"第2章"前。
    name 可为文件名或章节标题。
    """
    base = name.rsplit('.', 1)[0]
    title = re.sub(r'^#+\s*', '', base).strip()
    if any(k in title for k in ('前言', '序言', '引言')) and '后记' not in title:
        return (0, 0, '')
    if any(k in title for k in ('后记', '尾声', '结语', '跋')):
        return (3, 0, '')
    m = re.match(r'^第([一二三四五六七八九十0-9\s]+)章', title)
    if m:
        n = _cn_numeral(m.group(1))
        return (1, n if n is not None else 9999, title)
    m = re.match(r'^第([一二三四五六七八九十0-9\s]+)编', title)
    if m:
        n = _cn_numeral(m.group(1))
        return (1, (n if n is not None else 9999) - 0.5, title)
    return (2, 9999, title)


def _table_row(line):
    return [c.strip() for c in line.strip().strip('|').split('|')]


def parse_blocks(lines):
    """解析正文行为块列表。"""
    blocks = []
    para_buf = []

    def flush_para():
        if para_buf:
            text = '\n'.join(para_buf).strip('\n')
            para_buf.clear()
            if text.strip():
                blocks.append(('para', text))

    i, n = 0, len(lines)
    while i < n:
        raw = lines[i]
        s = raw.strip()
        if not s:
            flush_para()
            i += 1
            continue
        if s.startswith('!>'):
            flush_para()
            buf = []
            while i < n and lines[i].strip().startswith('!>'):
                buf.append(lines[i].strip()[2:].strip())
                i += 1
            blocks.append(('warn', buf))
            continue
        if s.startswith('>'):
            flush_para()
            buf = []
            while i < n and lines[i].strip().startswith('>') \
                    and not lines[i].strip().startswith('!>'):
                buf.append(lines[i].strip()[1:].strip())
                i += 1
            blocks.append(('quote', buf))
            continue
        m = IMG_RE.match(s)
        if m:
            flush_para()
            blocks.append(('figure', (m.group(1).strip(), m.group(2).strip())))
            i += 1
            continue
        if s.startswith('|'):
            flush_para()
            rows = []
            while i < n and lines[i].strip().startswith('|'):
                ls = lines[i].strip()
                if not TABLE_SEP_RE.match(ls):
                    rows.append(_table_row(ls))
                i += 1
            if rows:
                blocks.append(('table', rows))
            continue
        m = H_RE.match(s)
        if m:
            flush_para()
            blocks.append(('h2' if len(m.group(1)) == 2 else 'h3',
                           m.group(2).strip()))
            i += 1
            continue
        m = UL_RE.match(s)
        if m:
            flush_para()
            buf = []
            while i < n:
                um = UL_RE.match(lines[i].strip())
                if not um:
                    break
                buf.append(um.group(1))
                i += 1
            blocks.append(('ul', buf))
            continue
        m = OL_RE.match(s)
        if m:
            flush_para()
            buf = []
            while i < n:
                om = OL_RE.match(lines[i].strip())
                if not om:
                    break
                buf.append(om.group(1))
                i += 1
            blocks.append(('ol', buf))
            continue
        para_buf.append(raw.rstrip('\n'))
        i += 1
    flush_para()
    return blocks


def split_title_body(path):
    """读取章节文件，返回 (标题, 正文行)。首个非空行为标题。"""
    with open(path, encoding='utf-8') as f:
        lines = f.read().split('\n')
    title = ''
    idx = 0
    for idx, l in enumerate(lines):
        if l.strip():
            title = l.strip()
            break
    else:
        return '', []
    return title, lines[idx + 1:]


def load_parts_meta(parts_json='', drafts_dir='', output_path=''):
    """读取分编配置（book-meta.json）并返回 (chap_to_part, part_leads, meta_theme, part_order)。

    part_leads 将每编的 lead（字符串或段落数组）统一规范为非空段落列表。
    """
    chap_to_part = {}
    part_leads = {}
    meta_theme = ''
    part_order = []

    parts_src = (parts_json or '').strip()
    if not parts_src:
        cands = []
        if drafts_dir:
            cands.append(os.path.dirname(os.path.abspath(drafts_dir.rstrip('/\\'))))
        if output_path:
            cands.append(os.path.dirname(os.path.abspath(output_path)))
        for cand_dir in cands:
            cand = os.path.join(cand_dir, 'book-meta.json')
            if os.path.exists(cand):
                parts_src = cand
                break

    if not parts_src or not os.path.exists(parts_src):
        return chap_to_part, part_leads, meta_theme, part_order

    try:
        with open(parts_src, encoding='utf-8') as fh:
            pdata = json.load(fh)
    except Exception:
        return chap_to_part, part_leads, meta_theme, part_order

    if isinstance(pdata, dict):
        vt = str(pdata.get('visualTheme') or '').strip().lower()
        if vt in ('copper', 'business', 'warm', 'magazine'):
            meta_theme = vt
        plist = pdata.get('parts') or []
    elif isinstance(pdata, list):
        plist = pdata
    else:
        plist = []

    if isinstance(plist, list):
        for item in plist:
            if not isinstance(item, dict):
                continue
            ptitle = str(item.get('title') or '').strip()
            if not ptitle:
                continue
            part_order.append(ptitle)
            raw_lead = item.get('lead')
            paras = []
            if isinstance(raw_lead, str):
                paras = [p.strip() for p in re.split(r'\r?\n\s*\r?\n', raw_lead) if p.strip()]
            elif isinstance(raw_lead, list):
                for p in raw_lead:
                    if isinstance(p, str) and p.strip():
                        paras.append(p.strip())
            if paras:
                part_leads[ptitle] = paras
            for ch_fn in (item.get('chapters') or []):
                if isinstance(ch_fn, str) and ch_fn.strip():
                    chap_to_part[os.path.basename(ch_fn.strip())] = ptitle

    return chap_to_part, part_leads, meta_theme, part_order
