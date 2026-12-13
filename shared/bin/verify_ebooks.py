#!/usr/bin/env python3
"""Stage 6 电子书（EPUB3 & 精装 HTML）离线质量验收脚本。

用法:
    python3 verify_ebooks.py <file.epub|file.html> [--drafts drafts/] [--expect-stripped] [--json]
"""
import argparse
import html as _html
import json
import os
import posixpath
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blocks import chapter_sort_key, split_title_body  # noqa: E402

CITE_LEAK_RE = re.compile(r'【S(?:-new-\d+|\d+)】')
TODO_LEAK_RE = re.compile(r'\[待核实\]')
TAG_STRIP_RE = re.compile(r'<[^>]+>')
IMG_SRC_RE = re.compile(r'<img\b[^>]*\bsrc=["\']([^"\']+)["\']', re.I)


def _expected_chapter_count(drafts_dir):
    if not drafts_dir or not os.path.isdir(drafts_dir):
        return None
    files = sorted(
        [f for f in os.listdir(drafts_dir) if f.lower().endswith(('.md', '.txt')) and os.path.isfile(os.path.join(drafts_dir, f))],
        key=chapter_sort_key,
    )
    count = 0
    for f in files:
        title, _ = split_title_body(os.path.join(drafts_dir, f))
        if title:
            count += 1
    return count


def _strip_tags(text):
    return _html.unescape(TAG_STRIP_RE.sub(' ', text or ''))


def verify_epub(epub_path, drafts_dir=None, expect_stripped=False):
    errors = []
    warnings = []
    cite_leaks = []
    todo_leaks = []
    broken_images = []
    chapter_count = 0
    media_count = 0

    if not os.path.isfile(epub_path):
        return {
            'kind': 'epub',
            'ok': False,
            'fileName': os.path.basename(epub_path),
            'path': os.path.abspath(epub_path),
            'sizeBytes': 0,
            'chapterCount': 0,
            'expectedChapters': _expected_chapter_count(drafts_dir),
            'mediaCount': 0,
            'brokenImages': [],
            'citeLeaks': [],
            'todoLeaks': [],
            'warnings': [],
            'errors': [f'文件不存在: {epub_path}'],
        }

    size_bytes = os.path.getsize(epub_path)
    expected = _expected_chapter_count(drafts_dir)

    try:
        with zipfile.ZipFile(epub_path, 'r') as zf:
            names = zf.namelist()
            name_set = set(names)
            if not names or names[0] != 'mimetype':
                errors.append('mimetype 不是 EPUB ZIP 首个条目')
            if 'META-INF/container.xml' not in name_set:
                errors.append('缺少 META-INF/container.xml')
            else:
                c_xml = ET.fromstring(zf.read('META-INF/container.xml'))
                rf = c_xml.find('.//{urn:oasis:names:tc:opendocument:xmlns:container}rootfile')
                opf_path = rf.get('full-path') if rf is not None else ''
                if not opf_path or opf_path not in name_set:
                    errors.append(f'OPF 清单缺失: {opf_path}')

            ch_xhtmls = sorted([n for n in names if re.match(r'^EPUB/ch\d+\.xhtml$', n)])
            chapter_count = len(ch_xhtmls)
            media_count = sum(1 for n in names if n.startswith('EPUB/images/') and not n.endswith('/'))

            for xname in ch_xhtmls:
                raw = zf.read(xname).decode('utf-8', errors='replace')
                plain = _strip_tags(raw)
                for m in CITE_LEAK_RE.finditer(plain):
                    if len(cite_leaks) < 30:
                        cite_leaks.append(f'{xname}: {m.group(0)}')
                for _ in TODO_LEAK_RE.finditer(plain):
                    if len(todo_leaks) < 30:
                        todo_leaks.append(f'{xname}: [待核实]')

                xdir = posixpath.dirname(xname)
                for src_m in IMG_SRC_RE.finditer(raw):
                    src = src_m.group(1).strip()
                    if src.startswith(('data:', 'http://', 'https://')):
                        continue
                    resolved = posixpath.normpath(posixpath.join(xdir, src))
                    if resolved not in name_set:
                        broken_images.append(f'{xname} -> {src}')

            if expected is not None and expected > 0 and chapter_count != expected:
                errors.append(f'EPUB 章节数不一致：含 {chapter_count} 篇，drafts/ 应有 {expected} 篇')
            if chapter_count == 0:
                errors.append('EPUB 中未发现正文章节 XHTML')
            if broken_images:
                errors.append(f'发现 {len(broken_images)} 处失效内部图片引用：{broken_images[0]}')
    except Exception as exc:
        errors.append(f'EPUB 解析失败: {exc}')

    if expect_stripped and cite_leaks:
        errors.append(f'开启 --strip-cites 后仍检测到 {len(cite_leaks)} 处引用标签残留')
    elif cite_leaks:
        warnings.append(f'检测到 {len(cite_leaks)} 处内部引用标签')
    if todo_leaks:
        warnings.append(f'检测到 {len(todo_leaks)} 处 [待核实] 标记')

    return {
        'kind': 'epub',
        'ok': len(errors) == 0,
        'fileName': os.path.basename(epub_path),
        'path': os.path.abspath(epub_path),
        'sizeBytes': size_bytes,
        'chapterCount': chapter_count,
        'expectedChapters': expected,
        'mediaCount': media_count,
        'brokenImages': broken_images,
        'citeLeaks': cite_leaks,
        'todoLeaks': todo_leaks,
        'warnings': warnings,
        'errors': errors,
    }


def verify_html(html_path, drafts_dir=None, expect_stripped=False):
    errors = []
    warnings = []
    cite_leaks = []
    todo_leaks = []
    chapter_count = 0
    preset = ''

    if not os.path.isfile(html_path):
        return {
            'kind': 'html',
            'ok': False,
            'fileName': os.path.basename(html_path),
            'path': os.path.abspath(html_path),
            'sizeBytes': 0,
            'chapterCount': 0,
            'expectedChapters': _expected_chapter_count(drafts_dir),
            'preset': '',
            'citeLeaks': [],
            'todoLeaks': [],
            'warnings': [],
            'errors': [f'文件不存在: {html_path}'],
        }

    size_bytes = os.path.getsize(html_path)
    expected = _expected_chapter_count(drafts_dir)
    txt = open(html_path, 'r', encoding='utf-8', errors='replace').read()

    pm = re.search(r'data-preset=["\']([^"\']+)["\']', txt)
    if pm:
        preset = pm.group(1)

    if re.search(r'<(?:script|link|img)\b[^>]+\b(?:src|href)=["\']https?://', txt, re.I):
        errors.append('HTML 内存在外部 HTTP(S) 链接资源，违反单文件离线交付规范')

    m_ch = re.search(r'const\s+CH\s*=\s*', txt)
    if not m_ch:
        errors.append('HTML 中未检测到内嵌章节数组 const CH')
    else:
        try:
            chapters, _ = json.JSONDecoder().raw_decode(txt, m_ch.end())
            if not isinstance(chapters, list):
                errors.append('内嵌 CH 数据结构非数组')
            else:
                chapter_count = len(chapters)
                for idx, ch in enumerate(chapters, start=1):
                    ch_title = str(ch.get('t', f'第{idx}章'))
                    plain = _strip_tags(str(ch.get('h', '')))
                    for m in CITE_LEAK_RE.finditer(plain):
                        if len(cite_leaks) < 30:
                            cite_leaks.append(f'{ch_title}: {m.group(0)}')
                    for _ in TODO_LEAK_RE.finditer(plain):
                        if len(todo_leaks) < 30:
                            todo_leaks.append(f'{ch_title}: [待核实]')
        except Exception as exc:
            errors.append(f'内嵌 CH JSON 解析失败: {exc}')

    if expected is not None and expected > 0 and chapter_count != expected:
        errors.append(f'HTML 章节数不一致：含 {chapter_count} 篇，drafts/ 应有 {expected} 篇')
    if chapter_count == 0 and not errors:
        errors.append('HTML 内嵌章节列表为空')
    if expect_stripped and cite_leaks:
        errors.append(f'开启 --strip-cites 后仍检测到 {len(cite_leaks)} 处引用标签残留')
    elif cite_leaks:
        warnings.append(f'检测到 {len(cite_leaks)} 处内部引用标签')
    if todo_leaks:
        warnings.append(f'检测到 {len(todo_leaks)} 处 [待核实] 标记')

    return {
        'kind': 'html',
        'ok': len(errors) == 0,
        'fileName': os.path.basename(html_path),
        'path': os.path.abspath(html_path),
        'sizeBytes': size_bytes,
        'chapterCount': chapter_count,
        'expectedChapters': expected,
        'preset': preset,
        'citeLeaks': cite_leaks,
        'todoLeaks': todo_leaks,
        'warnings': warnings,
        'errors': errors,
    }


def main():
    ap = argparse.ArgumentParser(description='Stage 6 EPUB3 / 精装 HTML 质量验收')
    ap.add_argument('target_path', help='待验收的 .epub 或 .html 文件路径')
    ap.add_argument('--drafts', default=None, help='可选：对应 drafts/ 目录用于章节数对齐')
    ap.add_argument('--expect-stripped', action='store_true', help='严格检查零 【Sxxx】 引用残留')
    ap.add_argument('--json', action='store_true', help='输出 JSON 格式报告')
    args = ap.parse_args()

    ext = os.path.splitext(args.target_path)[1].lower()
    if ext == '.epub':
        res = verify_epub(args.target_path, drafts_dir=args.drafts, expect_stripped=args.expect_stripped)
    elif ext in ('.html', '.htm'):
        res = verify_html(args.target_path, drafts_dir=args.drafts, expect_stripped=args.expect_stripped)
    else:
        print(f'ERROR: 不支持的文件后缀 {ext}，仅支持 .epub / .html', file=sys.stderr)
        return 2

    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(
            f"{res['kind'].upper()} 验收 {'通过' if res['ok'] else '失败'}: {res['fileName']} "
            f"(章:{res['chapterCount']}, 引用残留:{len(res['citeLeaks'])})"
        )
        for e in res['errors']:
            print(f'[ERROR] {e}')
        for w in res['warnings']:
            print(f'[WARNING] {w}')
    return 0 if res['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
