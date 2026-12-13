#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 drafts/ 文稿生成单文件精装 HTML 电子书（Stage 6 必交，规范见 references/html-ebook.md）。

用法:
    bin/make_html.py --dir drafts/ --title "书名" --output "<书名>-手机精装版.html" \
        [--subtitle 副标题] [--author 作者] [--brand 初壹书房] [--kicker "A · B"] \
        [--slug book-slug] [--preset song|magazine|business|warm] \
        [--brand-image 品牌图.png] [--sutra-chapters 附录,原文] [--version v1.0] [--strip-cites]

红线: 100% 原文零删减（程序化组装 const CH=[...]）；单文件零外链（图片 Base64 内嵌）；
独立 localStorage 键 ebook-<slug>-v1；三套纸色（宣纸/竹青/松烟）；手写练习表自动检测空白单元格。
构建后自检: 章节数、外链为零、JS 语法（有 node 时 node --check）、字数比对；不通过非零退出。
"""
import argparse
import base64
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blocks import parse_blocks, split_title_body, strip_cites as _strip, chapter_sort_key, PART_NUM_RE, load_parts_meta  # noqa: E402

MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml"}
CARD_H2_KEYS = ("练习", "工具", "行动清单", "表格", "清单", "自测", "工作表")


def md_inline(text):
    """行内 Markdown -> HTML（先转义，再处理 **粗体** / *斜体* / `代码` / [文字](链接)->文字）。"""
    s = html.escape(text, quote=True)
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"<em>\1</em>", s)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    return s


def data_uri(path):
    ext = os.path.splitext(path)[1].lower()
    with open(path, "rb") as f:
        return "data:%s;base64,%s" % (MIME.get(ext, "application/octet-stream"), base64.b64encode(f.read()).decode("ascii"))


class Renderer:
    def __init__(self, ch_idx, img_dir):
        self.ch = ch_idx
        self.img_dir = img_dir
        self.tbl = 0
        self.sec = 0
        self.editable_tables = 0

    def render(self, block):
        kind, payload = block
        if kind == "h2":
            self.sec += 1
            cls = ' class="card-h2"' if any(k in payload for k in CARD_H2_KEYS) else ""
            return '<h2 id="sec-%d-%d"%s>%s</h2>' % (self.ch, self.sec, cls, md_inline(payload))
        if kind == "h3":
            return "<h3>%s</h3>" % md_inline(payload)
        if kind == "figure":
            alt, src = payload
            path = src if os.path.isabs(src) else os.path.join(self.img_dir, src)
            if os.path.exists(path):
                return '<figure><img src="%s" alt="%s"><figcaption>%s</figcaption></figure>' % (data_uri(path), html.escape(alt), html.escape(alt))
            print("WARNING: 图片不存在已跳过: " + src)
            return ""
        if kind == "table":
            return self.render_table(payload)
        if kind == "quote":
            text = "<br>".join(md_inline(l) for l in payload)
            plain = "".join(payload)
            if len(plain) <= 80:
                return '<div class="sutra-callout"><div class="orn">◆</div><p>%s</p></div>' % text
            return "<blockquote><p>%s</p></blockquote>" % text
        if kind == "warn":
            lines = [("⚠ " + l) if not l.startswith("⚠") else l for l in payload]
            return '<blockquote class="warn"><p>%s</p></blockquote>' % "<br>".join(md_inline(l) for l in lines)
        if kind in ("ul", "ol"):
            tag = kind
            items = "".join("<li>%s</li>" % md_inline(i) for i in payload)
            return '<div class="list-card"><%s>%s</%s></div>' % (tag, items, tag)
        return "<p>%s</p>" % "<br>".join(md_inline(l) for l in payload.split("\n"))

    def render_table(self, rows):
        self.tbl += 1
        tid = "t%d-%d" % (self.ch, self.tbl)
        has_empty = any((c.strip() == "") for r in rows[1:] for c in r)
        parts = []
        if has_empty:
            self.editable_tables += 1
            parts.append('<div class="tbl-note ui-sans"><span>✎ 本表可直接填写，内容自动保存在本机</span><button type="button" class="clear-tbl" data-clear="%s">清空本表</button></div>' % tid)
        parts.append('<div class="tbl-wrap"><div class="tbl-scroll"><table class="tbl" id="%s">' % tid)
        for ri, row in enumerate(rows):
            tag = "th" if ri == 0 else "td"
            cells = []
            for ci, c in enumerate(row):
                if ri > 0 and c.strip() == "":
                    cells.append('<td class="fill" contenteditable="true" data-note="%sr%dc%d" data-ph="轻点此处填写…"></td>' % (tid, ri, ci))
                else:
                    cells.append("<%s>%s</%s>" % (tag, md_inline(c), tag))
            parts.append("<tr>" + "".join(cells) + "</tr>")
        parts.append("</table></div></div>")
        return "".join(parts)


TEMPLATE = r"""<!DOCTYPE html>
<html lang="zh-CN" data-theme="paper" data-preset="__PRESET__" data-font="1" data-lh="1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" id="metaTheme" content="#f4efe6">
<title>__TITLE__</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--sat:env(safe-area-inset-top,0px);--sab:env(safe-area-inset-bottom,0px)}
html[data-theme="paper"]{--bg:#f4efe6;--card:#fffdf8;--ink:#231f1b;--muted:#7a6f5f;--accent:#99763c;--accent2:#9c3227;--line:#ddd2bd;--soft:#efe7d6;--glow:rgba(153,118,60,.16)}
html[data-theme="eye"]{--bg:#e6ede1;--card:#f4f8ef;--ink:#222e20;--muted:#5f7263;--accent:#4b6b3a;--accent2:#9c4838;--line:#c9d6bf;--soft:#dde8d5;--glow:rgba(75,107,58,.14)}
html[data-theme="night"]{--bg:#111317;--card:#1a1d22;--ink:#d9d3c6;--muted:#9a958a;--accent:#cba760;--accent2:#d87063;--line:#33363d;--soft:#22252b;--glow:rgba(203,167,96,.10)}
html[data-preset="magazine"][data-theme="paper"]{--accent:#8a5a2b;--accent2:#b03a2e}
html[data-preset="business"][data-theme="paper"]{--bg:#eef0f3;--card:#ffffff;--ink:#1c2733;--accent:#2f5d8a;--accent2:#476b8f;--line:#ccd4dd;--soft:#e2e8ef}
html[data-preset="business"][data-theme="night"]{--accent:#7fa8cc;--accent2:#8fb6d9}
html[data-preset="warm"][data-theme="paper"]{--bg:#f6efe3;--accent:#a4713a;--accent2:#b0563a}
body{background:var(--bg);color:var(--ink);font-family:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong",Georgia,serif;-webkit-font-smoothing:antialiased;transition:background .3s,color .3s}
body::before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(120% 42% at 50% -6%,var(--glow),transparent 70%);z-index:0}
html[data-theme="night"] body::before{background:none}
.ui-sans{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
.wrap{position:relative;z-index:1;max-width:680px;margin:0 auto;padding:calc(10px + var(--sat)) 16px calc(28px + var(--sab))}
.topbar-mini{display:flex;justify-content:space-between;align-items:center;padding:6px 2px 14px;font-size:12px;letter-spacing:.14em;color:var(--muted)}
.topbar-mini .dot{color:var(--accent2);margin-right:6px}
.theme-cycle{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 12px;font-size:12px;cursor:pointer}
.home-head{position:relative;background:var(--card);border:1.5px solid var(--accent);border-radius:6px;padding:38px 24px 30px;text-align:center;overflow:hidden;box-shadow:0 10px 30px rgba(60,45,20,.08)}
.home-head::before{content:"";position:absolute;inset:8px;border:.75px solid var(--line);border-radius:4px;pointer-events:none}
.home-head::after{content:"";position:absolute;top:0;left:22%;right:22%;height:3px;background:linear-gradient(90deg,transparent,var(--accent2),var(--accent),transparent)}
.corner{position:absolute;width:22px;height:22px;color:var(--accent);opacity:.85}
.corner.tl{top:12px;left:12px}.corner.tr{top:12px;right:12px;transform:scaleX(-1)}.corner.bl{bottom:12px;left:12px;transform:scaleY(-1)}.corner.br{bottom:12px;right:12px;transform:scale(-1)}
.kicker{font-size:11px;letter-spacing:.34em;color:var(--accent);text-transform:uppercase;margin-bottom:16px}
.book-title{font-size:34px;line-height:1.28;font-weight:700;letter-spacing:.02em}
.book-title .hl{color:var(--accent2)}
.book-sub{margin-top:14px;font-size:15px;color:var(--muted);line-height:1.7}
.seal{display:inline-block;margin-top:20px;border:1.5px solid var(--accent2);color:var(--accent2);border-radius:4px;padding:7px 16px;font-size:13px;letter-spacing:.28em}
.orn{display:flex;align-items:center;gap:10px;justify-content:center;color:var(--accent);margin:20px auto 4px;font-size:11px}
.orn::before,.orn::after{content:"";height:1px;width:64px;background:linear-gradient(90deg,transparent,var(--accent));display:block}
.orn::after{background:linear-gradient(90deg,var(--accent),transparent)}
.meta-pills{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:14px}
.meta-pills span{border:1px solid var(--line);background:var(--soft);border-radius:999px;padding:5px 12px;font-size:12px;color:var(--muted)}
.progress-card{margin-top:18px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px 18px}
.progress-card .row{display:flex;justify-content:space-between;font-size:13px;color:var(--muted);margin-bottom:10px}
.pbar{height:7px;border-radius:99px;background:var(--soft);overflow:hidden}
.pbar i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--accent),var(--accent2));border-radius:99px;transition:width .4s}
.continue-btn{display:none;width:100%;margin-top:14px;border:none;border-radius:10px;padding:15px;background:linear-gradient(120deg,var(--accent),var(--accent2));color:#fff;font-size:15px;letter-spacing:.06em;cursor:pointer;box-shadow:0 8px 20px rgba(120,70,30,.25)}
.grp{display:flex;align-items:center;gap:10px;margin:28px 2px 12px;font-size:16px;font-weight:700}
.grp::before{content:"";width:4px;height:18px;border-radius:2px;background:var(--accent2)}
.grp::after{content:"";flex:1;height:1px;background:var(--line)}
.toc-item{position:relative;display:flex;align-items:center;gap:12px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:13px 14px;margin-bottom:9px;cursor:pointer;overflow:hidden;text-align:left;width:100%;color:var(--ink)}
.badge{flex:none;width:42px;height:42px;border-radius:9px;background:var(--soft);border:1px solid var(--line);color:var(--accent2);display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700}
.toc-main{flex:1;min-width:0}
.toc-t{font-size:15.5px;line-height:1.45}
.toc-m{font-size:12px;color:var(--muted);margin-top:3px}
.st{flex:none;font-size:11px;border-radius:999px;padding:4px 9px;border:1px solid var(--line);color:var(--muted)}
.st.done{color:var(--accent2);border-color:var(--accent2)}
.mini{position:absolute;left:0;bottom:0;height:2.5px;background:linear-gradient(90deg,var(--accent),var(--accent2))}
.foot{margin:30px 6px 6px;text-align:center;font-size:12px;line-height:1.9;color:var(--muted)}
#reader{display:none}
#pline{position:fixed;top:0;left:0;height:2.5px;width:0;background:linear-gradient(90deg,var(--accent),var(--accent2));z-index:60}
.reader-bar{position:sticky;top:0;z-index:50;display:flex;align-items:center;gap:10px;padding:calc(10px + var(--sat)) 14px 10px;background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.reader-bar button{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 13px;font-size:13px;cursor:pointer;flex:none}
.reader-title{flex:1;text-align:center;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chap-head{text-align:center;padding:30px 8px 8px}
.chap-grp{display:inline-block;font-size:11.5px;letter-spacing:.18em;color:var(--accent2);border:1px solid var(--accent2);border-radius:999px;padding:4px 12px;margin-bottom:14px}
.chap-title{font-size:25px;line-height:1.4;font-weight:700}
.chap-meta{margin-top:10px;font-size:12.5px;color:var(--muted)}
.part-lead-card{background:linear-gradient(135deg,var(--card) 0%,var(--soft) 100%);border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:10px;padding:18px 20px 16px;margin:0 0 1.6em;box-shadow:0 6px 18px rgba(60,45,20,.06)}
.part-lead-kicker{font-size:11.5px;letter-spacing:.18em;color:var(--accent2);font-weight:700;margin-bottom:6px}
.part-lead-title{font-size:18px;font-weight:700;color:var(--ink);margin-bottom:10px;line-height:1.45}
.part-lead-p{font-size:15.5px;line-height:2.05;text-indent:2em;margin:0 0 .65em;color:var(--ink)}
.part-lead-p:last-child{margin-bottom:0}
article{padding:6px 2px 10px}
article p{font-size:17px;line-height:2.12;text-align:justify;text-justify:inter-ideograph;text-indent:2em;margin:0 0 1.12em}
html[data-font="0"] article p{font-size:15.5px}html[data-font="1"] article p{font-size:17px}html[data-font="2"] article p{font-size:18.5px}html[data-font="3"] article p{font-size:20px}
html[data-lh="0"] article p{line-height:1.90}html[data-lh="1"] article p{line-height:2.12}html[data-lh="2"] article p{line-height:2.34}
article h2{font-size:19.5px;line-height:1.5;margin:1.5em 0 .7em;padding-left:12px;position:relative}
article h2::before{content:"";position:absolute;left:0;top:.18em;bottom:.18em;width:4px;border-radius:2px;background:linear-gradient(180deg,var(--accent2),var(--accent))}
article h2.card-h2{background:var(--soft);border:1px solid var(--line);border-radius:9px;padding:10px 14px 10px 20px}
article h3{font-size:17px;margin:1.3em 0 .6em}
article strong{background:linear-gradient(transparent 62%,var(--glow) 62%);padding:0 1px}
article blockquote{background:var(--card);border-left:4px solid var(--accent2);border-radius:0 9px 9px 0;box-shadow:0 4px 14px rgba(60,45,20,.07);padding:14px 16px;margin:1.1em 0}
article blockquote p{text-indent:2em;margin:0 0 .55em;line-height:2.0}
article blockquote p:last-child{margin-bottom:0}
article blockquote.warn{border-left-color:var(--accent);background:var(--soft)}
article blockquote.warn p{text-indent:0;margin:0}
.list-card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 16px 12px 34px;margin:1em 0}
.list-card li{line-height:1.85;margin:.3em 0}
.list-card li::marker{color:var(--accent2)}
.sutra-callout{background:var(--card);border:1px solid var(--accent);border-radius:8px;text-align:center;padding:20px 18px 16px;margin:1.3em 0;box-shadow:inset 0 0 0 4px var(--bg),inset 0 0 0 5px var(--line)}
.sutra-callout p{text-indent:0;text-align:center;font-size:18px;line-height:1.9;margin:0}
.sutra-callout .orn{margin:0 auto 8px}
.sutra-scroll{background:var(--card);border:1.5px solid var(--accent);outline:.75px solid var(--line);outline-offset:-7px;border-radius:6px;padding:20px 16px 8px;margin:0 0 1em}
.sutra-scroll p:last-child{margin-bottom:.4em}
figure{text-align:center;margin:1.2em 0}
figure img{max-width:100%;border-radius:8px}
figcaption{font-size:12.5px;color:var(--muted);margin-top:6px}
.tbl-note{display:flex;justify-content:space-between;align-items:center;gap:10px;background:var(--soft);border:1px solid var(--line);border-bottom:none;border-radius:10px 10px 0 0;padding:9px 12px;font-size:12.5px;color:var(--muted)}
.tbl-note button{border:1px solid var(--accent2);color:var(--accent2);background:transparent;border-radius:999px;padding:4px 11px;font-size:12px;cursor:pointer;flex:none}
.tbl-wrap{border:1px solid var(--line);border-radius:10px;overflow:hidden;margin:1em 0;background:var(--card)}
.tbl-note + .tbl-wrap{margin-top:0;border-radius:0 0 10px 10px}
.tbl-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
table.tbl{border-collapse:collapse;width:100%;font-size:14.5px;line-height:1.65}
.tbl th{background:var(--soft);color:var(--ink);font-weight:700}
.tbl th,.tbl td{border-bottom:1px solid var(--line);padding:9px 11px;text-align:left;vertical-align:top;min-width:76px}
.tbl tr:nth-child(even) td{background:color-mix(in srgb,var(--soft) 45%,transparent)}
.tbl td:first-child{font-weight:700}
.tbl td.fill{border-bottom:1.5px dashed var(--accent);min-height:34px;cursor:text;outline:none}
.tbl td.fill:empty::before{content:attr(data-ph);color:var(--muted);font-weight:400;font-size:13px}
.tbl td.fill:focus{background:var(--soft);box-shadow:inset 0 0 0 1.5px var(--accent)}
.chap-end{text-align:center;color:var(--muted);margin:26px 0 6px;font-size:13px;letter-spacing:.3em}
.chap-end::before,.chap-end::after{content:"";display:inline-block;width:44px;height:1px;background:var(--line);vertical-align:middle;margin:0 12px}
.mark-btn{display:block;margin:14px auto;border:1px solid var(--accent);color:var(--accent);background:var(--card);border-radius:999px;padding:10px 22px;font-size:14px;cursor:pointer}
.mark-btn.done{background:linear-gradient(120deg,var(--accent),var(--accent2));color:#fff;border:none}
.pn{display:flex;gap:10px;margin:18px 0 8px}
.pn button{flex:1;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 10px;color:var(--ink);font-size:14px;cursor:pointer;text-align:center}
.pn button:disabled{opacity:.38;cursor:default}
.pn small{display:block;color:var(--muted);font-size:11.5px;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fab-group{position:fixed;right:14px;bottom:calc(20px + var(--sab));z-index:55;display:none;flex-direction:column;gap:10px}
.fab-group.show{display:flex}
.fab{width:46px;height:46px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--accent2);font-size:16px;cursor:pointer;box-shadow:0 6px 18px rgba(50,40,20,.18)}
#fabTop{opacity:0;pointer-events:none;transition:opacity .25s}
#fabTop.on{opacity:1;pointer-events:auto}
.sheet{position:fixed;inset:0;z-index:70;display:none}
.sheet.open{display:block}
.sheet .mask{position:absolute;inset:0;background:rgba(20,16,10,.42)}
.sheet .box{position:absolute;left:0;right:0;bottom:0;max-width:680px;margin:0 auto;background:var(--card);color:var(--ink);border-radius:18px 18px 0 0;padding:12px 20px calc(22px + var(--sab));max-height:72vh;overflow-y:auto}
.sheet .grip{width:42px;height:4.5px;border-radius:99px;background:var(--line);margin:2px auto 16px}
.sheet h4{font-size:15px;margin:16px 0 10px}
.theme-cards{display:flex;gap:10px}
.theme-cards button{flex:1;border:1.5px solid var(--line);border-radius:10px;padding:12px 6px;cursor:pointer;font-size:14px;background:var(--bg);color:var(--ink)}
.theme-cards button small{display:block;font-size:11px;color:var(--muted);margin-top:4px}
.theme-cards button.on{border-color:var(--accent2)}
.seg{display:flex;gap:8px;align-items:center}
.seg button{flex:1;border:1px solid var(--line);background:var(--bg);color:var(--ink);border-radius:9px;padding:10px 4px;font-size:13.5px;cursor:pointer}
.seg button.on{border-color:var(--accent2);color:var(--accent2)}
.seg .cur{flex:none;font-size:13px;color:var(--muted);min-width:44px;text-align:center}
.sec-list button{display:block;width:100%;text-align:left;background:none;border:none;border-bottom:1px solid var(--line);padding:13px 2px;font-size:15px;color:var(--ink);cursor:pointer}
.sec-list button b{color:var(--accent2);margin-right:10px;font-weight:600}
#toast{position:fixed;left:50%;bottom:calc(34px + var(--sab));transform:translateX(-50%) translateY(16px);background:rgba(28,24,20,.88);color:#f2ecdf;border-radius:999px;padding:10px 20px;font-size:13.5px;opacity:0;pointer-events:none;transition:all .3s;z-index:90;white-space:nowrap}
#toast.on{opacity:1;transform:translateX(-50%) translateY(0)}
#gate{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:linear-gradient(160deg,#f4efe6,#e9dfc9);padding:22px}
#gate .gate-card{position:relative;background:#fffdf8;border:1.5px solid #99763c;border-radius:8px;max-width:520px;width:100%;padding:32px 24px;text-align:center}
#gate .gate-card::before{content:"";position:absolute;inset:7px;border:.75px solid #ddd2bd;border-radius:5px;pointer-events:none}
#gate img{max-width:92%;border-radius:6px}
#gate .guide{margin:18px 0 6px;font-size:15px;line-height:2;color:#5c5344;letter-spacing:.08em}
#gate .gate-btn{margin-top:16px;border:none;border-radius:999px;padding:13px 30px;background:linear-gradient(120deg,#99763c,#9c3227);color:#fff;font-size:15px;cursor:pointer}
#gate .gate-x{position:absolute;top:10px;right:10px;width:32px;height:32px;border-radius:50%;border:1px solid #ddd2bd;background:#fffdf8;cursor:pointer;font-size:15px;color:#7a6f5f;z-index:2}
</style>
</head>
<body>
__GATE__
<div id="pline"></div>
<section id="home">
 <div class="wrap">
  <div class="topbar-mini ui-sans"><span><span class="dot">◆</span>__BRAND__ · 精装电子书</span><button type="button" class="theme-cycle ui-sans" id="themeCycle">☀ 宣纸</button></div>
  <div class="home-head">
   <svg class="corner tl" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 22V8Q2 2 8 2h14M2 22h6M8 2v6"/></svg>
   <svg class="corner tr" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 22V8Q2 2 8 2h14M2 22h6M8 2v6"/></svg>
   <svg class="corner bl" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 22V8Q2 2 8 2h14M2 22h6M8 2v6"/></svg>
   <svg class="corner br" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 22V8Q2 2 8 2h14M2 22h6M8 2v6"/></svg>
   <div class="kicker ui-sans">__KICKER__</div>
   <div class="book-title">__TITLE_HTML__</div>
   <div class="book-sub">__SUBTITLE__</div>
   <div><span class="seal">__SEAL__</span></div>
   <div class="orn">◆ ◇ ◆</div>
   <div class="meta-pills ui-sans"><span>全书 __TOTAL_CH__ 篇</span><span>约 __TOTAL_WAN__ 万字</span><span>__VERSION__ · 精装电子版</span></div>
  </div>
  <div class="progress-card ui-sans">
   <div class="row"><span id="progText">已读 0 / __TOTAL_CH__ 篇 · 0%</span><span>阅读进度</span></div>
   <div class="pbar"><i id="progBar"></i></div>
   <button type="button" class="continue-btn" id="continueBtn"></button>
  </div>
  <div id="toc"></div>
  <div class="foot ui-sans">__BRAND__ 出品 · 精装电子书<br>阅读进度、书签与手写笔记保存在本机浏览器中，清除浏览器数据后会丢失。</div>
 </div>
</section>
<section id="reader">
 <div class="reader-bar ui-sans">
  <button type="button" id="backBtn">‹ 目录</button>
  <div class="reader-title" id="readerTitle"></div>
  <button type="button" id="panelBtn">排版</button>
 </div>
 <div class="wrap" style="padding-top:0">
  <div class="chap-head">
   <span class="chap-grp ui-sans" id="chapGrp"></span>
   <div class="chap-title" id="chapTitle"></div>
   <div class="chap-meta ui-sans" id="chapMeta"></div>
   <div class="orn">◆ ◇ ◆</div>
  </div>
  <article id="content"></article>
  <div class="chap-end">本 章 完</div>
  <button type="button" class="mark-btn ui-sans" id="markBtn">标记为已读完</button>
  <div class="pn ui-sans">
   <button type="button" id="prevBtn">← 上一章<small id="prevName"></small></button>
   <button type="button" id="nextBtn">下一章 →<small id="nextName"></small></button>
  </div>
 </div>
</section>
<div class="fab-group" id="fabGroup">
 <button type="button" class="fab ui-sans" id="fabSec">节</button>
 <button type="button" class="fab" id="fabTop">↑</button>
</div>
<div class="sheet" id="panel">
 <div class="mask" data-close="panel"></div>
 <div class="box ui-sans">
  <div class="grip"></div>
  <h4>阅读纸色</h4>
  <div class="theme-cards">
   <button type="button" data-theme-set="paper">☀ 宣纸<small>温润 · 默认</small></button>
   <button type="button" data-theme-set="eye">❖ 竹青<small>护眼 · 豆沙青</small></button>
   <button type="button" data-theme-set="night">☾ 松烟<small>夜间 · 防眩光</small></button>
  </div>
  <h4>字号</h4>
  <div class="seg"><button type="button" id="fontMinus">A−</button><span class="cur" id="fontName">标准</span><button type="button" id="fontPlus">A＋</button></div>
  <h4>行距</h4>
  <div class="seg" id="lhSeg">
   <button type="button" data-lh-set="0">紧凑</button>
   <button type="button" data-lh-set="1">舒适</button>
   <button type="button" data-lh-set="2">宽松</button>
  </div>
 </div>
</div>
<div class="sheet" id="secSheet">
 <div class="mask" data-close="secSheet"></div>
 <div class="box">
  <div class="grip"></div>
  <div class="sec-list" id="secList"></div>
 </div>
</div>
<div id="toast" class="ui-sans"></div>
<script>
const CH = __CH_JSON__;
const KEY = "__STORAGE_KEY__";
const THEMES = {paper:{label:"☀ 宣纸",color:"#f4efe6"},eye:{label:"❖ 竹青",color:"#e6ede1"},night:{label:"☾ 松烟",color:"#111317"}};
const FONT_NAMES = ["小","标准","大","特大"];
let S = {read:{},pos:{},notes:{},last:-1,theme:"paper",font:1,lh:1};
try{const raw = localStorage.getItem(KEY); if(raw){S = Object.assign(S, JSON.parse(raw));}}catch(e){}
let cur = -1, toastTimer = null, ticking = false;
function save(){try{localStorage.setItem(KEY, JSON.stringify(S));}catch(e){}}
function $(id){return document.getElementById(id);}
function plain(h){const d = document.createElement("div"); d.innerHTML = h; return (d.textContent || "").replace(/\s+/g,"");}
function words(i){return plain(CH[i].h).length;}
function mins(i){return Math.max(1, Math.round(words(i)/400));}
function fmt(n){return n.toLocaleString("en-US");}
function badgeFor(i){
  const t = CH[i].t;
  if(/前言|序言|引言/.test(t) && !/后记/.test(t)) return "序";
  if(/结语|后记|尾声|跋/.test(t)) return "终";
  if(/附录/.test(t)) return "附";
  if(/第.+编/.test(t)) return "编";
  let n = 0; for(let j=0;j<=i;j++){const u = CH[j].t; if(!(/前言|序言|引言|结语|后记|尾声|附录|第.+编/.test(u))) n++;}
  return String(n).padStart(2,"0");
}
function applyStyle(){
  const r = document.documentElement;
  r.dataset.theme = S.theme; r.dataset.font = S.font; r.dataset.lh = S.lh;
  $("metaTheme").setAttribute("content", THEMES[S.theme].color);
  $("themeCycle").textContent = THEMES[S.theme].label;
  $("fontName").textContent = FONT_NAMES[S.font];
  document.querySelectorAll("[data-theme-set]").forEach(b=>b.classList.toggle("on", b.dataset.themeSet===S.theme));
  document.querySelectorAll("[data-lh-set]").forEach(b=>b.classList.toggle("on", Number(b.dataset.lhSet)===S.lh));
}
function toast(msg){
  const t = $("toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(()=>t.classList.remove("on"), 1900);
}
function renderHome(){
  applyStyle();
  const total = CH.length;
  const readN = Object.keys(S.read).filter(k=>S.read[k]).length;
  const pct = total ? Math.round(readN/total*100) : 0;
  $("progText").textContent = "已读 " + readN + " / " + total + " 篇 · " + pct + "%";
  $("progBar").style.width = pct + "%";
  const cb = $("continueBtn");
  if(S.last >= 0 && S.last < total){cb.style.display = "block"; cb.textContent = "继续阅读 · " + CH[S.last].t; cb.onclick = ()=>openChapter(S.last);}
  else cb.style.display = "none";
  const toc = $("toc"); toc.innerHTML = "";
  let lastG = null;
  CH.forEach((c,i)=>{
    if(c.g && c.g !== lastG){
      lastG = c.g;
      const g = document.createElement("div"); g.className = "grp"; g.textContent = c.g; toc.appendChild(g);
    }
    const b = document.createElement("button"); b.type = "button"; b.className = "toc-item";
    const ratio = S.pos[i] || 0;
    let st, cls = "";
    if(S.read[i]){st = "✓ 已阅"; cls = " done";}
    else if(ratio > 0.02){st = "读至 " + Math.round(ratio*100) + "%";}
    else st = "未读";
    b.innerHTML = "";
    const bd = document.createElement("span"); bd.className = "badge ui-sans"; bd.textContent = badgeFor(i);
    const main = document.createElement("span"); main.className = "toc-main";
    const tt = document.createElement("div"); tt.className = "toc-t"; tt.textContent = c.t;
    const mm = document.createElement("div"); mm.className = "toc-m ui-sans"; mm.textContent = "约 " + fmt(words(i)) + " 字 · 预计 " + mins(i) + " 分钟";
    main.appendChild(tt); main.appendChild(mm);
    const ss = document.createElement("span"); ss.className = "st ui-sans" + cls; ss.textContent = st;
    b.appendChild(bd); b.appendChild(main); b.appendChild(ss);
    if(ratio > 0.02 && !S.read[i]){const m = document.createElement("i"); m.className = "mini"; m.style.width = (ratio*100)+"%"; b.appendChild(m);}
    b.onclick = ()=>openChapter(i);
    toc.appendChild(b);
  });
}
function bindEditable(){
  document.querySelectorAll("#content [data-note]").forEach(el=>{
    const k = cur + ":" + el.dataset.note;
    if(S.notes[k]) el.textContent = S.notes[k];
    el.addEventListener("input", ()=>{S.notes[k] = el.textContent; save();});
  });
  document.querySelectorAll("#content [data-clear]").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      const tbl = document.getElementById(btn.dataset.clear);
      if(tbl) tbl.querySelectorAll("[data-note]").forEach(el=>{el.textContent = ""; delete S.notes[cur + ":" + el.dataset.note];});
      save(); toast("本表已清空");
    });
  });
}
function buildSections(){
  const list = $("secList"); list.innerHTML = "";
  const hs = document.querySelectorAll("#content h2");
  $("fabSec").style.display = hs.length ? "" : "none";
  hs.forEach((h,idx)=>{
    const b = document.createElement("button"); b.type = "button";
    const num = document.createElement("b"); num.textContent = String(idx+1).padStart(2,"0");
    b.appendChild(num); b.appendChild(document.createTextNode(h.textContent));
    b.onclick = ()=>{closeSheet("secSheet"); const y = h.getBoundingClientRect().top + window.scrollY - 76; window.scrollTo(0, Math.max(0,y));};
    list.appendChild(b);
  });
}
function updateMarkBtn(){
  const done = !!S.read[cur];
  $("markBtn").textContent = done ? "✓ 已读完本章" : "标记为已读完";
  $("markBtn").classList.toggle("done", done);
}
function openChapter(i){
  if(i < 0 || i >= CH.length) return;
  cur = i; S.last = i; save();
  const c = CH[i];
  $("home").style.display = "none"; $("reader").style.display = "block";
  $("fabGroup").classList.add("show");
  $("readerTitle").textContent = c.t;
  $("chapTitle").textContent = c.t;
  const grp = $("chapGrp");
  if(c.g){grp.style.display = ""; grp.textContent = c.g;} else grp.style.display = "none";
  $("chapMeta").textContent = "约 " + fmt(words(i)) + " 字 · 预计 " + mins(i) + " 分钟";
  $("content").innerHTML = c.h;
  $("prevBtn").disabled = i === 0; $("nextBtn").disabled = i === CH.length-1;
  $("prevName").textContent = i > 0 ? CH[i-1].t : "";
  $("nextName").textContent = i < CH.length-1 ? CH[i+1].t : "";
  updateMarkBtn(); bindEditable(); buildSections(); applyStyle();
  const ratio = S.pos[i] || 0;
  requestAnimationFrame(()=>{setTimeout(()=>{
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo(0, ratio * max);
  }, 30);});
}
function goHome(){
  $("reader").style.display = "none"; $("home").style.display = "block";
  $("fabGroup").classList.remove("show"); window.scrollTo(0,0); renderHome();
}
function onScroll(){
  if(cur < 0 || $("reader").style.display === "none") return;
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const ratio = Math.min(1, window.scrollY / max);
  $("pline").style.width = (ratio*100) + "%";
  $("fabTop").classList.toggle("on", window.scrollY > 420);
  if(!ticking){ticking = true; setTimeout(()=>{ticking = false; S.pos[cur] = Math.round(ratio*1000)/1000; save();}, 180);}
  if(ratio >= 0.92 && !S.read[cur]){S.read[cur] = 1; save(); updateMarkBtn(); toast("本章已自动标记为已读完");}
}
function openSheet(id){$(id).classList.add("open");}
function closeSheet(id){$(id).classList.remove("open");}
window.addEventListener("scroll", onScroll, {passive:true});
$("backBtn").onclick = goHome;
$("panelBtn").onclick = ()=>openSheet("panel");
$("fabSec").onclick = ()=>openSheet("secSheet");
$("fabTop").onclick = ()=>window.scrollTo({top:0, behavior:"smooth"});
$("markBtn").onclick = ()=>{if(S.read[cur]) delete S.read[cur]; else S.read[cur] = 1; save(); updateMarkBtn(); toast(S.read[cur] ? "已标记为已读完" : "已取消已读标记");};
$("prevBtn").onclick = ()=>openChapter(cur-1);
$("nextBtn").onclick = ()=>openChapter(cur+1);
$("themeCycle").onclick = ()=>{const order = ["paper","eye","night"]; S.theme = order[(order.indexOf(S.theme)+1)%3]; save(); applyStyle(); toast("已切换为" + THEMES[S.theme].label.slice(2) + "纸色");};
document.querySelectorAll("[data-theme-set]").forEach(b=>b.onclick = ()=>{S.theme = b.dataset.themeSet; save(); applyStyle();});
document.querySelectorAll("[data-lh-set]").forEach(b=>b.onclick = ()=>{S.lh = Number(b.dataset.lhSet); save(); applyStyle();});
$("fontMinus").onclick = ()=>{S.font = Math.max(0, S.font-1); save(); applyStyle();};
$("fontPlus").onclick = ()=>{S.font = Math.min(3, S.font+1); save(); applyStyle();};
document.querySelectorAll("[data-close]").forEach(m=>m.onclick = ()=>closeSheet(m.dataset.close));
const gateClose = $("gateClose"), gateX = $("gateX");
if(gateClose) gateClose.onclick = ()=>$("gate").style.display = "none";
if(gateX) gateX.onclick = ()=>$("gate").style.display = "none";
renderHome();
</script>
</body>
</html>
"""


def title_html(title):
    def repl(m):
        return '<span class="hl">%s</span>' % html.escape(m.group(0))
    return re.sub(r"\d+(?:\.\d+)?", repl, html.escape(title))


def main():
    ap = argparse.ArgumentParser(description="从文稿目录生成单文件精装 HTML 电子书")
    ap.add_argument("--dir", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--subtitle", default="")
    ap.add_argument("--author", default="")
    ap.add_argument("--brand", default="")
    ap.add_argument("--kicker", default="")
    ap.add_argument("--slug", default="")
    ap.add_argument("--preset", default="song", choices=["song", "magazine", "business", "warm"])
    ap.add_argument("--brand-image", default=None, help="品牌图/二维码图，给了才生成开屏品牌弹窗")
    ap.add_argument("--brand-guide", default="", help="品牌图/二维码下方引导文案（支持换行或 | 分隔，留空则不显示）")
    ap.add_argument("--sutra-chapters", default="", help="整章经卷装裱的章题关键词，逗号分隔")
    ap.add_argument("--version", default="v1.0")
    ap.add_argument("--sample-chapters", type=int, default=0, help="仅打包前 N 章作为试读样章（0=全书）")
    ap.add_argument("--parts-json", default="", help="可选：book-meta.json 路径（用于读取 parts 编排与编导语）")
    ap.add_argument("--output", required=True)
    ap.add_argument("--strip-cites", action="store_true")
    args = ap.parse_args()

    files = sorted((f for f in os.listdir(args.dir) if f.lower().endswith((".txt", ".md")) and os.path.isfile(os.path.join(args.dir, f))), key=chapter_sort_key)
    out_abs = os.path.abspath(os.path.expanduser(args.output))
    files = [f for f in files if os.path.abspath(os.path.join(args.dir, f)) != out_abs]
    if args.sample_chapters and args.sample_chapters > 0:
        files = files[: args.sample_chapters]
    if not files:
        print("ERROR: 目录下没有找到 .txt/.md 稿件文件")
        return 1

    chap_to_part, part_leads, _meta_theme, _part_order = load_parts_meta(args.parts_json, args.dir, out_abs)
    sutra_keys = [s.strip() for s in args.sutra_chapters.split(",") if s.strip()]
    chapters = []
    src_chars = 0
    editable_total = 0
    current_group = ""
    emitted_part = ""
    part_seq = 0
    pending_part_lead = False
    for fn in files:
        raw_title, body_lines = split_title_body(os.path.join(args.dir, fn))
        title = raw_title.lstrip("#").strip()
        if not title:
            print("WARNING: %s 没有章节标题，已跳过" % fn)
            continue
        if args.strip_cites:
            body_lines = [_strip(l) for l in body_lines]
        body_text = "\n".join(body_lines).strip()
        is_part = bool(PART_NUM_RE.match(title))
        if is_part:
            current_group = title
            if not body_text:
                continue
        target_part = chap_to_part.get(fn, "") if not is_part else ""
        if target_part and target_part != emitted_part:
            emitted_part = target_part
            part_seq += 1
            pending_part_lead = True
        if target_part:
            g = "第%d部　%s" % (part_seq, emitted_part)
        elif current_group and not is_part:
            g = current_group
        elif is_part:
            g = title
        elif any(k in title for k in ("前言", "序言", "引言")) and "后记" not in title:
            g = "卷首"
        elif any(k in title for k in ("结语", "后记", "尾声")):
            g = "卷末"
        elif "附录" in title:
            g = "附录"
        else:
            g = ""
        blocks = parse_blocks(body_lines)
        # 剔除与章题完全重复的正文首行/首段
        if blocks and blocks[0][0] == "para" and blocks[0][1].strip().lstrip("#").strip() in (title, title.lstrip("#").strip()):
            blocks = blocks[1:]
        r = Renderer(len(chapters), args.dir)
        h = "".join(r.render(b) for b in blocks)
        if any(k in title for k in sutra_keys):
            h = '<div class="sutra-scroll">%s</div>' % h
        if pending_part_lead and emitted_part:
            leads = part_leads.get(emitted_part, [])
            if args.strip_cites:
                leads = [_strip(lp) for lp in leads if lp]
            if leads:
                lead_ps = "".join('<p class="part-lead-p">%s</p>' % md_inline(lp) for lp in leads if lp.strip())
                part_card = (
                    '<section class="part-lead-card">'
                    '<div class="part-lead-kicker">PART %02d · 编导语</div>'
                    '<div class="part-lead-title">第%d部　%s</div>'
                    '%s</section>'
                ) % (part_seq, part_seq, html.escape(emitted_part), lead_ps)
                h = part_card + h
            pending_part_lead = False
        plain = re.sub(r"<[^>]+>", "", h)
        src_chars += len(re.sub(r"\s+", "", html.unescape(plain)))
        editable_total += r.editable_tables
        chapters.append({"t": title, "g": g, "h": h})
    if not chapters:
        print("ERROR: 没有可用章节")
        return 1

    slug = args.slug or ("book-" + hashlib.md5(args.title.encode("utf-8")).hexdigest()[:8])
    storage_key = "ebook-%s-v1" % slug
    subtitle = args.subtitle or ""
    kicker = args.kicker or "A BOOK TO KEEP · READ & GROW"
    brand_name = (args.brand or "").strip() or (args.author or "").strip() or "精品数字书房"
    brand_spaced = " ".join(list(brand_name.replace(" ", "")))
    if not args.author:
        seal = "%s 出品" % brand_spaced
    elif (args.brand or "").strip() and args.brand.strip() != args.author.strip():
        seal = "%s · %s" % (args.author.strip(), brand_spaced)
    else:
        seal = "%s · 著" % args.author.strip()
    total_wan = "%.1f" % (src_chars / 10000.0)

    gate = ""
    if args.brand_image:
        if not os.path.exists(args.brand_image):
            print("ERROR: 品牌图不存在: %s" % args.brand_image)
            return 1
        guide_raw = (args.brand_guide or "").strip()
        guide_html = ""
        if guide_raw:
            parts = [html.escape(p.strip()) for p in re.split(r"\r?\n|\|", guide_raw) if p.strip()]
            if parts:
                guide_html = '<div class="guide">%s</div>' % "<br>".join(parts)
        gate = ('<div id="gate"><div class="gate-card">'
                '<button type="button" class="gate-x" id="gateX">×</button>'
                '<img src="%s" alt="品牌图">'
                + guide_html +
                '<button type="button" class="gate-btn" id="gateClose">关闭图片，开始阅读</button>'
                '</div></div>') % data_uri(args.brand_image)
    else:
        gate = '<div id="gate" style="display:none"><span id="gateClose"></span><span id="gateX"></span></div>'

    ch_json = json.dumps(chapters, ensure_ascii=False).replace("</script", "<\\/script")
    doc = TEMPLATE
    for token, val in [
        ("__PRESET__", args.preset), ("__TITLE_HTML__", title_html(args.title)),
        ("__TITLE__", html.escape(args.title)), ("__SUBTITLE__", html.escape(subtitle)),
        ("__KICKER__", html.escape(kicker)), ("__BRAND__", html.escape(brand_name)),
        ("__SEAL__", html.escape(seal)), ("__TOTAL_CH__", str(len(chapters))),
        ("__TOTAL_WAN__", total_wan), ("__VERSION__", html.escape(args.version)),
        ("__GATE__", gate), ("__STORAGE_KEY__", storage_key), ("__CH_JSON__", ch_json),
    ]:
        doc = doc.replace(token, val)

    with open(out_abs, "w", encoding="utf-8") as f:
        f.write(doc)

    # ---- 自检 ----
    problems = []
    if re.search(r'<(?:script|link|img)[^>]+(?:src|href)="https?://', doc):
        problems.append("存在外链资源")
    if "__CH_JSON__" in doc or "__TITLE__" in doc:
        problems.append("模板占位符未替换干净")
    rendered_chars = sum(len(re.sub(r"\s+", "", html.unescape(re.sub(r"<[^>]+>", "", c["h"])))) for c in chapters)
    if rendered_chars != src_chars:
        problems.append("字数比对不一致: 源 %d / 渲染 %d" % (src_chars, rendered_chars))
    node = shutil.which("node")
    if node:
        m = re.search(r"<script>(.*)</script>", doc, re.S)
        with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tf:
            tf.write(m.group(1)); js_path = tf.name
        r = subprocess.run([node, "--check", js_path], capture_output=True, text=True)
        os.unlink(js_path)
        if r.returncode != 0:
            problems.append("JS 语法错误: " + r.stderr[-300:])
    else:
        print("WARNING: 无 node，JS 语法未自动检查，交付前须在浏览器打开验证")
    size = os.path.getsize(out_abs)
    print("HTML 已生成: %s (%d 篇, 源正文 %d 字, 可填写表 %d 张, %.1f KB, localStorage 键 %s)" % (out_abs, len(chapters), src_chars, editable_total, size / 1024.0, storage_key))
    if problems:
        for p in problems:
            print("ERROR: " + p)
        return 1
    print("自检通过: 外链 0 · 章节 %d · 字数比对一致" % len(chapters))
    return 0


if __name__ == "__main__":
    sys.exit(main())
