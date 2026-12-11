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
    ap.add_argument('--cover', default='', help='完整封面图片路径,可选')
    ap.add_argument('--cover-art', default='', help='无字出版级封面底画路径(右栏叠加矢量竖排层次),可选')
    ap.add_argument('--cover-accent', default='', help='竖排主标题高亮铜金字词,可选')
    ap.add_argument('--selling-points', default='', help='封面竖排核心卖点(以 | 分隔最多2行),可选')
    ap.add_argument('--cover-layout', default='', help='封面版式(editorial|fullbleed),可选')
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

    out = ['---',
           f'title: {a.title}',
           f'subtitle: {a.subtitle}',
           f'author: {a.author}',
           f'slug: {a.slug}',
           f'themes: {a.themes}',
           f'header: {a.header or a.title}']
    if a.cover:
        out.append(f'cover: {a.cover}')
    if a.cover_art:
        out.append(f'cover_art: {a.cover_art}')
    if a.cover_accent:
        out.append(f'cover_accent: {a.cover_accent}')
    if a.selling_points:
        out.append(f'selling_points: {a.selling_points}')
    if a.cover_layout:
        out.append(f'cover_layout: {a.cover_layout}')
    out += ['---', '']

    for f in files:
        title, body = split_title_body(os.path.join(a.dir, f))
        if not title:
            print(f'WARNING: {f} 没有章节标题,已跳过')
            continue
        mark, t = chapter_mark(title)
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
