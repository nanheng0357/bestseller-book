#!/usr/bin/env python3
"""把 drafts/ 章节文件转换为 book-pdf-style 的 Markdown 稿件。

用法:
    python3 bin/make_pdf_md.py --dir drafts/ --title "书名" --author "作者" \
        --output 稿件.md [--subtitle 副标题] [--slug SLUG] [--themes 亲子,心理]
        [--header 页眉] [--cover 封面.jpg]

转换规则:
- 每文件首个非空行为章节标题:含"前言"→ @preface,含"尾声/后记/结语"→ @epilogue,
  其余剥掉"第X章"前缀 → @chapter 标题(PDF 自动编号)。
- 标题行首的 Markdown "#" 前缀自动剥掉（成品标题不带 # 号）。
- 章节顺序用 blocks.chapter_sort_key 智能排序：前言 → 第N章(按数字) → 后记/尾声，
  不依赖文件名默认字典序。
- 正文原样透传:段落、`##`/`###`(→节)、`>` 示例块、`!> ` 警示块、`|` 表格、
  列表；【S001】引用标记默认保留，加 --strip-cites 清除(终稿交付用)。
- @part(编)需手工在输出文件里插入(一本书只需加几行)。
"""
import argparse
import json
import os
import re

CHAP_RE = re.compile(r'^第[一二三四五六七八九十0-9\s]+章\s*')


import sys as _sys
_sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blocks import strip_cites, PART_NUM_RE, chapter_sort_key  # noqa: E402  三端共用


def split_title_body(path):
    with open(path, encoding='utf-8') as f:
        lines = f.read().split('\n')
    title, idx = '', 0
    for i, l in enumerate(lines):
        if l.strip():
            title, idx = l.strip(), i
            break
    body = '\n'.join(lines[idx + 1:]).strip('\n')
    return title, body


def chapter_mark(title):
    title = re.sub(r'^#+\s*', '', title).strip()  # 剥 Markdown 标题前缀，成品不带 #
    if '前言' in title:
        return '@preface', title
    if any(k in title for k in ('尾声', '后记', '结语')):
        return '@epilogue', title
    if PART_NUM_RE.match(title):
        return '@part', PART_NUM_RE.sub('', title).strip()
    return '@chapter', CHAP_RE.sub('', title).strip()


def main():
    ap = argparse.ArgumentParser(description='drafts/ → book-pdf-style 稿件')
    ap.add_argument('--dir', required=True, help='每章一个 .txt/.md 文件的目录')
    ap.add_argument('--title', required=True, help='书名')
    ap.add_argument('--author', default='', help='作者署名')
    ap.add_argument('--subtitle', default='', help='副标题')
    ap.add_argument('--slug', default='BOOK', help='眉题英文主体')
    ap.add_argument('--themes', default='', help='眉题主题词,逗号分隔')
    ap.add_argument('--header', default='', help='页眉(缺省=书名)')
    ap.add_argument('--cover', default='', help='完整成品封面图片路径,可选')
    ap.add_argument('--flyleaf-image', default='', help='扉页二维码/引导图片路径,可选')
    ap.add_argument('--flyleaf-caption', default='', help='扉页引导图片下方文案,可选')
    ap.add_argument('--parts-json', default='', help='分编配置 JSON 路径，可选（默认自动探测 book-meta.json）')
    ap.add_argument('--theme', default='', choices=['', 'copper', 'business', 'warm', 'magazine'],
                    help='出版视觉主题（可选，缺省自动从 book-meta.json visualTheme 读取或 copper）')
    ap.add_argument('--output', required=True, help='输出 .md 路径')
    ap.add_argument('--strip-cites', action='store_true', help='清除【S001】/【S-new-N】编辑标记(终稿交付用)')
    a = ap.parse_args()

    files = sorted((f for f in os.listdir(a.dir)
                    if f.endswith(('.txt', '.md'))),
                   key=chapter_sort_key)  # 智能章序：前言→第N章(数字序)→后记
    # 排除输出文件本身（避免 --output 写进 --dir 时下次吞掉自己的输出）
    _out_abs = os.path.abspath(a.output)
    files = [f for f in files
             if os.path.abspath(os.path.join(a.dir, f)) != _out_abs]
    if not files:
        print('ERROR: 目录下没有找到 .txt/.md 稿件文件')
        return 1

    # 读取分编与默认主题配置（优先 CLI 参数，其次项目根目录 book-meta.json）
    chap_to_part = {}
    meta_theme = ''
    parts_src = a.parts_json.strip() if a.parts_json else ''
    if not parts_src:
        for cand_dir in (
            os.path.dirname(os.path.abspath(a.dir.rstrip('/\\'))),
            os.path.dirname(_out_abs),
        ):
            cand = os.path.join(cand_dir, 'book-meta.json')
            if os.path.exists(cand):
                parts_src = cand
                break
    if parts_src and os.path.exists(parts_src):
        try:
            with open(parts_src, encoding='utf-8') as pfh:
                pdata = json.load(pfh)
            if isinstance(pdata, dict):
                vt = str(pdata.get('visualTheme') or '').strip().lower()
                if vt in ('copper', 'business', 'warm', 'magazine'):
                    meta_theme = vt
        except Exception:
            pdata = None
    else:
        pdata = None

    effective_theme = (a.theme or meta_theme or 'copper').strip().lower()

    out = ['---',
           f'title: {a.title}',
           f'subtitle: {a.subtitle}',
           f'author: {a.author}',
           f'slug: {a.slug}',
           f'themes: {a.themes}',
           f'theme: {effective_theme}',
           f'header: {a.header or a.title}']
    if a.cover:
        out.append(f'cover: {a.cover}')
    if a.flyleaf_image:
        out.append(f'flyleaf_image: {a.flyleaf_image}')
    if a.flyleaf_caption and a.flyleaf_caption.strip():
        cap = ' | '.join(p.strip() for p in re.split(r'\r?\n|\|', a.flyleaf_caption) if p.strip())
        if cap:
            out.append(f'flyleaf_caption: {cap}')
    out += ['---', '']

    if parts_src and os.path.exists(parts_src):
        try:
            if pdata is None:
                with open(parts_src, encoding='utf-8') as pfh:
                    pdata = json.load(pfh)
            plist = pdata if isinstance(pdata, list) else (pdata.get('parts') if isinstance(pdata, dict) else [])
            if isinstance(plist, list):
                for item in plist:
                    if not isinstance(item, dict):
                        continue
                    ptitle = str(item.get('title') or '').strip()
                    if not ptitle:
                        continue
                    for ch_fn in (item.get('chapters') or []):
                        if isinstance(ch_fn, str) and ch_fn.strip():
                            chap_to_part[os.path.basename(ch_fn.strip())] = ptitle
        except Exception:
            pass

    emitted_part = ''
    for f in files:
        title, body = split_title_body(os.path.join(a.dir, f))
        if not title:
            print(f'WARNING: {f} 没有章节标题,已跳过')
            continue
        mark, t = chapter_mark(title)
        if mark == '@part':
            emitted_part = t
        elif f in chap_to_part and chap_to_part[f] != emitted_part:
            emitted_part = chap_to_part[f]
            out += [f'@part {emitted_part}', '']
            print(f'  [分编] -> @part {emitted_part}')
        if a.strip_cites:
            body = strip_cites(body)
        out += [f'{mark} {t}', '', body, '']
        print(f'  {f} -> {mark} {t}')

    with open(a.output, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(out).rstrip('\n') + '\n')
    print(f'已生成: {a.output} ({len(files)} 章)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
