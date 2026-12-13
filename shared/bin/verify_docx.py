#!/usr/bin/env python3
"""终稿 DOCX 质量验收脚本（检查标题对齐、引用标签清除、媒体图片与表格结构）。

用法:
    python3 verify_docx.py <终稿.docx> [--drafts drafts/] [--expect-stripped] [--json]
"""
import argparse
import json
import os
import re
import sys
import zipfile

from docx import Document

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blocks import chapter_sort_key, split_title_body  # noqa: E402

CITE_LEAK_RE = re.compile(r'【S(?:-new-\d+|\d+)】')
TODO_LEAK_RE = re.compile(r'\[待核实\]')


def verify_docx(docx_path, drafts_dir=None, expect_stripped=False):
    errors = []
    warnings = []
    cite_leaks = []
    todo_leaks = []

    if not os.path.isfile(docx_path):
        return {
            'ok': False,
            'fileName': os.path.basename(docx_path),
            'path': os.path.abspath(docx_path),
            'sizeBytes': 0,
            'paragraphCount': 0,
            'heading1Count': 0,
            'heading2Count': 0,
            'tableCount': 0,
            'mediaCount': 0,
            'expectedChapters': None,
            'citeLeaks': [],
            'todoLeaks': [],
            'warnings': [],
            'errors': [f'文件不存在: {docx_path}'],
        }

    size_bytes = os.path.getsize(docx_path)
    doc = Document(docx_path)

    non_empty_paras = 0
    h1_titles = []
    h2_count = 0

    def scan_text(loc, text):
        if not text:
            return
        for m in CITE_LEAK_RE.finditer(text):
            if len(cite_leaks) < 30:
                cite_leaks.append(f'{loc}: {m.group(0)} ({text.strip()[:45]})')
        for _ in TODO_LEAK_RE.finditer(text):
            if len(todo_leaks) < 30:
                todo_leaks.append(f'{loc}: [待核实] ({text.strip()[:45]})')

    for idx, p in enumerate(doc.paragraphs, start=1):
        txt = (p.text or '').strip()
        if txt:
            non_empty_paras += 1
        sname = p.style.name if p.style else ''
        if sname == 'Heading 1' and txt:
            h1_titles.append(txt)
        elif sname == 'Heading 2' and txt:
            h2_count += 1
        scan_text(f'段落#{idx}', p.text)

    for tidx, tbl in enumerate(doc.tables, start=1):
        for ridx, row in enumerate(tbl.rows, start=1):
            for cidx, cell in enumerate(row.cells, start=1):
                scan_text(f'表格#{tidx}({ridx},{cidx})', cell.text)

    media_count = 0
    try:
        with zipfile.ZipFile(docx_path, 'r') as zf:
            media_count = sum(1 for n in zf.namelist() if n.startswith('word/media/') and not n.endswith('/'))
    except Exception as exc:
        errors.append(f'DOCX ZIP 结构损坏: {exc}')

    expected_chapters = None
    if drafts_dir and os.path.isdir(drafts_dir):
        ch_files = sorted(
            [f for f in os.listdir(drafts_dir) if f.endswith(('.md', '.txt'))],
            key=chapter_sort_key,
        )
        expected_titles = []
        for cf in ch_files:
            title, _ = split_title_body(os.path.join(drafts_dir, cf))
            if title:
                expected_titles.append(title)
        expected_chapters = len(expected_titles)
        if expected_chapters > 0 and len(h1_titles) != expected_chapters:
            errors.append(
                f'一级章节数不一致：DOCX 含 {len(h1_titles)} 章，drafts/ 应有 {expected_chapters} 章'
            )

    if non_empty_paras < 3:
        errors.append(f'正文有效段落过少（仅 {non_empty_paras} 段）')
    if len(h1_titles) == 0:
        errors.append('未检测到任何 Heading 1 章节标题')
    if expect_stripped and cite_leaks:
        errors.append(f'开启 --strip-cites 后仍检测到 {len(cite_leaks)} 处引用标签残留')
    elif cite_leaks:
        warnings.append(f'检测到 {len(cite_leaks)} 处内部引用标签（当前未要求 strip-cites）')
    if todo_leaks:
        warnings.append(f'检测到 {len(todo_leaks)} 处 [待核实] 标记残留')

    return {
        'ok': len(errors) == 0,
        'fileName': os.path.basename(docx_path),
        'path': os.path.abspath(docx_path),
        'sizeBytes': size_bytes,
        'paragraphCount': non_empty_paras,
        'heading1Count': len(h1_titles),
        'heading2Count': h2_count,
        'tableCount': len(doc.tables),
        'mediaCount': media_count,
        'expectedChapters': expected_chapters,
        'citeLeaks': cite_leaks,
        'todoLeaks': todo_leaks,
        'warnings': warnings,
        'errors': errors,
    }


def main():
    ap = argparse.ArgumentParser(description='终稿 DOCX 结构与残留检查')
    ap.add_argument('docx_path', help='待验收的 .docx 文件路径')
    ap.add_argument('--drafts', default=None, help='可选：对应 drafts/ 目录用于章节数对齐')
    ap.add_argument('--expect-stripped', action='store_true', help='严格检查零 【Sxxx】 引用残留')
    ap.add_argument('--json', action='store_true', help='输出 JSON 格式报告')
    args = ap.parse_args()

    res = verify_docx(args.docx_path, drafts_dir=args.drafts, expect_stripped=args.expect_stripped)
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(
            f"DOCX 验收 {'通过' if res['ok'] else '失败'}: {res['fileName']} "
            f"(章:{res['heading1Count']}, 节:{res['heading2Count']}, 段:{res['paragraphCount']}, "
            f"表:{res['tableCount']}, 图:{res['mediaCount']})"
        )
        for e in res['errors']:
            print(f'[ERROR] {e}')
        for w in res['warnings']:
            print(f'[WARNING] {w}')
    return 0 if res['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
