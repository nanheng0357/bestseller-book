#!/usr/bin/env python3
"""从 drafts/ 生成终稿 DOCX（标准构建脚本，代替每次手写排版代码）。

用法:
    python3 bin/make_docx.py --dir drafts/ --title "书名" --author "作者" \\
        --output 终稿.docx [--subtitle 副标题] [--cover 封面.jpg] [--strip-cites]

按 references/typesetting.md 执行:封面页 / 目录页(Word自动目录域) / 正文。
正文块:段落、`##`(二级标题)、`>`示例块、`!> `警示块、`|`表格、列表。
"""
import argparse
import datetime
import os
import re
import sys

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blocks import (  # noqa: E402  三端共用块解析
    parse_blocks, split_title_body, chapter_sort_key, load_parts_meta)
from blocks import strip_cites as _strip_cites

BOLD_RE = re.compile(r'\*\*(.+?)\*\*')
GOLD = RGBColor(0xB8, 0x68, 0x2F)

DOCX_THEMES = {
    'copper': {
        'accent_rgb': RGBColor(0xB8, 0x68, 0x2F),
        'border_hex': 'B8682F',
        'quote_bg': 'F7F2E8',
        'warn_bg': 'FDF8EE',
        'tbl_head_bg': 'F5F0E8',
    },
    'business': {
        'accent_rgb': RGBColor(0x2F, 0x5D, 0x8A),
        'border_hex': '2F5D8A',
        'quote_bg': 'EEF2F6',
        'warn_bg': 'F4F7FA',
        'tbl_head_bg': 'E2E8EF',
    },
    'warm': {
        'accent_rgb': RGBColor(0xA4, 0x71, 0x3A),
        'border_hex': 'A4713A',
        'quote_bg': 'FAF5EC',
        'warn_bg': 'FDF6EE',
        'tbl_head_bg': 'F4EBDD',
    },
    'magazine': {
        'accent_rgb': RGBColor(0x8A, 0x5A, 0x2B),
        'border_hex': 'B03A2E',
        'quote_bg': 'F9F4EE',
        'warn_bg': 'FCF2F0',
        'tbl_head_bg': 'F2E9DF',
    },
}


def set_font(run, east_asia='宋体', west='Times New Roman', size=12, bold=False,
             color=None):
    run.font.name = west
    run.element.rPr.rFonts.set(qn('w:eastAsia'), east_asia)
    run.font.size = Pt(size)
    run.font.bold = bold
    if color is not None:
        run.font.color.rgb = color


def add_runs(p, text, **kw):
    """处理 **加粗** 行内标记。"""
    pos = 0
    for m in BOLD_RE.finditer(text):
        if m.start() > pos:
            set_font(p.add_run(text[pos:m.start()]), **kw)
        set_font(p.add_run(m.group(1)), bold=True, **kw)
        pos = m.end()
    if pos < len(text):
        set_font(p.add_run(text[pos:]), **kw)


def set_shading(p, fill):
    pPr = p._p.get_or_add_pPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:fill'), fill)
    pPr.append(shd)


def set_para_border(p, color='B8682F', sides=('left',), sz='18'):
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement('w:pBdr')
    for side in sides:
        el = OxmlElement(f'w:{side}')
        el.set(qn('w:val'), 'single')
        el.set(qn('w:sz'), sz)
        el.set(qn('w:color'), color)
        el.set(qn('w:space'), '8')
        pBdr.append(el)
    pPr.append(pBdr)


def add_toc_field(p):
    """Word 自动目录域（打开后右键更新域）。"""
    run = p.add_run()
    for ftype, instr in (('begin', None), (None, 'TOC \\o "1-2" \\h \\z \\u'),
                         ('end', None)):
        if instr is not None:
            it = OxmlElement('w:instrText')
            it.set(qn('xml:space'), 'preserve')
            it.text = instr
            run._r.append(it)
        else:
            fc = OxmlElement('w:fldChar')
            fc.set(qn('w:fldCharType'), ftype)
            run._r.append(fc)
    p.add_run('（在 Word 中右键"更新域"以生成目录）').font.size = Pt(9)


def add_page_number(paragraph):
    run = paragraph.add_run()
    for ftype, instr in (('begin', None), (None, 'PAGE'), ('end', None)):
        if instr is not None:
            it = OxmlElement('w:instrText')
            it.set(qn('xml:space'), 'preserve')
            it.text = instr
            run._r.append(it)
        else:
            fc = OxmlElement('w:fldChar')
            fc.set(qn('w:fldCharType'), ftype)
            run._r.append(fc)


def body_paragraph(doc, text, strip_cites):
    if strip_cites:
        text = _strip_cites(text)
    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(24)
    p.paragraph_format.line_spacing = 1.75
    p.paragraph_format.space_after = Pt(6)
    add_runs(p, text)
    return p


def example_block(doc, lines, strip_cites, th=None):
    th = th or DOCX_THEMES['copper']
    for t in lines:
        if strip_cites:
            t = _strip_cites(t)
        p = doc.add_paragraph()
        p.paragraph_format.first_line_indent = Pt(24)
        p.paragraph_format.line_spacing = 1.65
        p.paragraph_format.space_after = Pt(4)
        add_runs(p, t)
        set_shading(p, th['quote_bg'])
        set_para_border(p, color=th['border_hex'], sides=('left',))


def warn_block(doc, lines, strip_cites, th=None):
    th = th or DOCX_THEMES['copper']
    for i, t in enumerate(lines):
        if strip_cites:
            t = _strip_cites(t)
        if i == 0 and not t.startswith('⚠'):
            t = '⚠ ' + t
        p = doc.add_paragraph()
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.space_after = Pt(2)
        add_runs(p, t)
        set_shading(p, th['warn_bg'])
        set_para_border(p, color=th['border_hex'], sides=('top', 'left', 'bottom', 'right'))


def add_table(doc, rows, strip_cites, th=None):
    if not rows:
        return
    th = th or DOCX_THEMES['copper']
    tb = doc.add_table(rows=len(rows), cols=len(rows[0]))
    tb.style = 'Table Grid'
    for ri, row in enumerate(rows):
        for ci, cell in enumerate(row):
            if strip_cites:
                cell = _strip_cites(cell)
            c = tb.cell(ri, ci)
            c.text = ''
            prun = c.paragraphs[0].add_run(cell)
            set_font(prun, size=10.5, bold=(ri == 0))
            if ri == 0:
                shading = OxmlElement('w:shd')
                shading.set(qn('w:val'), 'clear')
                shading.set(qn('w:fill'), th['tbl_head_bg'])
                c._tc.get_or_add_tcPr().append(shading)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def add_figure(doc, alt, src):
    if os.path.exists(src):
        doc.add_paragraph().add_run().add_picture(src, width=Cm(13))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = cap.add_run(alt if alt else '')
    r.font.size = Pt(9)
    r.font.color.rgb = RGBColor(0x76, 0x6F, 0x69)


def main():
    ap = argparse.ArgumentParser(description='drafts/ → 终稿 DOCX')
    ap.add_argument('--dir', required=True)
    ap.add_argument('--title', required=True)
    ap.add_argument('--author', default='')
    ap.add_argument('--subtitle', default='')
    ap.add_argument('--cover', default='')
    ap.add_argument('--flyleaf-image', default='', help='扉页引导图片/二维码路径，可选')
    ap.add_argument('--flyleaf-caption', default='', help='扉页引导图片下方文案，可选')
    ap.add_argument('--theme', default='copper', choices=['copper', 'business', 'warm', 'magazine'],
                    help='出版视觉主题（copper/business/warm/magazine）')
    ap.add_argument('--parts-json', default='', help='分编配置 JSON 路径，可选（默认自动探测 book-meta.json）')
    ap.add_argument('--strip-cites', action='store_true',
                    help='清除【S001】/【S-new-N】编辑标记(终稿交付用)')
    ap.add_argument('--output', required=True)
    a = ap.parse_args()

    chap_to_part, part_leads, _meta_theme, _part_order = load_parts_meta(a.parts_json, a.dir, a.output)

    files = sorted((f for f in os.listdir(a.dir)
                    if f.lower().endswith(('.txt', '.md'))),
                   key=chapter_sort_key)  # 智能章序：前言→第N章(数字序)→后记
    # 排除输出文件本身（避免 --output 写进 --dir 时下次吞掉自己的输出）
    _out_abs = os.path.abspath(a.output)
    files = [f for f in files
             if os.path.abspath(os.path.join(a.dir, f)) != _out_abs]
    if not files:
        print('ERROR: 目录下没有找到 .txt/.md 稿件文件')
        return 1

    doc = Document()
    sec = doc.sections[0]
    sec.top_margin, sec.bottom_margin = Cm(2.54), Cm(2.54)
    sec.left_margin, sec.right_margin = Cm(3.18), Cm(3.18)

    # 页眉:书名;页脚:页码居中
    sec.header.paragraphs[0].text = a.title
    fp = sec.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    add_page_number(fp)

    # 封面页
    if a.cover and os.path.exists(a.cover):
        doc.add_paragraph().add_run().add_picture(a.cover, width=Cm(13))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    for _ in range(4):
        doc.add_paragraph()
    t = doc.add_paragraph()
    t.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(t.add_run(a.title), east_asia='黑体', size=26, bold=True)
    th = DOCX_THEMES.get(a.theme, DOCX_THEMES['copper'])
    if a.subtitle:
        st = doc.add_paragraph()
        st.alignment = WD_ALIGN_PARAGRAPH.CENTER
        set_font(st.add_run(a.subtitle), east_asia='黑体', size=16, color=th['accent_rgb'])
    au = doc.add_paragraph()
    au.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(au.add_run(a.author), east_asia='黑体', size=14)
    dt = doc.add_paragraph()
    dt.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(dt.add_run(datetime.date.today().strftime('%Y年%m月')), size=12)
    if a.flyleaf_image and os.path.exists(a.flyleaf_image):
        qp = doc.add_paragraph()
        qp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        qp.paragraph_format.space_before = Pt(14)
        qp.add_run().add_picture(a.flyleaf_image, width=Cm(9.5))
        if a.flyleaf_caption and a.flyleaf_caption.strip():
            cap_lines = [p.strip() for p in re.split(r'\r?\n|\|', a.flyleaf_caption) if p.strip()]
            if cap_lines:
                cp = doc.add_paragraph()
                cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
                cp.paragraph_format.space_before = Pt(4)
                set_font(cp.add_run('\n'.join(cap_lines)), size=10, color=RGBColor(0x76, 0x6F, 0x69))
    doc.add_page_break()

    # 目录页（Word 自动目录域）
    hp = doc.add_paragraph()
    hp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(hp.add_run('目录'), east_asia='黑体', size=16, bold=True)
    add_toc_field(doc.add_paragraph())
    doc.add_page_break()

    # 正文
    first_chapter = True
    emitted_part = ''
    part_seq = 0
    for f in files:
        title, body_lines = split_title_body(os.path.join(a.dir, f))
        if not title:
            print(f'WARNING: {f} 没有章节标题,已跳过')
            continue
        if f in chap_to_part and chap_to_part[f] != emitted_part:
            emitted_part = chap_to_part[f]
            part_seq += 1
            lead_paras = part_leads.get(emitted_part) or []
            if lead_paras:
                if not first_chapter:
                    doc.add_page_break()
                first_chapter = False
                pk = doc.add_paragraph()
                pk.alignment = WD_ALIGN_PARAGRAPH.CENTER
                pk.paragraph_format.space_before = Pt(36)
                set_font(pk.add_run(f'PART {part_seq:02d}'), size=10, color=th['accent_rgb'])
                pt = doc.add_paragraph()
                pt.alignment = WD_ALIGN_PARAGRAPH.CENTER
                pt.paragraph_format.space_after = Pt(18)
                set_font(pt.add_run(f'第{part_seq}部　{emitted_part}'), east_asia='黑体', size=20, bold=True)
                for lp in lead_paras:
                    body_paragraph(doc, lp, a.strip_cites)
        if not first_chapter:
            doc.add_page_break()
        first_chapter = False
        hp = doc.add_paragraph()
        hp.style = doc.styles['Heading 1']
        hr = hp.add_run(title.lstrip('#').strip())
        hr.font.name = 'Times New Roman'
        hr.element.rPr.rFonts.set(qn('w:eastAsia'), '黑体')
        hr.font.size = Pt(16)
        hr.font.bold = True
        hp.alignment = WD_ALIGN_PARAGRAPH.CENTER

        for kind, payload in parse_blocks(body_lines):
            if kind == 'warn':
                warn_block(doc, payload, a.strip_cites, th)
            elif kind == 'quote':
                example_block(doc, payload, a.strip_cites, th)
            elif kind == 'figure':
                alt, fsrc = payload
                if not os.path.isabs(fsrc):
                    fsrc = os.path.join(a.dir, fsrc)
                add_figure(doc, alt, fsrc)
            elif kind == 'table':
                add_table(doc, payload, a.strip_cites, th)
            elif kind in ('h2', 'h3'):
                hp2 = doc.add_paragraph()
                hp2.style = doc.styles['Heading 2']
                hr2 = hp2.add_run(payload)
                hr2.font.name = 'Times New Roman'
                hr2.element.rPr.rFonts.set(qn('w:eastAsia'), '黑体')
                hr2.font.size = Pt(14)
                hr2.font.bold = True
            elif kind == 'ul':
                for item in payload:
                    p = doc.add_paragraph(style='List Bullet')
                    add_runs(p, _strip_cites(item) if a.strip_cites else item)
            elif kind == 'ol':
                for item in payload:
                    p = doc.add_paragraph(style='List Number')
                    add_runs(p, _strip_cites(item) if a.strip_cites else item)
            else:  # para:段内物理行各成一段(保持原有行为)
                for pline in payload.split('\n'):
                    if pline.strip():
                        body_paragraph(doc, pline, a.strip_cites)

    doc.save(a.output)
    print(f'已生成: {a.output} ({len(files)} 章)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
