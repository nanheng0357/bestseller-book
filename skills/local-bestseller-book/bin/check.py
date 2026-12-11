#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""书稿终稿文本检查:禁用词 / 术语口径 / 章节编号 / 标点 / 待核实残留 / 字数统计 /
人物重名嫌疑 / 英文残留 / AI味表达 / 长句 / 来源登记 / 单章字数区间 / 开篇钩子。

用法:
    python3 bin/check.py --dir drafts/ [--terms terms.txt] [--banned banned.txt]
        [--roster roster.txt] [--aiflavor assets/ai_flavor.txt]
        [--max-sentence 40] [--sources sources.txt]
        [--min-chapter 2000] [--max-chapter 8000] [--no-hook-check]

    约定:各词表参数缺省时,自动载入当前目录下的 terms.txt / banned.txt /
    roster.txt / sources.txt / required.txt / ai_flavor.txt / jargon.txt(存在即用)。
    因此项目根目录下通常只需: python3 bin/check.py --dir drafts/

输入约定:
    --dir   每章一个 .txt/.md 文件,文件名排序即章节顺序
    terms.txt  每行 "标准词=别名1,别名2"(无别名可只写标准词,# 开头为注释)
    banned.txt 每行一个禁用词（`re:`开头为正则；# 开头为注释）
    required.txt 必备内容表,每行 `触发 | 必备1,必备2`(触发`re:`开头为正则)
    roster.txt 人物/案例登记表,每行 "名字 | 首次出现章节 | 脱敏状态 | 备注"(# 开头为注释)
    ai_flavor.txt  每行一个AI味表达;`re:`开头为正则(# 开头为注释)
    sources.txt  每行 "S001 | 事实陈述 | 来源 | 已核实/待核实/无法核实"(# 开头为注释)

退出码:有 ERROR 级问题时为 1,否则为 0。
"""

import argparse
import os
import re
import sys

CN_DIGITS = {'一': 1, '二': 2, '三': 3, '四': 4, '五': 5,
             '六': 6, '七': 7, '八': 8, '九': 9, '两': 2}


def cn_to_int(s):
    s = s.strip()
    if s.isdigit():
        return int(s)
    if '十' in s:
        left, _, right = s.partition('十')
        if left and left not in CN_DIGITS:
            return None
        if right and right not in CN_DIGITS:
            return None
        tens = CN_DIGITS.get(left, 1) if left else 1
        ones = CN_DIGITS.get(right, 0) if right else 0
        return tens * 10 + ones
    return CN_DIGITS.get(s)


def read_lines(path):
    with open(path, encoding='utf-8') as f:
        return f.read().split('\n')


def _wordlist_lines(path):
    """词表文件行迭代(统一入口):去空行/#注释,识别 `re:` 前缀。
    生成 (kind, text),kind 为 'str'(子串) 或 're'(正则文本,未编译)。"""
    if not path or not os.path.exists(path):
        return
    for line in read_lines(path):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('re:'):
            yield 're', line[3:]
        else:
            yield 'str', line


def _compile(text):
    try:
        return re.compile(text)
    except re.error:
        return None  # 非法正则直接跳过,不中断检查


def load_terms(path):
    terms = {}
    if not path or not os.path.exists(path):
        return terms
    for line in read_lines(path):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if '=' in line:
            std, _, aliases = line.partition('=')
            std = std.strip()
            terms[std] = [a.strip() for a in aliases.split(',') if a.strip()]
        else:
            terms[line] = []
    return terms


def load_banned(path):
    """禁用词表:与 ai_flavor.txt 同格式,返回 [(kind, pattern)] 列表,
    kind 为 'str'(子串匹配) 或 're'(正则,`re:`开头)。"""
    return load_aiflavor(path)


def load_aiflavor(path):
    """AI味表达表:返回 [(kind, pattern)] 列表,kind 为 'str' 或 're'。"""
    items = []
    for kind, text in _wordlist_lines(path):
        if kind == 're':
            pat = _compile(text)
            if pat is not None:
                items.append(('re', pat))
        else:
            items.append(('str', text))
    return items


def load_required(path):
    """必备内容检查表:每行 `触发 | 必备1,必备2`。
    触发支持 `re:` 前缀(正则),不加则为子串匹配;多个必备之间是"或"关系。
    返回 [(kind, pattern, [req1, req2])]。"""
    rules = []
    for kind, text in _wordlist_lines(path):
        if '|' not in text:
            continue
        trig, _, reqs = text.partition('|')
        reqs = [r.strip() for r in reqs.split(',') if r.strip()]
        trig = trig.strip()
        if not trig or not reqs:
            continue
        if kind == 're':
            pat = _compile(trig)
            if pat is not None:
                rules.append(('re', pat, reqs))
        else:
            rules.append(('str', trig, reqs))
    return rules


def load_jargon(path):
    """领域黑话表:返回 [(显示名, 编译后正则或None)]。"""
    out = []
    for kind, text in _wordlist_lines(path):
        if kind == 're':
            pat = _compile(text)
            if pat is not None:
                out.append((text, pat))
        else:
            out.append((text, None))
    return out


def norm_source_id(raw):
    """来源编号归一化:'S001'/'s1'/'001' -> 'S001'。"""
    m = re.search(r'(\d+)', raw or '')
    if not m:
        return None
    return 'S%03d' % int(m.group(1))


def load_sources(path):
    """来源登记表:返回 {编号: (事实陈述, 来源, 状态)}。"""
    src = {}
    if not path or not os.path.exists(path):
        return src
    for line in read_lines(path):
        s = line.strip()
        if not s or s.startswith('#'):
            continue
        parts = [p.strip() for p in s.split('|')]
        sid = norm_source_id(parts[0]) if parts else None
        if not sid:
            continue
        fact = parts[1] if len(parts) > 1 else ''
        origin = parts[2] if len(parts) > 2 else ''
        status = parts[3] if len(parts) > 3 else '待核实'
        src[sid] = (fact, origin, status)
    return src


def nat_key(s):
    """自然排序键:'第10章'排在'第2章'之后,避免断号误报。"""
    return [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', s)]


QUOTE_PAIR = re.compile(r'[“"]([^“”"]{1,40})[”"]\s*[“"]([^“”"]{1,40})[”"]')
CHAP_RE = re.compile(r'第([一二三四五六七八九十两\d]+)章')
EN_RE = re.compile(r"[A-Za-z][A-Za-z'’\-]*(?:[ \t]+[A-Za-z][A-Za-z'’\-]*)*")
SRC_CITE_RE = re.compile(r'【S(\d+)】')
SNEW_RE = re.compile(r'【S-new-\d+】')  # 子代理占位符残留必须清零
SENT_SPLIT_RE = re.compile(r'[。！？；\n]+')
# 无编号章节白名单:文件名或文件开头含这些词时,不报"未找到编号" WARNING
NONUM_WHITELIST = ['前言', '引言', '序言', '尾声', '后记', '附录', '结语', '跋']
# 开篇钩子信号(启发式):开篇300字内至少命中一个,否则报 WARNING 请人工确认
HOOK_SIGNALS = ['？', '?', '竟然', '居然', '其实', '真相', '误区', '颠覆',
                '为什么', '如何', '多少']


def snippet(line, maxlen=60):
    line = line.strip()
    return line if len(line) <= maxlen else line[:maxlen] + '…'


def check_english(fname, lines, vocab, warnings):
    """英文残留检查:正文中的英文词/短语(术语表内词汇除外)报 WARNING。"""
    for i, line in enumerate(lines, 1):
        for m in EN_RE.finditer(line):
            tok = m.group(0).strip()
            if not tok:
                continue
            if len(tok.split()) == 1 and len(tok) < 3:
                continue  # 单个短字母(如"维生素A")跳过,降噪
            if tok.lower() in vocab:
                continue  # 术语表内词汇视为有意保留
            warnings.append(f'{fname}:{i} 疑似未转中文的英文"{tok}": {snippet(line)}')


def check_roster(path, warnings):
    """人物/案例登记表:重名检查 + 脱敏状态检查。
    格式:每行 `名字 | 首次出现章节 | 脱敏状态 | 备注`。
    默认禁止虚拟人物/场景，合法状态取值为 已脱敏/公开案例;为空、"未脱敏"或"虚构/虚拟"均报 WARNING。"""
    names = {}
    for i, line in enumerate(read_lines(path), 1):
        s = line.strip()
        if not s or s.startswith('#'):
            continue
        parts = [c.strip() for c in s.split('|')]
        name = parts[0]
        if not name:
            continue
        names.setdefault(name, []).append(i)
        if len(parts) < 4:
            warnings.append(
                f"roster.txt:{i} '{name}' 请按4列格式补充脱敏状态"
                f"(名字 | 首次出现章节 | 脱敏状态 | 备注)")
        else:
            status = parts[2]
            if not status or status == '未脱敏':
                warnings.append(
                    f"roster.txt:{i} '{name}' 脱敏状态未明确"
                    f"(应为 已脱敏/公开案例),请补充")
            elif status in ('虚构', '虚拟', '虚构案例', '虚拟人物'):
                warnings.append(
                    f"roster.txt:{i} '{name}' 标注为'{status}':"
                    f"默认禁止虚拟人物与虚拟场景,若非用户明确授权请删除或替换为真实/公开案例")
    if not names:
        warnings.append('roster.txt: 登记表为空')
        return
    for name in sorted(n for n, ls in names.items() if len(ls) > 1):
        ls = names[name]
        warnings.append(
            f"roster.txt: 人物/案例名'{name}'登记{len(ls)}次"
            f"(行{','.join(map(str, ls))}),请确认是否为同一人/案例")


def check_aiflavor(fname, lines, patterns, warnings, cap=5):
    """AI味表达检查:命中报 WARNING,每表达每文件最多报 cap 处(其余计数)。"""
    for kind, pat in patterns:
        hits = []
        label = pat if kind == 'str' else 're:' + pat.pattern
        for i, line in enumerate(lines, 1):
            if kind == 'str':
                n = line.count(pat)
                if n:
                    hits.extend([(i, line)] * n)
            else:
                for _m in pat.finditer(line):
                    hits.append((i, line))
        for i, line in hits[:cap]:
            warnings.append(f'{fname}:{i} AI味表达"{label}": {snippet(line)}')
        if len(hits) > cap:
            warnings.append(
                f'{fname}: AI味表达"{label}"另有{len(hits) - cap}处未列出')


def check_long_sentences(fname, lines, max_sentence, warnings):
    """长句检查:单句去空白后超过 max_sentence 字报 WARNING。
    【S001】/【S-new-N】编辑标记不计入字数(交付时会清除)。"""
    for i, line in enumerate(lines, 1):
        for sent in SENT_SPLIT_RE.split(line):
            s = re.sub(r'\s', '', SNEW_RE.sub('', SRC_CITE_RE.sub('', sent)))
            if s and len(s) > max_sentence:
                warnings.append(
                    f'{fname}:{i} 长句{len(s)}字(>{max_sentence}字),建议拆分: '
                    f'{snippet(sent)}')


def check_sources(fname, text, sources, errors, warnings):
    """来源引用检查:引用未登记报 ERROR;待核实/登记未引用报 WARNING。"""
    cited = set()
    for m in SRC_CITE_RE.finditer(text):
        cited.add('S%03d' % int(m.group(1)))
    for sid in sorted(cited - set(sources)):
        errors.append(f'{fname}: 引用编号"【{sid}】"未在 sources.txt 登记')
    for sid in sorted(cited & set(sources)):
        _fact, _origin, status = sources[sid]
        if status in ('待核实', '无法核实'):
            warnings.append(f'{fname}: 引用"【{sid}】"状态为"{status}",请核实')
    return cited


def is_nonum_chapter(fname, lines):
    """是否属于无编号章节(前言/尾声等白名单)。"""
    head = '\n'.join(l for l in lines[:3] if l.strip())
    probe = fname + '\n' + head
    return any(w in probe for w in NONUM_WHITELIST)


def main():
    ap = argparse.ArgumentParser(description='书稿终稿文本检查')
    ap.add_argument('--dir', required=True, help='每章一个 .txt/.md 文件的目录')
    ap.add_argument('--terms', default=None, help='术语口径表 terms.txt')
    ap.add_argument('--banned', default=None, help='禁用词表 banned.txt')
    ap.add_argument('--required', default=None, help='必备内容表 required.txt')
    ap.add_argument('--roster', default=None, help='人物/案例登记表 roster.txt')
    ap.add_argument('--aiflavor', default=None, help='AI味表达表 ai_flavor.txt')
    ap.add_argument('--jargon', default=None, help='领域黑话表 jargon.txt')
    ap.add_argument('--max-sentence', type=int, default=40,
                    help='单句字数上限,超限报 WARNING;0 为关闭(默认 40)')
    ap.add_argument('--sources', default=None, help='来源登记表 sources.txt')
    ap.add_argument('--min-chapter', type=int, default=None,
                    help='单章最少字数,不足报 WARNING')
    ap.add_argument('--max-chapter', type=int, default=None,
                    help='单章最多字数,超限报 WARNING')
    ap.add_argument('--no-hook-check', action='store_true',
                    help='关闭开篇钩子启发式检查')
    args = ap.parse_args()

    # 词表文件本身不参与章节扫描（避免 --dir 与项目根目录相同时自查）
    _SKIP = {'terms.txt', 'banned.txt', 'roster.txt', 'sources.txt',
             'required.txt', 'ai_flavor.txt', 'jargon.txt'}
    files = sorted(
        (f for f in os.listdir(args.dir)
         if f.lower().endswith(('.txt', '.md'))
         and os.path.isfile(os.path.join(args.dir, f))
         and f not in _SKIP),
        key=nat_key)
    if not files:
        print('ERROR: 目录下没有找到 .txt/.md 稿件文件')
        return 1

    # 约定优于配置:未传参数时,自动载入当前目录下的同名标准文件
    for _attr, _fname in (('terms', 'terms.txt'), ('banned', 'banned.txt'),
                          ('roster', 'roster.txt'), ('sources', 'sources.txt'),
                          ('required', 'required.txt'),
                          ('aiflavor', 'ai_flavor.txt'), ('jargon', 'jargon.txt')):
        if getattr(args, _attr) is None and os.path.exists(_fname):
            setattr(args, _attr, _fname)
            print(f'自动载入: {_fname}')

    terms = load_terms(args.terms)
    banned = load_banned(args.banned)
    required = load_required(args.required)
    aiflavor = load_aiflavor(args.aiflavor)
    jargon = load_jargon(args.jargon)
    # 未传 --sources 或文件不存在时不做来源检查,避免无登记表时把正常引用误报为 ERROR
    sources = load_sources(args.sources) \
        if (args.sources and os.path.exists(args.sources)) else None
    # 术语词汇表(小写),英文残留检查时排除有意保留的术语
    vocab = set()
    for std, aliases in terms.items():
        vocab.add(std.lower())
        for a in aliases:
            vocab.add(a.lower())

    errors, warnings = [], []
    if args.aiflavor and not os.path.exists(args.aiflavor):
        warnings.append(f'--aiflavor 指定的文件不存在: {args.aiflavor}')
    if args.sources and not os.path.exists(args.sources):
        warnings.append(f'--sources 指定的文件不存在: {args.sources}')
    stat_lines = []
    total_chars = 0
    chap_nums = []
    all_cited = set()
    aiflavor_hits = 0

    for f in files:
        path = os.path.join(args.dir, f)
        lines = read_lines(path)
        text = '\n'.join(lines)
        chars = len(re.sub(r'\s', '', text))
        total_chars += chars
        stat_lines.append(f'  {f}: {chars} 字')

        # 无编号章节(前言/尾声等)不参与单章字数区间检查
        if not is_nonum_chapter(f, lines):
            if args.min_chapter is not None and chars < args.min_chapter:
                warnings.append(
                    f'{f}: 本章{chars}字,低于立项区间下限{args.min_chapter}字')
            if args.max_chapter is not None and chars > args.max_chapter:
                warnings.append(
                    f'{f}: 本章{chars}字,超过立项区间上限{args.max_chapter}字')

        m = CHAP_RE.search(text)
        if m:
            n = cn_to_int(m.group(1))
            if n is None:
                warnings.append(f'{f}: 章节编号"第{m.group(1)}章"无法解析')
            else:
                chap_nums.append((f, n, m.group(0)))
        elif not is_nonum_chapter(f, lines):
            warnings.append(f'{f}: 未找到"第X章"编号')

        if not args.no_hook_check:
            head = re.sub(r'\s', '', text)[:300]
            if head and not any(s in head for s in HOOK_SIGNALS):
                warnings.append(f'{f}: 开篇300字内未检测到钩子信号(启发式),请人工确认')

        for i, line in enumerate(lines, 1):
            for kind, b in banned:
                hit = (b and b in line) if kind == 'str' else bool(b.search(line))
                if hit:
                    label = b if kind == 'str' else 're:' + b.pattern
                    errors.append(f'{f}:{i} 禁用词"{label}": {snippet(line)}')
            if '[待核实]' in line:
                errors.append(f'{f}:{i} 残留[待核实]: {snippet(line)}')
            for _sm in SNEW_RE.finditer(line):
                errors.append(f'{f}:{i} 残留【S-new-N】占位符(须替换为正式编号): {snippet(line)}')
            for std, aliases in terms.items():
                for a in aliases:
                    if a and a in line:
                        warnings.append(
                            f'{f}:{i} 术语别名"{a}"建议统一为"{std}": {snippet(line)}')
            for _qm in QUOTE_PAIR.finditer(line):
                warnings.append(f'{f}:{i} 相邻引号段之间建议加顿号: {snippet(line)}')
        # 必备内容检查是整章级(用 text),放在逐行循环之外
        for tkind, tpat, reqs in required:
            trig = (tpat in text) if tkind == 'str' else bool(tpat.search(text))
            if trig and not any(r in text for r in reqs):
                tlabel = tpat if tkind == 'str' else 're:' + tpat.pattern
                errors.append(
                    f'{f}: 缺少必备内容(含"{tlabel}"却未见'
                    f'"{"/".join(reqs)}"中任一项,请补充)')
        check_english(f, lines, vocab, warnings)
        if aiflavor:
            before = len(warnings)
            check_aiflavor(f, lines, aiflavor, warnings)
            aiflavor_hits += len(warnings) - before
        if jargon:
            for disp, pat in jargon:
                hits = [(i, line) for i, line in enumerate(lines, 1)
                        if (pat.search(line) if pat else (disp and disp in line))]
                if hits:
                    i, line = hits[0]
                    extra = f"(共{len(hits)}处)" if len(hits) > 1 else ""
                    warnings.append(f'{f}:{i} 领域黑话"{disp}"{extra}: {snippet(line)}')
        if args.max_sentence and args.max_sentence > 0:
            check_long_sentences(f, lines, args.max_sentence, warnings)
        if sources is not None:
            all_cited |= check_sources(f, text, sources, errors, warnings)

    for idx, (f, n, raw) in enumerate(chap_nums, 1):
        if n != idx:
            errors.append(f'{f}: 编号为"{raw}",按文件顺序应为第{idx}章(断号或重号)')

    if args.roster:
        if os.path.exists(args.roster):
            check_roster(args.roster, warnings)
        else:
            warnings.append(f'--roster 指定的文件不存在: {args.roster}')

    if sources is not None:
        for sid in sorted(set(sources) - all_cited):
            warnings.append(f'sources.txt: "【{sid}】"已登记但正文未引用(可删除)')

    print('== 书稿检查报告 ==')
    print(f'稿件: {len(files)} 个文件, 共 {total_chars} 字')
    for s in stat_lines:
        print(s)
    if aiflavor:
        print(f'AI味表达命中: {aiflavor_hits} 处(WARNING)')
    print(f'[ERROR] {len(errors)} 处:')
    for e in errors:
        print('  ' + e)
    print(f'[WARNING] {len(warnings)} 处:')
    for w in warnings:
        print('  ' + w)
    if errors:
        print(f'检查结果: 不通过 (ERROR {len(errors)}, WARNING {len(warnings)})')
        return 1
    print(f'检查结果: 通过 (WARNING {len(warnings)})')
    return 0


if __name__ == '__main__':
    sys.exit(main())
