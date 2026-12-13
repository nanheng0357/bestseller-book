#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 drafts/ 文稿生成 EPUB 电子书(一句话触发)。

用法:
    bin/make_epub.py --dir drafts/ --title "书名" --author "作者" --output book.epub [--cover cover.jpg] [--strip-cites]

输入约定:
    --dir 下每章一个 .txt/.md 文件,文件名排序即章节顺序;
    每文件首个非空行为章节标题(支持"第X章 标题"或 Markdown 的 "# 标题"),
    其余内容按空行分段,每段生成一个 <p>(CSS 首行缩进 2em,即两个字符)。
    特殊块(`> `/`!> ` 开头行)降级为普通段落,自动去掉前缀标记(警示块保留"⚠ ")。

实现说明(2026-10-03 重写):
    不再依赖 ebooklib,改用手写 EPUB3 模板 + 系统 Info-ZIP `zip` 打包。
    起因:实测中 ebooklib 产出的包在用户真机阅读器上打不开,手写方案一次通过。
    硬规则:
      1. 包内一切文件名必须 ASCII(封面强制改名为 cover.png,中文文件名会导致部分阅读器拒开)。
      2. mimetype 必须是 zip 首个条目且不压缩。
      3. 目录双保险:EPUB3 nav(xmlns:epub 声明在 <html> 上)+ EPUB2 ncx;ncx 的 dtb:uid
         必须与 OPF 的 dc:identifier 一致;目录页 linear 进 spine(封面→扉页→目录→正文)。
      4. 构建后自动自检,不通过则非零退出,不让坏包流出。
"""

import argparse
import html
import os
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blocks import parse_blocks, split_title_body  # noqa: E402
from blocks import strip_cites as _strip_cites  # noqa: E402
from blocks import chapter_sort_key, load_parts_meta  # noqa: E402

EPUB_THEMES = {
    "copper": {
        "accent": "#A77638",
        "line": "#C6A67D",
        "quote_bg": "#F9F6F1",
        "warn_bg": "#FCF8F0",
        "warn_accent": "#9C3227",
        "tbl_bg": "#F5F0E8",
        "ink": "#232323",
    },
    "business": {
        "accent": "#2F5D8A",
        "line": "#6F93B8",
        "quote_bg": "#F2F6FA",
        "warn_bg": "#F8F4F4",
        "warn_accent": "#9E3434",
        "tbl_bg": "#E5ECF4",
        "ink": "#1C2733",
    },
    "warm": {
        "accent": "#A4713A",
        "line": "#CFA574",
        "quote_bg": "#FAF5EC",
        "warn_bg": "#FDF6EE",
        "warn_accent": "#B0563A",
        "tbl_bg": "#F4EBDD",
        "ink": "#2C221A",
    },
    "magazine": {
        "accent": "#8A5A2B",
        "line": "#B03A2E",
        "quote_bg": "#F9F4EE",
        "warn_bg": "#FCF2F0",
        "warn_accent": "#B03A2E",
        "tbl_bg": "#F2E9DF",
        "ink": "#251F1B",
    },
}


def build_css(theme_name="copper"):
    th = EPUB_THEMES.get(theme_name, EPUB_THEMES["copper"])
    return (
        f"body {{ font-family: serif; line-height: 2.05; margin: 5%; color: {th['ink']}; }}\n"
        f"h1 {{ font-size: 1.5em; text-align: center; margin: 2em 0 1em; color: {th['ink']}; }}\n"
        f"h2 {{ font-size: 1.2em; margin: 1.5em 0 0.8em; color: {th['accent']}; border-bottom: 1px solid {th['line']}; padding-bottom: 0.25em; }}\n"
        f"h3 {{ font-size: 1.08em; margin: 1.2em 0 0.5em; color: {th['ink']}; }}\n"
        "p { text-indent: 2em; margin: 0.65em 0; text-align: justify; }\n"
        ".title-page { text-align: center; margin-top: 24%; }\n"
        ".title-page h1 { font-size: 2em; margin-bottom: 0.4em; }\n"
        f".title-page .subtitle {{ font-size: 1.15em; color: {th['accent']}; margin-bottom: 1.2em; }}\n"
        ".title-page .author { margin-top: 1.8em; font-size: 1.1em; }\n"
        ".flyleaf-guide { margin-top: 2.2em; text-align: center; text-indent: 0; }\n"
        ".flyleaf-guide img { max-width: 82%; width: 420px; height: auto; border-radius: 6px; }\n"
        ".flyleaf-guide .guide-cap { margin-top: 0.6em; font-size: 0.95em; color: #766f69; line-height: 1.6; }\n"
        f"blockquote.quote-block {{ margin: 1em 0; padding: 0.75em 0.95em; background: {th['quote_bg']}; border-left: 3px solid {th['line']}; text-indent: 0; }}\n"
        "blockquote.quote-block p { text-indent: 2em; margin: 0.35em 0; line-height: 1.95; }\n"
        f".warn-block {{ margin: 1em 0; padding: 0.65em 0.9em; background: {th['warn_bg']}; border: 1px solid {th['line']}; border-left: 3px solid {th['warn_accent']}; }}\n"
        ".warn-block p { text-indent: 0; margin: 0.2em 0; }\n"
        "table { border-collapse: collapse; margin: 1em 0; width: 100%; }\n"
        f"th, td {{ border: 1px solid {th['line']}; padding: 0.4em 0.6em; text-align: left; }}\n"
        f"th {{ background: {th['tbl_bg']}; color: {th['accent']}; }}\n"
        ".figcap { font-size: 0.85em; color: #766f69; }\n"
    )


CSS = build_css("copper")

XHTML_HEAD = (
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<!DOCTYPE html>\n'
    '<html xmlns="http://www.w3.org/1999/xhtml" '
    'xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh" lang="zh">\n'
    '<head>\n<title>{title}</title>\n'
    '<link rel="stylesheet" type="text/css" href="style.css"/>\n'
    '</head>\n<body>\n'
)
XHTML_TAIL = "</body>\n</html>\n"

MEDIA_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
}


def esc(s):
    return html.escape(s, quote=True)


def ascii_cover_name(cover_path):
    ext = os.path.splitext(cover_path)[1].lower() or ".png"
    if ext not in MEDIA_TYPES:
        ext = ".png"
    return "cover" + ext


def render_block(block, img_dir, img_state, epub_img_dir):
    kind, payload = block
    if kind == "h2":
        return "<h2>" + esc(payload) + "</h2>"
    if kind == "h3":
        return "<h3>" + esc(payload) + "</h3>"
    if kind == "figure":
        alt, fsrc = payload
        path = fsrc if os.path.isabs(fsrc) else os.path.join(img_dir, fsrc)
        if not os.path.exists(path):
            print("WARNING: 图片不存在已跳过: " + fsrc)
            return ""
        seq, cache = img_state
        if path not in cache:
            ext = os.path.splitext(path)[1].lower() or ".png"
            iname = "img%d%s" % (seq[0], ext)
            seq[0] += 1
            shutil.copy(path, os.path.join(epub_img_dir, iname))
            cache[path] = iname
        iname = cache[path]
        return (
            '<p style="text-indent:0;text-align:center">'
            '<img src="images/' + esc(iname) + '" alt="' + esc(alt) + '"/>'
            '<br/><span class="figcap">' + esc(alt) + "</span></p>"
        )
    if kind == "table":
        trs = []
        for ri, row in enumerate(payload):
            tag = "th" if ri == 0 else "td"
            cells = "".join("<%s>%s</%s>" % (tag, esc(c), tag) for c in row)
            trs.append("<tr>" + cells + "</tr>")
        return "<table>" + "".join(trs) + "</table>"
    if kind == "quote":
        inner = "".join("<p>" + esc(l) + "</p>" for l in payload)
        return '<blockquote class="quote-block">' + inner + "</blockquote>"
    if kind == "warn":
        lines = [
            ("⚠ " + l) if not l.startswith("⚠") else l
            for l in payload
        ]
        inner = "".join("<p>" + esc(l) + "</p>" for l in lines)
        return '<div class="warn-block">' + inner + "</div>"
    if kind in ("ul", "ol"):
        tag = "ul" if kind == "ul" else "ol"
        items = "".join("<li>" + esc(i) + "</li>" for i in payload)
        return '<%s style="text-indent:0">%s</%s>' % (tag, items, tag)
    return "<p>" + "<br/>".join(esc(l) for l in payload.split("\n")) + "</p>"


def verify_epub(path, expect_chapters=None):
    import zipfile
    import xml.etree.ElementTree as ET

    msgs = []

    def fail(m):
        msgs.append("FAIL: " + m)

    try:
        z = zipfile.ZipFile(path)
    except Exception as e:
        fail("zip 无法打开: %s" % e)
        return False, msgs
    names = z.namelist()

    if not names or names[0] != "mimetype":
        fail("mimetype 不是 zip 首个条目")
    else:
        info = z.getinfo("mimetype")
        if info.compress_type != zipfile.ZIP_STORED:
            fail("mimetype 必须不压缩存储")
        if z.read("mimetype").decode("utf-8").strip() != "application/epub+zip":
            fail("mimetype 内容不正确")

    bad = [n for n in names if not n.isascii()]
    if bad:
        fail("包内含非 ASCII 文件名(部分阅读器拒开): %s" % bad[:3])

    try:
        container = ET.fromstring(z.read("META-INF/container.xml"))
        ns = {"c": "urn:oasis:names:tc:opendocument:xmlns:container"}
        opf_path = container.find(".//c:rootfile", ns).get("full-path")
    except Exception as e:
        fail("container.xml 解析失败: %s" % e)
        return False, msgs
    if opf_path not in names:
        fail("OPF %s 在包内缺失" % opf_path)
        return False, msgs

    try:
        opf = ET.fromstring(z.read(opf_path))
    except Exception as e:
        fail("OPF 解析失败: %s" % e)
        return False, msgs
    base = opf_path.rsplit("/", 1)[0] + "/" if "/" in opf_path else ""
    ons = {"o": "http://www.idpf.org/2007/opf"}
    items = {}
    nav_ok = False
    for it in opf.findall(".//o:manifest/o:item", ons):
        href, iid = it.get("href"), it.get("id")
        items[iid] = base + href
        if (base + href) not in names:
            fail("manifest 引用的文件缺失: %s" % href)
        if "nav" in (it.get("properties") or "").split():
            nav_ok = True
    if not nav_ok:
        fail('manifest 中没有 properties="nav" 的目录项')
    spine_ids = [r.get("idref") for r in opf.findall(".//o:spine/o:itemref", ons)]
    if not spine_ids:
        fail("spine 为空")
    for sid in spine_ids:
        if sid not in items:
            fail("spine 引用的 id 在 manifest 中缺失: %s" % sid)

    ncx_ns = "http://www.daisy.org/z3986/2005/ncx/"
    ncx_ids = [i for i, h in items.items() if h.endswith(".ncx")]
    if ncx_ids:
        try:
            ncx = ET.fromstring(z.read(items[ncx_ids[0]]))
            uid_meta = ncx.find('.//{%s}meta[@name="dtb:uid"]' % ncx_ns)
            opf_id = opf.find(".//o:metadata/{http://purl.org/dc/elements/1.1/}identifier", ons)
            if uid_meta is not None and opf_id is not None:
                if uid_meta.get("content") != (opf_id.text or "").strip():
                    fail("ncx 的 dtb:uid 与 OPF 的 dc:identifier 不一致")
            npoints = len(ncx.findall(".//{%s}navPoint" % ncx_ns))
            if expect_chapters and npoints != expect_chapters:
                fail("ncx 目录条目数 %d 与章节数 %d 不符" % (npoints, expect_chapters))
        except Exception as e:
            fail("ncx 解析失败: %s" % e)

    nav_ids = [i for i, h in items.items() if h.endswith("nav.xhtml")]
    if nav_ids:
        try:
            nav = ET.fromstring(z.read(items[nav_ids[0]]))
            toc = [
                n for n in nav.iter()
                if n.tag.endswith("nav")
                and n.get("{http://www.idpf.org/2007/ops}type") == "toc"
            ]
            if not toc:
                fail('nav.xhtml 中没有 epub:type="toc" 的 nav 元素')
            elif expect_chapters:
                links = [a for a in toc[0].iter() if a.tag.endswith("a") and a.get("href")]
                if len(links) != expect_chapters + 1:
                    fail("nav 目录链接数 %d 与期望 %d 不符" % (len(links), expect_chapters + 1))
        except Exception as e:
            fail("nav.xhtml 解析失败: %s" % e)
    z.close()
    ok = not msgs
    msgs.append("EPUB 自检通过" if ok else "EPUB 自检发现 %d 个问题" % len(msgs))
    return ok, msgs


def main():
    ap = argparse.ArgumentParser(description="从文稿目录生成 EPUB(手写 EPUB3 模板 + Info-ZIP 打包)")
    ap.add_argument("--dir", required=True, help="每章一个 .txt/.md 文件的目录")
    ap.add_argument("--title", required=True, help="书名")
    ap.add_argument("--subtitle", default="", help="副标题,可选")
    ap.add_argument("--author", default="", help="作者署名")
    ap.add_argument("--theme", default="copper", choices=["copper", "business", "warm", "magazine"], help="视觉配色主题")
    ap.add_argument("--parts-json", default="", help="分编配置 JSON 路径，可选（默认自动探测 book-meta.json）")
    ap.add_argument("--sample-chapters", type=int, default=0, help="仅打包前 N 章作为试读样本（0=全书）")
    ap.add_argument("--output", required=True, help="输出 .epub 路径")
    ap.add_argument("--cover", default=None, help="封面图片(jpg/png),可选")
    ap.add_argument("--flyleaf-image", default=None, help="扉页二维码/引导图片(jpg/png),可选")
    ap.add_argument("--flyleaf-caption", default="", help="扉页引导图片下方文案,可选")
    ap.add_argument("--strip-cites", action="store_true", help="清除编辑标记(终稿交付用)")
    ap.add_argument("--identifier", default=None, help="图书标识,缺省自动生成")
    args = ap.parse_args()

    if not shutil.which("zip"):
        print("ERROR: 需要系统 `zip` 命令(Info-ZIP)来打包,请先安装")
        return 1

    files = sorted(
        (
            f for f in os.listdir(args.dir)
            if f.lower().endswith((".txt", ".md"))
            and os.path.isfile(os.path.join(args.dir, f))
        ),
        key=chapter_sort_key,
    )
    out_abs = os.path.abspath(os.path.expanduser(args.output))
    files = [f for f in files if os.path.abspath(os.path.join(args.dir, f)) != out_abs]
    if args.sample_chapters and args.sample_chapters > 0:
        files = files[: args.sample_chapters]
    if not files:
        print("ERROR: 目录下没有找到 .txt/.md 稿件文件")
        return 1

    bookid = args.identifier or str(uuid.uuid4())
    stage = tempfile.mkdtemp(prefix="epub_stage_")
    epub_dir = os.path.join(stage, "EPUB")
    os.makedirs(os.path.join(stage, "META-INF"))
    os.makedirs(epub_dir)
    epub_img_dir = os.path.join(epub_dir, "images")
    os.makedirs(epub_img_dir)

    with open(os.path.join(stage, "mimetype"), "w", encoding="utf-8") as f:
        f.write("application/epub+zip")
    with open(os.path.join(stage, "META-INF", "container.xml"), "w", encoding="utf-8") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">\n'
            "  <rootfiles>\n"
            '    <rootfile media-type="application/oebps-package+xml" full-path="EPUB/content.opf"/>\n'
            "  </rootfiles>\n</container>\n"
        )
    with open(os.path.join(epub_dir, "style.css"), "w", encoding="utf-8") as f:
        f.write(build_css(args.theme))

    chap_to_part, part_leads, _meta_theme, _part_order = load_parts_meta(args.parts_json, args.dir, args.output)
    chapters = []
    spine_entries = []  # [(id_str, fname, title)]
    img_state = ([1], {})
    emitted_part = ""
    part_seq = 0
    ch_seq = 0
    for fn in files:
        title, body_lines = split_title_body(os.path.join(args.dir, fn))
        title = title.lstrip("#").strip()
        if args.strip_cites:
            body_lines = [_strip_cites(l) for l in body_lines]
        if not title:
            print("WARNING: %s 没有章节标题,已跳过" % fn)
            continue
        if fn in chap_to_part and chap_to_part[fn] != emitted_part:
            emitted_part = chap_to_part[fn]
            part_seq += 1
            lead_paras = part_leads.get(emitted_part) or []
            if args.strip_cites:
                lead_paras = [_strip_cites(lp) for lp in lead_paras if lp]
            if lead_paras:
                pfname = "part%03d.xhtml" % part_seq
                pheading = "第%d部　%s" % (part_seq, emitted_part)
                pbody = (
                    '<div class="part-kicker" style="text-align:center;color:' + EPUB_THEMES.get(args.theme, EPUB_THEMES["copper"])["accent"] + ';letter-spacing:0.15em;font-size:0.85em;margin-top:2em;">PART %02d</div>\n' % part_seq
                    + "<h1>" + esc(pheading) + "</h1>\n"
                    + "\n".join("<p>" + esc(lp) + "</p>" for lp in lead_paras)
                )
                with open(os.path.join(epub_dir, pfname), "w", encoding="utf-8") as f:
                    f.write(XHTML_HEAD.format(title=esc(pheading)) + pbody + "\n" + XHTML_TAIL)
                spine_entries.append(("part%d" % part_seq, pfname, pheading))
        ch_seq += 1
        fname = "ch%03d.xhtml" % ch_seq
        body = "<h1>" + esc(title) + "</h1>\n" + "\n".join(
            render_block(b, args.dir, img_state, epub_img_dir) for b in parse_blocks(body_lines)
        )
        with open(os.path.join(epub_dir, fname), "w", encoding="utf-8") as f:
            f.write(XHTML_HEAD.format(title=esc(title)) + body + "\n" + XHTML_TAIL)
        chapters.append((fname, title))
        spine_entries.append(("ch%d" % ch_seq, fname, title))
    if not chapters:
        print("ERROR: 没有可用章节")
        return 1

    has_flyleaf = bool(args.flyleaf_image and os.path.exists(args.flyleaf_image))
    flyleaf_name = ""
    flyleaf_html = ""
    if args.flyleaf_image and not has_flyleaf:
        print("WARNING: 扉页图片不存在: %s,已跳过" % args.flyleaf_image)
    if has_flyleaf:
        fext = os.path.splitext(args.flyleaf_image)[1].lower() or ".png"
        if fext not in MEDIA_TYPES:
            fext = ".png"
        flyleaf_name = "flyleaf" + fext
        shutil.copy(args.flyleaf_image, os.path.join(epub_img_dir, flyleaf_name))
        cap_raw = (args.flyleaf_caption or "").strip()
        cap_html = ""
        if cap_raw:
            parts = [esc(p.strip()) for p in re.split(r"\r?\n|\|", cap_raw) if p.strip()]
            if parts:
                cap_html = '<div class="guide-cap">' + "<br/>".join(parts) + "</div>"
        flyleaf_html = (
            '<div class="flyleaf-guide">'
            '<img src="images/' + esc(flyleaf_name) + '" alt="引导图"/>'
            + cap_html +
            "</div>"
        )

    tp = XHTML_HEAD.format(title=esc(args.title))
    tp += (
        '<div class="title-page"><h1>' + esc(args.title) + "</h1>"
        + ('<div class="subtitle">' + esc(args.subtitle) + "</div>" if args.subtitle else "")
        + ('<div class="author">' + esc(args.author) + "</div>" if args.author else "")
        + flyleaf_html
        + "</div>\n" + XHTML_TAIL
    )
    with open(os.path.join(epub_dir, "title.xhtml"), "w", encoding="utf-8") as f:
        f.write(tp)

    has_cover = bool(args.cover and os.path.exists(args.cover))
    cover_name = ascii_cover_name(args.cover) if has_cover else ""
    if args.cover and not has_cover:
        print("WARNING: 封面文件不存在: %s,已跳过" % args.cover)
    if has_cover:
        shutil.copy(args.cover, os.path.join(epub_dir, cover_name))
        cv = XHTML_HEAD.format(title="Cover")
        cv += (
            '<div style="text-indent:0;text-align:center">'
            '<img src="' + esc(cover_name) + '" alt="Cover" style="max-width:100%"/>'
            "</div>\n" + XHTML_TAIL
        )
        with open(os.path.join(epub_dir, "cover.xhtml"), "w", encoding="utf-8") as f:
            f.write(cv)

    nav_items = "\n".join(
        '    <li><a href="%s">%s</a></li>' % (fn, esc(t)) for _iid, fn, t in spine_entries
    )
    nav = (
        XHTML_HEAD.format(title="目录")
        + '<nav epub:type="toc">\n<h1>目录</h1>\n<ol>\n'
        + '<li><a href="title.xhtml">' + esc(args.title) + "</a></li>\n"
        + nav_items + "\n</ol>\n</nav>\n" + XHTML_TAIL
    )
    with open(os.path.join(epub_dir, "nav.xhtml"), "w", encoding="utf-8") as f:
        f.write(nav)

    ncx_items = "\n".join(
        '    <navPoint id="np%d" playOrder="%d"><navLabel><text>%s</text></navLabel>'
        '<content src="%s"/></navPoint>' % (i, i, esc(t), fn)
        for i, (_iid, fn, t) in enumerate(spine_entries, 1)
    )
    with open(os.path.join(epub_dir, "toc.ncx"), "w", encoding="utf-8") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n'
            '<head><meta name="dtb:uid" content="' + esc(bookid) + '"/></head>\n'
            "<docTitle><text>" + esc(args.title) + "</text></docTitle>\n"
            "<navMap>\n" + ncx_items + "\n</navMap>\n</ncx>\n"
        )

    manifest = ['<item id="css" href="style.css" media-type="text/css"/>']
    if has_cover:
        ext = os.path.splitext(cover_name)[1]
        manifest.append(
            '<item id="cover-img" href="' + esc(cover_name) + '" media-type="'
            + MEDIA_TYPES.get(ext, "image/png") + '" properties="cover-image"/>'
        )
        manifest.append('<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>')
    manifest.append('<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>')
    for iid, fn, _t in spine_entries:
        manifest.append('<item id="%s" href="%s" media-type="application/xhtml+xml"/>' % (iid, fn))
    for iname in sorted(img_state[1].values()):
        ext = os.path.splitext(iname)[1].lower()
        manifest.append(
            '<item id="img-%s" href="images/%s" media-type="%s"/>'
            % (iname, esc(iname), MEDIA_TYPES.get(ext, "image/png"))
        )
    if has_flyleaf:
        fext = os.path.splitext(flyleaf_name)[1].lower()
        manifest.append(
            '<item id="flyleaf-img" href="images/%s" media-type="%s"/>'
            % (esc(flyleaf_name), MEDIA_TYPES.get(fext, "image/png"))
        )
    manifest.append(
        '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    )
    manifest.append('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>')

    spine = []
    if has_cover:
        spine.append('<itemref idref="cover"/>')
    spine.append('<itemref idref="title"/>')
    spine.append('<itemref idref="nav"/>')
    for iid, _fn, _t in spine_entries:
        spine.append('<itemref idref="%s"/>' % iid)

    with open(os.path.join(epub_dir, "content.opf"), "w", encoding="utf-8") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0">\n'
            '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n'
            '<dc:identifier id="bookid">' + esc(bookid) + "</dc:identifier>\n"
            "<dc:title>" + esc(args.title) + "</dc:title>\n"
            "<dc:language>zh</dc:language>\n"
            + ( "<dc:creator>" + esc(args.author) + "</dc:creator>\n" if args.author else "" )
            + '<meta property="dcterms:modified">2026-10-03T15:00:00Z</meta>\n'
            "</metadata>\n<manifest>\n" + "\n".join(manifest) + "\n</manifest>\n"
            '<spine toc="ncx">\n' + "\n".join(spine) + "\n</spine>\n</package>\n"
        )

    out = os.path.abspath(os.path.expanduser(args.output))
    if os.path.exists(out):
        os.remove(out)
    out_dir = os.path.dirname(out)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    with zipfile.ZipFile(out, "w") as zf:
        mt_info = zipfile.ZipInfo("mimetype")
        mt_info.compress_type = zipfile.ZIP_STORED
        zf.writestr(mt_info, b"application/epub+zip")
        for root_dir, _dirs, fnames in os.walk(stage):
            for fn in sorted(fnames):
                full_p = os.path.join(root_dir, fn)
                rel_p = os.path.relpath(full_p, stage).replace(os.sep, "/")
                if rel_p == "mimetype":
                    continue
                zf.write(full_p, rel_p, compress_type=zipfile.ZIP_DEFLATED)
    shutil.rmtree(stage, ignore_errors=True)
    print("EPUB 已生成: %s (%d 章)" % (out, len(chapters)))

    ok, vmsgs = verify_epub(out, expect_chapters=len(spine_entries))
    for m in vmsgs:
        print(("OK: " if ok else "ERROR: ") + m)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
